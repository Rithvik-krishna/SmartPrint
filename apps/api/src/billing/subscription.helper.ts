import { ForbiddenException } from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';

export function isBillingEnforced(): boolean {
  return (
    process.env.BILLING_ENFORCED === 'true' ||
    Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  );
}

export function isShopSubscriptionActive(shop: {
  subscriptionStatus?: SubscriptionStatus | null;
  subscriptionPeriodEnd?: Date | null;
}): boolean {
  if (shop.subscriptionStatus !== 'ACTIVE') {
    return false;
  }
  if (shop.subscriptionPeriodEnd && shop.subscriptionPeriodEnd.getTime() <= Date.now()) {
    return false;
  }
  return true;
}

export function assertShopSubscriptionActive(shop: {
  subscriptionStatus?: SubscriptionStatus | null;
  subscriptionPeriodEnd?: Date | null;
}): void {
  if (!isBillingEnforced()) {
    return;
  }
  if (!isShopSubscriptionActive(shop)) {
    throw new ForbiddenException(
      'Shop subscription is inactive. Activate the ₹99/month plan to continue.',
    );
  }
}
