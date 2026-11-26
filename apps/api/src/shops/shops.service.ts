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
  ShopPricingConfig,
  validateShopSlug,
} from '@smartprint/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ShopsService {
  constructor(private readonly prisma: PrismaService) {}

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

    return shop;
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
        status: true,
      },
    });

    if (!shop || shop.status !== 'ACTIVE') {
      throw new NotFoundException('Shop not found or inactive');
    }

    return shop;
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
    },
  ) {
    const existing = await this.assertShopAccess(shopId, userId);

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
    const storefrontUrl = `${baseUrl}/shop/${shop.slug}`;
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
