import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReferralsService } from '../referrals/referrals.service';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';
const SUBSCRIPTION_AMOUNT_PAISE = 9900;

interface RazorpaySubscriptionResponse {
  id: string;
  status: string;
  current_end?: number | null;
  customer_id?: string | null;
  notes?: Record<string, string>;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly referralsService: ReferralsService,
  ) {}

  private getRazorpayCredentials() {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const planId = process.env.RAZORPAY_PLAN_ID?.trim();
    if (!keyId || !keySecret || !planId) {
      throw new ServiceUnavailableException(
        'Razorpay billing is not configured yet (missing RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, or RAZORPAY_PLAN_ID).',
      );
    }
    return { keyId, keySecret, planId };
  }

  private getAuthHeader(keyId: string, keySecret: string): string {
    return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  }

  private async razorpayRequest<T>(
    path: string,
    options: RequestInit & { keyId: string; keySecret: string },
  ): Promise<T> {
    const { keyId, keySecret, ...fetchOpts } = options;
    const res = await fetch(`${RAZORPAY_API_BASE}${path}`, {
      ...fetchOpts,
      headers: {
        Authorization: this.getAuthHeader(keyId, keySecret),
        'Content-Type': 'application/json',
        ...(fetchOpts.headers || {}),
      },
    });

    const data = (await res.json().catch(() => ({}))) as T & {
      error?: { description?: string };
    };
    if (!res.ok) {
      throw new BadRequestException(
        data?.error?.description || `Razorpay API error (${res.status})`,
      );
    }
    return data;
  }

  private async assertShopOwner(shopId: string, userId: string) {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      include: {
        owner: { select: { id: true, name: true, email: true, phone: true } },
        staff: { where: { userId } },
      },
    });
    if (!shop) {
      throw new NotFoundException('Shop not found');
    }
    const isOwner =
      shop.ownerId === userId || shop.staff.some((s) => s.role === 'OWNER');
    if (!isOwner) {
      throw new ForbiddenException('Only a shop owner can manage billing');
    }
    return shop;
  }

  async createSubscription(shopId: string, userId: string) {
    const shop = await this.assertShopOwner(shopId, userId);
    const { keyId, keySecret, planId } = this.getRazorpayCredentials();

    if (
      shop.subscriptionStatus === 'ACTIVE' &&
      (!shop.subscriptionPeriodEnd ||
        shop.subscriptionPeriodEnd.getTime() > Date.now())
    ) {
      throw new BadRequestException('Shop subscription is already active');
    }

    let subscriptionId = shop.razorpaySubscriptionId;

    if (subscriptionId && shop.subscriptionStatus === 'PENDING') {
      const existing = await this.razorpayRequest<RazorpaySubscriptionResponse>(
        `/subscriptions/${subscriptionId}`,
        { method: 'GET', keyId, keySecret },
      ).catch(() => null);
      if (!existing || existing.status !== 'created') {
        subscriptionId = null;
      }
    } else {
      subscriptionId = null;
    }

    if (!subscriptionId) {
      const created = await this.razorpayRequest<RazorpaySubscriptionResponse>(
        '/subscriptions',
        {
          method: 'POST',
          keyId,
          keySecret,
          body: JSON.stringify({
            plan_id: planId,
            total_count: 120,
            quantity: 1,
            customer_notify: 1,
            notes: {
              shopId: shop.id,
              shopSlug: shop.slug,
              ownerEmail: shop.owner.email,
            },
          }),
        },
      );
      subscriptionId = created.id;

      await this.prisma.shop.update({
        where: { id: shop.id },
        data: {
          razorpaySubscriptionId: subscriptionId,
          subscriptionStatus: 'PENDING',
        },
      });
    }

    return {
      subscriptionId,
      keyId,
      amountPaise: SUBSCRIPTION_AMOUNT_PAISE,
      currency: 'INR',
      shopName: shop.name,
      ownerName: shop.owner.name,
      ownerEmail: shop.owner.email,
      ownerPhone: shop.owner.phone || undefined,
    };
  }

  async verifySubscriptionPayment(
    shopId: string,
    userId: string,
    dto: {
      razorpay_payment_id: string;
      razorpay_subscription_id: string;
      razorpay_signature: string;
    },
  ) {
    const shop = await this.assertShopOwner(shopId, userId);
    const { keyId, keySecret } = this.getRazorpayCredentials();

    if (
      !shop.razorpaySubscriptionId ||
      shop.razorpaySubscriptionId !== dto.razorpay_subscription_id
    ) {
      throw new BadRequestException('Subscription ID does not match this shop');
    }

    const expectedSig = createHmac('sha256', keySecret)
      .update(`${dto.razorpay_payment_id}|${dto.razorpay_subscription_id}`)
      .digest('hex');

    const providedBuf = Buffer.from(dto.razorpay_signature, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid Razorpay payment signature');
    }

    const sub = await this.razorpayRequest<RazorpaySubscriptionResponse>(
      `/subscriptions/${dto.razorpay_subscription_id}`,
      { method: 'GET', keyId, keySecret },
    ).catch(() => null);

    const periodEnd = sub?.current_end
      ? new Date(sub.current_end * 1000)
      : new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);

    const updated = await this.prisma.shop.update({
      where: { id: shop.id },
      data: {
        subscriptionStatus: 'ACTIVE',
        subscriptionPeriodEnd: periodEnd,
        ...(sub?.customer_id ? { razorpayCustomerId: sub.customer_id } : {}),
      },
    });

    await this.prisma.activityLog.create({
      data: {
        shopId: shop.id,
        userId,
        action: 'SUBSCRIPTION_ACTIVATED',
        entityType: 'Shop',
        entityId: shop.id,
        metadata: {
          razorpayPaymentId: dto.razorpay_payment_id,
          razorpaySubscriptionId: dto.razorpay_subscription_id,
          periodEnd: periodEnd.toISOString(),
        },
      },
    });

    await this.referralsService.qualifyReferralForPaidUser(shop.ownerId);

    return updated;
  }

  async cancelSubscription(shopId: string, userId: string) {
    const shop = await this.assertShopOwner(shopId, userId);
    if (!shop.razorpaySubscriptionId) {
      throw new BadRequestException('No active Razorpay subscription found');
    }
    const { keyId, keySecret } = this.getRazorpayCredentials();

    await this.razorpayRequest<RazorpaySubscriptionResponse>(
      `/subscriptions/${shop.razorpaySubscriptionId}/cancel`,
      {
        method: 'POST',
        keyId,
        keySecret,
        body: JSON.stringify({ cancel_at_cycle_end: 1 }),
      },
    );

    const updated = await this.prisma.shop.update({
      where: { id: shop.id },
      data: { subscriptionStatus: 'CANCELLED' },
    });

    await this.prisma.activityLog.create({
      data: {
        shopId: shop.id,
        userId,
        action: 'SUBSCRIPTION_CANCELLED',
        entityType: 'Shop',
        entityId: shop.id,
        metadata: { razorpaySubscriptionId: shop.razorpaySubscriptionId },
      },
    });

    return updated;
  }

  async handleWebhook(rawBody: Buffer, signature: string | undefined) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      throw new ServiceUnavailableException('RAZORPAY_WEBHOOK_SECRET is not configured');
    }
    if (!signature) {
      throw new ForbiddenException('Missing X-Razorpay-Signature header');
    }

    const expectedSig = createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const providedBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      payload?: {
        subscription?: {
          entity?: RazorpaySubscriptionResponse;
        };
      };
    };

    const sub = event.payload?.subscription?.entity;
    if (!sub?.id) {
      return { received: true, ignored: true };
    }

    let nextStatus: SubscriptionStatus | null = null;
    if (event.event === 'subscription.activated' || event.event === 'subscription.charged') {
      nextStatus = 'ACTIVE';
    } else if (event.event === 'subscription.pending' || event.event === 'subscription.halted') {
      nextStatus = 'PAST_DUE';
    } else if (event.event === 'subscription.cancelled' || event.event === 'subscription.completed') {
      nextStatus = 'CANCELLED';
    }

    if (!nextStatus) {
      return { received: true, ignored: true };
    }

    const shop =
      (await this.prisma.shop.findUnique({
        where: { razorpaySubscriptionId: sub.id },
      })) ||
      (sub.notes?.shopId
        ? await this.prisma.shop.findUnique({ where: { id: sub.notes.shopId } })
        : null);

    if (!shop) {
      return { received: true, shopFound: false };
    }

    await this.prisma.shop.update({
      where: { id: shop.id },
      data: {
        subscriptionStatus: nextStatus,
        razorpaySubscriptionId: sub.id,
        ...(sub.customer_id ? { razorpayCustomerId: sub.customer_id } : {}),
        ...(sub.current_end
          ? { subscriptionPeriodEnd: new Date(sub.current_end * 1000) }
          : {}),
      },
    });

    if (nextStatus === 'ACTIVE') {
      await this.referralsService.qualifyReferralForPaidUser(shop.ownerId);
    }

    return { received: true, shopId: shop.id, subscriptionStatus: nextStatus };
  }
}
