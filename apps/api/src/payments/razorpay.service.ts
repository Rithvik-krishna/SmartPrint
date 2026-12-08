import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { paiseToRupees } from '@smartprint/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Razorpay = require('razorpay') as new (opts: {
  key_id: string;
  key_secret: string;
}) => {
  orders: {
    create: (params: {
      amount: number;
      currency: string;
      receipt: string;
    }) => Promise<{
      id: string;
      amount: number;
      currency: string;
      receipt?: string;
      status?: string;
    }>;
  };
  payments: {
    fetch: (paymentId: string) => Promise<{
      id: string;
      order_id?: string;
      amount: number;
      currency: string;
      status: string;
    }>;
  };
};

@Injectable()
export class RazorpayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private getCredentials(): { keyId: string; keySecret: string } {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      throw new UnauthorizedException(
        'Razorpay credentials are not configured (missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET).',
      );
    }
    return { keyId, keySecret };
  }

  async createOrder(input: {
    amount: number;
    currency?: string;
    receipt?: string;
  }): Promise<{ order_id: string; amount: number; currency: string }> {
    const amount = Number(input.amount);
    if (!Number.isInteger(amount) || amount < 100) {
      throw new BadRequestException(
        'Amount must be an integer of at least 100 paise (₹1.00).',
      );
    }

    const currency = (input.currency || 'INR').trim().toUpperCase();
    const receipt = (input.receipt || `rcpt_${Date.now()}`).trim().slice(0, 40);

    const { keyId, keySecret } = this.getCredentials();
    const client = new Razorpay({ key_id: keyId, key_secret: keySecret });

    try {
      const order = await client.orders.create({
        amount,
        currency,
        receipt,
      });

      return {
        order_id: order.id,
        amount: Number(order.amount),
        currency: order.currency,
      };
    } catch (err: unknown) {
      const rzpErr = err as {
        statusCode?: number;
        error?: { description?: string; code?: string };
        message?: string;
      };
      if (rzpErr?.statusCode === 401) {
        throw new UnauthorizedException(
          rzpErr.error?.description || 'Razorpay authentication failed.',
        );
      }
      throw new InternalServerErrorException(
        rzpErr?.error?.description ||
          rzpErr?.message ||
          'Failed to create Razorpay order.',
      );
    }
  }

  async verifyPayment(input: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    publicToken?: string;
    amountPaise?: number;
  }): Promise<{
    success: boolean;
    verified: boolean;
    razorpay_order_id: string;
    razorpay_payment_id: string;
  }> {
    const orderId = input.razorpay_order_id?.trim();
    const paymentId = input.razorpay_payment_id?.trim();
    const signature = input.razorpay_signature?.trim();

    if (!orderId || !paymentId || !signature) {
      throw new BadRequestException(
        'Missing required fields: razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
      );
    }

    const { keySecret } = this.getCredentials();

    const expectedSignature = createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    const providedBuf = Buffer.from(signature, 'utf8');

    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new BadRequestException('Invalid Razorpay payment signature.');
    }

    if (input.publicToken?.trim()) {
      const { keyId } = this.getCredentials();
      const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const rzpPayment = await client.payments.fetch(paymentId).catch(() => null);
      if (
        !rzpPayment ||
        rzpPayment.order_id !== orderId ||
        !['captured', 'authorized'].includes(rzpPayment.status)
      ) {
        throw new BadRequestException('Razorpay payment is not captured or order mismatch.');
      }

      const verifiedAmountPaise = Number(rzpPayment.amount);
      if (!Number.isInteger(verifiedAmountPaise) || verifiedAmountPaise <= 0) {
        throw new BadRequestException('Invalid Razorpay payment amount.');
      }

      await this.recordOrderPaymentByPublicToken(
        input.publicToken.trim(),
        orderId,
        paymentId,
        verifiedAmountPaise,
      );
    }

    return {
      success: true,
      verified: true,
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
    };
  }

  private async recordOrderPaymentByPublicToken(
    publicToken: string,
    razorpayOrderId: string,
    razorpayPaymentId: string,
    verifiedAmountPaise: number,
  ): Promise<void> {
    const existingGlobalPayment = await this.prisma.payment.findFirst({
      where: { notes: { contains: razorpayPaymentId } },
      select: { id: true, orderId: true },
    });

    const order = await this.prisma.order.findUnique({
      where: { publicToken },
      include: {
        payments: true,
        shop: { select: { id: true, ownerId: true } },
      },
    });
    if (!order) return;

    if (existingGlobalPayment) {
      if (existingGlobalPayment.orderId === order.id) return;
      throw new BadRequestException('Razorpay payment ID has already been applied to another order.');
    }

    const alreadyPaidPaise = order.payments.reduce(
      (sum, p) => sum + p.amountPaise,
      0,
    );
    const remainingPaise = Math.max(0, order.totalAmountPaise - alreadyPaidPaise);
    const amountPaise = Math.min(verifiedAmountPaise, remainingPaise);

    if (amountPaise <= 0) return;

    const newTotalPaidPaise = alreadyPaidPaise + amountPaise;
    const newPaymentStatus: PaymentStatus =
      newTotalPaidPaise >= order.totalAmountPaise ? 'PAID' : 'PARTIALLY_PAID';
    const nextOrderStatus: OrderStatus =
      order.orderStatus === 'COLLECTED' && newPaymentStatus === 'PAID'
        ? 'COMPLETED'
        : order.orderStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          orderId: order.id,
          amount: paiseToRupees(amountPaise),
          amountPaise,
          paymentMethod: 'UPI',
          paymentStatus: newPaymentStatus,
          recordedById: order.shop.ownerId,
          notes: `Razorpay payment ${razorpayPaymentId} (order ${razorpayOrderId})`,
        },
      });

      const res = await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: newPaymentStatus,
          orderStatus: nextOrderStatus,
        },
        include: {
          documents: {
            select: {
              id: true,
              originalFilename: true,
              mimeType: true,
              pageCount: true,
              fileSize: true,
              colourMode: true,
              duplexMode: true,
              paperSize: true,
              orientation: true,
              copies: true,
              pageRange: true,
              estimatedPrice: true,
              unitPricePaise: true,
              totalPricePaise: true,
              pricingSnapshot: true,
            },
          },
          payments: { orderBy: { recordedAt: 'asc' } },
          priceAdjustments: { orderBy: { createdAt: 'asc' } },
          manualItems: { orderBy: { createdAt: 'asc' } },
          printJobs: { orderBy: { createdAt: 'desc' } },
          collection: true,
        },
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId: null,
          action: 'PAYMENT_RECORDED',
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            amountPaise,
            paymentMethod: 'UPI',
            paymentStatus: newPaymentStatus,
            razorpayOrderId,
            razorpayPaymentId,
          },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
  }
}
