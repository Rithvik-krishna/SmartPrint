import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import * as QRCode from 'qrcode';
import {
  DEFAULT_SHOP_PRICING,
  estimateWaitMinutes,
  ShopPricingConfig,
  validateShopSlug,
} from '@smartprint/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ReferralsService } from '../referrals/referrals.service';
import {
  isBillingEnforced,
  isShopSubscriptionActive,
} from '../billing/subscription.helper';

@Injectable()
export class ShopsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly referralsService: ReferralsService,
  ) {}

  async createShop(
    ownerId: string,
    data: {
      name: string;
      slug: string;
      address?: string;
      contact?: string;
      operatingHours?: Record<string, string>;
      pricingConfig?: ShopPricingConfig;
      supportedServices?: Record<string, boolean>;
    },
  ) {
    const slugCheck = validateShopSlug(data.slug);
    if (!slugCheck.valid) {
      throw new BadRequestException(slugCheck.error);
    }
    const cleanSlug = slugCheck.normalized;

    const existing = await this.prisma.shop.findUnique({ where: { slug: cleanSlug } });
    if (existing) {
      throw new ConflictException(`Shop slug "${cleanSlug}" is already taken`);
    }

    const shop = await this.prisma.shop.create({
      data: {
        ownerId,
        name: data.name,
        slug: cleanSlug,
        address: data.address,
        contact: data.contact,
        operatingHours: data.operatingHours ?? {
          monFri: '9:00 AM - 9:00 PM',
          satSun: '10:00 AM - 7:00 PM',
        },
        pricingConfig: (data.pricingConfig ?? DEFAULT_SHOP_PRICING) as object,
        supportedServices: data.supportedServices ?? {
          bw: true,
          colour: true,
          singleSided: true,
          doubleSided: true,
          a4: true,
          a3: true,
        },
        staff: {
          create: {
            userId: ownerId,
            role: 'OWNER',
          },
        },
      },
    });

    await this.prisma.activityLog.create({
      data: {
        shopId: shop.id,
        userId: ownerId,
        action: 'SHOP_CREATED',
        entityType: 'Shop',
        entityId: shop.id,
        metadata: { slug: shop.slug, name: shop.name },
      },
    });

    const rewardedShop = await this.referralsService.applyUnclaimedRewardsIfAny(
      ownerId,
      shop.id,
    );

    return rewardedShop || shop;
  }

  async getMyShops(userId: string) {
    return this.prisma.shop.findMany({
      where: {
        OR: [{ ownerId: userId }, { staff: { some: { userId } } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPublicShopBySlug(slug: string) {
    const shop = await this.prisma.shop.findUnique({
      where: { slug: slug.toLowerCase().trim() },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        contact: true,
        operatingHours: true,
        pricingConfig: true,
        supportedServices: true,
        addonsConfig: true,
        isOpen: true,
        isPaused: true,
        pauseMessage: true,
        secondsPerPage: true,
        customerUpiEnabled: true,
        upiId: true,
        status: true,
        subscriptionStatus: true,
        subscriptionPeriodEnd: true,
      },
    });

    if (!shop || shop.status !== 'ACTIVE') {
      throw new NotFoundException('Shop not found or inactive');
    }

    const [agg] = await this.prisma.$queryRaw<{ pages_ahead: number }[]>`
      SELECT COALESCE(SUM(d."page_count" * GREATEST(1, d."copies")), 0)::int AS pages_ahead
      FROM "documents" d
      INNER JOIN "orders" o ON o."id" = d."order_id"
      WHERE d."shop_id" = ${shop.id}
        AND o."order_status"::text IN ('SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING', 'PRINTING')
    `;

    const pagesAhead = Number(agg?.pages_ahead) || 0;
    const estimatedWaitMinutes = estimateWaitMinutes(pagesAhead, shop.secondsPerPage);

    const subscriptionActive =
      !isBillingEnforced() || isShopSubscriptionActive(shop);

    return {
      id: shop.id,
      name: shop.name,
      slug: shop.slug,
      address: shop.address,
      contact: shop.contact,
      operatingHours: shop.operatingHours,
      pricingConfig: shop.pricingConfig,
      supportedServices: shop.supportedServices,
      addonsConfig: shop.addonsConfig,
      isOpen: shop.isOpen,
      isPaused: shop.isPaused,
      pauseMessage: shop.pauseMessage,
      secondsPerPage: shop.secondsPerPage,
      customerUpiEnabled: shop.customerUpiEnabled,
      upiId: shop.customerUpiEnabled ? shop.upiId : null,
      pagesAhead,
      estimatedWaitMinutes,
      status: shop.status,
      subscriptionActive,
    };
  }

  async updateShop(
    shopId: string,
    userId: string,
    data: {
      name?: string;
      slug?: string;
      address?: string;
      contact?: string;
      operatingHours?: Record<string, string>;
      pricingConfig?: ShopPricingConfig;
      supportedServices?: Record<string, boolean>;
      upiId?: string | null;
      customerUpiEnabled?: boolean;
      isOpen?: boolean;
      isPaused?: boolean;
      pauseMessage?: string | null;
      secondsPerPage?: number;
      addonsConfig?: unknown;
    },
  ) {
    const existing = await this.assertShopAccess(shopId, userId);

    const ownerOnlyChanged =
      data.upiId !== undefined ||
      data.customerUpiEnabled !== undefined ||
      data.slug !== undefined ||
      data.pricingConfig !== undefined ||
      data.addonsConfig !== undefined;

    if (ownerOnlyChanged && existing.ownerId !== userId) {
      const staffRecord = await this.prisma.shopStaff.findUnique({
        where: { shopId_userId: { shopId, userId } },
        select: { role: true },
      });
      if (staffRecord?.role !== 'OWNER') {
        throw new ForbiddenException(
          'Only a shop owner can update UPI, slug, pricing, or add-on settings',
        );
      }
    }

    let nextSlug: string | undefined;
    if (data.slug !== undefined && data.slug !== existing.slug) {
      const slugCheck = validateShopSlug(data.slug);
      if (!slugCheck.valid) {
        throw new BadRequestException(slugCheck.error);
      }
      const conflict = await this.prisma.shop.findUnique({
        where: { slug: slugCheck.normalized },
      });
      if (conflict && conflict.id !== shopId) {
        throw new ConflictException(`Shop slug "${slugCheck.normalized}" is already taken`);
      }
      nextSlug = slugCheck.normalized;
    }

    const updated = await this.prisma.shop.update({
      where: { id: shopId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(nextSlug !== undefined && { slug: nextSlug }),
        ...(data.address !== undefined && { address: data.address }),
        ...(data.contact !== undefined && { contact: data.contact }),
        ...(data.operatingHours !== undefined && { operatingHours: data.operatingHours }),
        ...(data.pricingConfig !== undefined && { pricingConfig: data.pricingConfig as object }),
        ...(data.supportedServices !== undefined && {
          supportedServices: data.supportedServices,
        }),
        ...(data.upiId !== undefined && { upiId: data.upiId }),
        ...(data.customerUpiEnabled !== undefined && {
          customerUpiEnabled: data.customerUpiEnabled,
        }),
        ...(data.isOpen !== undefined && { isOpen: data.isOpen }),
        ...(data.isPaused !== undefined && { isPaused: data.isPaused }),
        ...(data.pauseMessage !== undefined && { pauseMessage: data.pauseMessage }),
        ...(data.secondsPerPage !== undefined && {
          secondsPerPage: Math.max(1, Math.floor(data.secondsPerPage)),
        }),
        ...(data.addonsConfig !== undefined && { addonsConfig: data.addonsConfig as object }),
      },
    });

    await this.prisma.activityLog.create({
      data: {
        shopId,
        userId,
        action: data.pricingConfig ? 'SHOP_PRICING_UPDATED' : 'SHOP_UPDATED',
        entityType: 'Shop',
        entityId: shopId,
        metadata: {
          slugChanged: nextSlug ? { from: existing.slug, to: nextSlug } : undefined,
        },
      },
    });

    return updated;
  }

  async getShopQrCode(shopId: string, userId: string) {
    const shop = await this.assertShopAccess(shopId, userId);
    const baseUrl = (
      process.env.APP_BASE_URL ||
      process.env.WEB_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
    const storefrontUrl = `${baseUrl}/shop/${shop.slug}?src=qr`;
    const qrDataUrl = await QRCode.toDataURL(storefrontUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    return {
      shopId: shop.id,
      slug: shop.slug,
      storefrontUrl,
      qrDataUrl,
    };
  }

  async getShopStaff(shopId: string, userId: string) {
    await this.assertShopAccess(shopId, userId);
    return this.prisma.shopStaff.findMany({
      where: { shopId },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });
  }

  async addStaffMember(
    shopId: string,
    ownerId: string,
    data: { email: string; role: 'OWNER' | 'OPERATOR' },
  ) {
    const shop = await this.assertShopAccess(shopId, ownerId);
    if (shop.ownerId !== ownerId) {
      throw new ForbiddenException('Only the shop owner can manage staff');
    }

    const user = await this.prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const staff = await this.prisma.shopStaff.upsert({
      where: { shopId_userId: { shopId, userId: user.id } },
      update: { role: data.role },
      create: { shopId, userId: user.id, role: data.role },
    });

    await this.prisma.activityLog.create({
      data: {
        shopId,
        userId: ownerId,
        action: 'SHOP_STAFF_ADDED',
        entityType: 'ShopStaff',
        entityId: staff.id,
        metadata: { staffUserId: user.id, role: data.role },
      },
    });

    return staff;
  }

  async assertShopAccess(shopId: string, userId: string) {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      include: { staff: { where: { userId } } },
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    if (shop.ownerId !== userId && shop.staff.length === 0) {
      throw new ForbiddenException('You do not have access to this shop');
    }
    return shop;
  }
}
