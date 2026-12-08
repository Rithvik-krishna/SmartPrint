import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  DEFAULT_REFERRAL_THRESHOLD,
  REFERRAL_FREE_SUBSCRIPTION_DAYS,
  ReferralSummary,
} from '@smartprint/shared';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class ReferralsService {
  constructor(private readonly prisma: PrismaService) {}

  getThreshold(): number {
    const raw = process.env.REFERRAL_THRESHOLD;
    if (!raw) return DEFAULT_REFERRAL_THRESHOLD;
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 1) {
      return DEFAULT_REFERRAL_THRESHOLD;
    }
    return parsed;
  }

  private getWebBaseUrl(): string {
    const fallback =
      process.env.NODE_ENV === 'production'
        ? 'https://smart-print-gamma.vercel.app'
        : 'http://localhost:3000';
    return (
      process.env.WEB_URL ||
      process.env.APP_BASE_URL ||
      fallback
    ).replace(/\/+$/, '');
  }

  async generateUniqueReferralCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = `SP${randomBytes(3).toString('hex').toUpperCase()}`;
      const existing = await this.prisma.user.findUnique({
        where: { referralCode: candidate },
        select: { id: true },
      });
      if (!existing) {
        return candidate;
      }
    }
    return `SP${randomBytes(5).toString('hex').toUpperCase()}`;
  }

  async ensureReferralCode(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, referralCode: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.referralCode) {
      return user.referralCode;
    }
    const code = await this.generateUniqueReferralCode();
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { referralCode: code },
      select: { referralCode: true },
    });
    return updated.referralCode!;
  }

  async resolveReferrerByCode(rawCode: string) {
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) {
      return null;
    }
    const referrer = await this.prisma.user.findUnique({
      where: { referralCode: normalized },
      select: { id: true, name: true, referralCode: true },
    });
    if (!referrer) {
      throw new BadRequestException('Invalid referral code');
    }
    return referrer;
  }

  private async applyFreeMonthsToShopTx(
    tx: Prisma.TransactionClient,
    shop: {
      id: string;
      subscriptionStatus: string;
      subscriptionPeriodEnd: Date | null;
    },
    months: number,
    userId: string,
    reason: string,
  ) {
    const extraDays = months * REFERRAL_FREE_SUBSCRIPTION_DAYS;
    const extraMs = extraDays * MS_PER_DAY;
    const now = Date.now();
    const baseTime =
      shop.subscriptionStatus === 'ACTIVE' &&
      shop.subscriptionPeriodEnd &&
      shop.subscriptionPeriodEnd.getTime() > now
        ? shop.subscriptionPeriodEnd.getTime()
        : now;

    const nextPeriodEnd = new Date(baseTime + extraMs);

    const updatedShop = await tx.shop.update({
      where: { id: shop.id },
      data: {
        subscriptionStatus: 'ACTIVE',
        subscriptionPeriodEnd: nextPeriodEnd,
      },
    });

    await tx.activityLog.create({
      data: {
        shopId: shop.id,
        userId,
        action: 'REFERRAL_REWARD_APPLIED',
        entityType: 'Shop',
        entityId: shop.id,
        metadata: {
          months,
          days: extraDays,
          periodEnd: nextPeriodEnd.toISOString(),
          reason,
        },
      },
    });

    return updatedShop;
  }

  async recordReferral(referredUserId: string, referrerId: string): Promise<void> {
    if (referredUserId === referrerId) {
      throw new BadRequestException('You cannot refer yourself');
    }

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.referral.findUnique({
        where: { referredUserId },
        select: { id: true },
      });
      if (existing) {
        return;
      }

      await tx.referral.create({
        data: {
          referrerId,
          referredUserId,
          status: 'PENDING',
          qualifiedAt: null,
        },
      });

      await tx.user.update({
        where: { id: referredUserId },
        data: { referredByUserId: referrerId },
      });
    });
  }

  /**
   * Transitions a referred user's PENDING referral to QUALIFIED exactly once
   * when they complete a paid subscription payment, and grants 1 free month
   * to the referrer for every `threshold` paid referrals.
   */
  async qualifyReferralForPaidUser(paidUserId: string): Promise<void> {
    const threshold = this.getThreshold();

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.referral.updateMany({
        where: {
          referredUserId: paidUserId,
          status: 'PENDING',
        },
        data: {
          status: 'QUALIFIED',
          qualifiedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        return;
      }

      const referral = await tx.referral.findUniqueOrThrow({
        where: { referredUserId: paidUserId },
        select: { referrerId: true },
      });

      if (referral.referrerId === paidUserId) {
        return;
      }

      const qualifiedCount = await tx.referral.count({
        where: { referrerId: referral.referrerId, status: 'QUALIFIED' },
      });

      const expectedEarned = Math.floor(qualifiedCount / threshold);
      const referrer = await tx.user.findUniqueOrThrow({
        where: { id: referral.referrerId },
        select: { id: true, freeMonthsEarned: true, freeMonthsClaimed: true },
      });

      if (expectedEarned > referrer.freeMonthsEarned) {
        const newlyEarned = expectedEarned - referrer.freeMonthsEarned;

        await tx.user.update({
          where: { id: referral.referrerId },
          data: { freeMonthsEarned: expectedEarned },
        });

        const primaryShop = await tx.shop.findFirst({
          where: { ownerId: referral.referrerId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            subscriptionStatus: true,
            subscriptionPeriodEnd: true,
          },
        });

        if (primaryShop) {
          await this.applyFreeMonthsToShopTx(
            tx,
            primaryShop,
            newlyEarned,
            referral.referrerId,
            `Reached ${qualifiedCount} paid referrals (threshold ${threshold})`,
          );

          await tx.user.update({
            where: { id: referral.referrerId },
            data: {
              freeMonthsClaimed: { increment: newlyEarned },
            },
          });
        }
      }
    });
  }

  async applyUnclaimedRewardsIfAny(userId: string, shopId: string) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { freeMonthsEarned: true, freeMonthsClaimed: true },
      });
      if (!user) return null;

      const available = user.freeMonthsEarned - user.freeMonthsClaimed;
      if (available <= 0) return null;

      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: {
          id: true,
          ownerId: true,
          subscriptionStatus: true,
          subscriptionPeriodEnd: true,
        },
      });
      if (!shop || shop.ownerId !== userId) {
        return null;
      }

      const updatedShop = await this.applyFreeMonthsToShopTx(
        tx,
        shop,
        available,
        userId,
        'Applied unclaimed referral reward on shop creation',
      );

      await tx.user.update({
        where: { id: userId },
        data: { freeMonthsClaimed: user.freeMonthsEarned },
      });

      return updatedShop;
    });
  }

  async claimRewardToShop(userId: string, shopId: string) {
    const shopCheck = await this.prisma.shop.findUnique({
      where: { id: shopId },
      include: { staff: { where: { userId } } },
    });
    if (!shopCheck) {
      throw new NotFoundException('Shop not found');
    }
    const isOwner =
      shopCheck.ownerId === userId ||
      shopCheck.staff.some((s) => s.role === 'OWNER');
    if (!isOwner) {
      throw new ForbiddenException('Only a shop owner can claim referral rewards');
    }

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { freeMonthsEarned: true, freeMonthsClaimed: true },
      });
      const available = user.freeMonthsEarned - user.freeMonthsClaimed;
      if (available <= 0) {
        throw new BadRequestException(
          'No free subscription months available to claim',
        );
      }

      const updatedShop = await this.applyFreeMonthsToShopTx(
        tx,
        shopCheck,
        1,
        userId,
        'Manual referral reward claim',
      );

      await tx.user.update({
        where: { id: userId },
        data: { freeMonthsClaimed: { increment: 1 } },
      });

      return {
        shop: updatedShop,
        freeMonthsAvailable: available - 1,
      };
    });
  }

  async getMyReferralSummary(userId: string): Promise<ReferralSummary> {
    const threshold = this.getThreshold();

    const [user, qualifiedCount, pendingCount, referrals] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          referralCode: true,
          freeMonthsEarned: true,
          freeMonthsClaimed: true,
        },
      }),
      this.prisma.referral.count({
        where: { referrerId: userId, status: 'QUALIFIED' },
      }),
      this.prisma.referral.count({
        where: { referrerId: userId, status: 'PENDING' },
      }),
      this.prisma.referral.findMany({
        where: { referrerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          status: true,
          createdAt: true,
          qualifiedAt: true,
          referredUser: {
            select: { name: true },
          },
        },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    let referralCode = user.referralCode;
    if (!referralCode) {
      referralCode = await this.generateUniqueReferralCode();
      await this.prisma.user.update({
        where: { id: userId },
        data: { referralCode },
      });
    }

    const progressInCurrentCycle = qualifiedCount % threshold;
    const referralsUntilNextReward = threshold - progressInCurrentCycle;
    const freeMonthsAvailable = Math.max(
      0,
      user.freeMonthsEarned - user.freeMonthsClaimed,
    );

    return {
      referralCode,
      referralLink: `${this.getWebBaseUrl()}/login?mode=register&ref=${referralCode}`,
      threshold,
      freeDaysPerReward: REFERRAL_FREE_SUBSCRIPTION_DAYS,
      qualifiedCount,
      pendingCount,
      progressInCurrentCycle,
      referralsUntilNextReward,
      freeMonthsEarned: user.freeMonthsEarned,
      freeMonthsClaimed: user.freeMonthsClaimed,
      freeMonthsAvailable,
      referrals: referrals.map((r) => ({
        id: r.id,
        referredName: r.referredUser.name,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        qualifiedAt: r.qualifiedAt ? r.qualifiedAt.toISOString() : null,
      })),
    };
  }
}
