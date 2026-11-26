import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  ACTIVE_QUEUE_STATUSES,
  calculateDocumentPricePaise,
  DEFAULT_SHOP_PRICING,
  isValidOrderTransition,
  paiseToRupees,
  PrintSettingsInput,
  rupeesToPaise,
  ShopPricingConfig,
} from '@smartprint/shared';
import { OrderStatus, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface OrderDocumentItemInput extends PrintSettingsInput {
  documentId: string;
}

const ORDER_INCLUDE_FOR_STAFF = {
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
  payments: true,
  priceAdjustments: {
    orderBy: { createdAt: 'asc' as const },
  },
  collection: true,
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async createOrder(data: {
    shopId: string;
    customerReference?: string;
    notes?: string;
    idempotencyKey?: string;
    items: OrderDocumentItemInput[];
  }) {
    if (!data.items || data.items.length === 0) {
      throw new BadRequestException('At least one document is required');
    }

    const shop = await this.prisma.shop.findUnique({ where: { id: data.shopId } });
    if (!shop || shop.status !== 'ACTIVE') {
      throw new NotFoundException('Shop not found or inactive');
    }

    const cleanIdempotencyKey = data.idempotencyKey?.trim() || undefined;
    if (cleanIdempotencyKey) {
      const existing = await this.prisma.order.findUnique({
        where: {
          shopId_idempotencyKey: {
            shopId: shop.id,
            idempotencyKey: cleanIdempotencyKey,
          },
        },
        include: ORDER_INCLUDE_FOR_STAFF,
      });
      if (existing) {
        return existing;
      }
    }

    const pricing =
      (shop.pricingConfig as unknown as ShopPricingConfig) || DEFAULT_SHOP_PRICING;

    const docIds = data.items.map((i) => i.documentId);
    const docs = await this.prisma.document.findMany({
      where: {
        id: { in: docIds },
        shopId: shop.id,
        orderId: null,
      },
    });

    if (docs.length !== docIds.length) {
      if (cleanIdempotencyKey) {
        const existing = await this.prisma.order.findUnique({
          where: {
            shopId_idempotencyKey: {
              shopId: shop.id,
              idempotencyKey: cleanIdempotencyKey,
            },
          },
          include: ORDER_INCLUDE_FOR_STAFF,
        });
        if (existing) {
          return existing;
        }
      }
      throw new BadRequestException(
        'One or more documents are invalid or already attached to an order',
      );
    }

    const docMap = new Map(docs.map((d) => [d.id, d]));

    let subtotalPaise = 0;
    const itemCalculations = data.items.map((item) => {
      const doc = docMap.get(item.documentId)!;
      const calc = calculateDocumentPricePaise(item, doc.pageCount, pricing);
      subtotalPaise += calc.totalPricePaise;
      return { item, doc, calc };
    });

    const subtotalRupees = paiseToRupees(subtotalPaise);
    const publicToken = randomBytes(24).toString('base64url');

    const queueCount = await this.prisma.order.count({
      where: {
        shopId: shop.id,
        orderStatus: { in: ['SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING', 'PRINTING'] },
      },
    });

    let createdOrder;
    try {
      createdOrder = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 300000');

        if (cleanIdempotencyKey) {
          const existingInTx = await tx.order.findUnique({
            where: {
              shopId_idempotencyKey: {
                shopId: shop.id,
                idempotencyKey: cleanIdempotencyKey,
              },
            },
            include: ORDER_INCLUDE_FOR_STAFF,
          });
          if (existingInTx) {
            return existingInTx;
          }
        }

        const updatedShop = await tx.shop.update({
          where: { id: shop.id },
          data: { lastTicketNumber: { increment: 1 } },
        });

        const ticketNumber = updatedShop.lastTicketNumber;
        const prefix =
          shop.slug.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'SP';
        const shopTag = shop.id.slice(-3).toUpperCase();
        const orderCode = `SP-${prefix}${shopTag}-${String(ticketNumber).padStart(4, '0')}`;

        const order = await tx.order.create({
          data: {
            shopId: shop.id,
            orderCode,
            publicToken,
            idempotencyKey: cleanIdempotencyKey ?? null,
            ticketNumber,
            customerReference: data.customerReference?.trim() || `Customer #${ticketNumber}`,
            subtotal: subtotalRupees,
            totalAmount: subtotalRupees,
            subtotalPaise,
            totalAmountPaise: subtotalPaise,
            orderStatus: 'WAITING_IN_QUEUE',
            paymentStatus: 'UNPAID',
            queuePosition: queueCount + 1,
            notes: data.notes,
            collection: {
              create: {
                collectionStatus: 'PENDING',
                collectionReference: `COL-${orderCode}`,
              },
            },
          },
          include: ORDER_INCLUDE_FOR_STAFF,
        });

        for (const { item, calc } of itemCalculations) {
          await tx.document.update({
            where: { id: item.documentId },
            data: {
              orderId: order.id,
              colourMode: item.colourMode,
              duplexMode: item.duplexMode,
              paperSize: item.paperSize,
              orientation: item.orientation,
              copies: Math.max(1, Math.floor(item.copies || 1)),
              pageRange: item.pageRange || null,
              estimatedPrice: paiseToRupees(calc.totalPricePaise),
              unitPricePaise: calc.unitPricePaise,
              totalPricePaise: calc.totalPricePaise,
              pricingSnapshot: calc.snapshot as unknown as Prisma.InputJsonValue,
            },
          });
        }

        return order;
      }, { maxWait: 180000, timeout: 180000 });
    } catch (err: unknown) {
      const prismaErr = err as { code?: string };
      if ((prismaErr?.code === 'P2002' || prismaErr?.code === 'P2028') && cleanIdempotencyKey) {
        const existing = await this.prisma.order.findUnique({
          where: {
            shopId_idempotencyKey: {
              shopId: shop.id,
              idempotencyKey: cleanIdempotencyKey,
            },
          },
          include: ORDER_INCLUDE_FOR_STAFF,
        });
        if (existing) {
          return existing;
        }
      }
      throw err;
    }

    if (createdOrder) {
      await this.prisma.activityLog.create({
        data: {
          shopId: shop.id,
          action: 'ORDER_CREATED',
          entityType: 'Order',
          entityId: createdOrder.id,
          metadata: {
            ticketNumber: createdOrder.ticketNumber,
            subtotalPaise,
            documentCount: itemCalculations.length,
          },
        },
      });
    }

    this.realtime.emitOrderCreated(shop.id, createdOrder);

    return createdOrder;
  }

  /**
   * Public tracking endpoint: ONLY accepts unguessable >=128-bit publicToken.
   * Sequential orderCodes (e.g. SP-JKSP-0001) return 404 and expose nothing.
   */
  async trackOrderByPublicToken(publicToken: string) {
    if (!publicToken || publicToken.length < 20) {
      throw new NotFoundException('Order not found');
    }

    const order = await this.prisma.order.findUnique({
      where: { publicToken },
      include: {
        shop: {
          select: {
            name: true,
            slug: true,
            address: true,
            contact: true,
          },
        },
        documents: {
          select: {
            id: true,
            originalFilename: true,
            pageCount: true,
            colourMode: true,
            duplexMode: true,
            paperSize: true,
            orientation: true,
            copies: true,
            pageRange: true,
            estimatedPrice: true,
            totalPricePaise: true,
          },
        },
        payments: {
          select: {
            amountPaise: true,
            paymentMethod: true,
            recordedAt: true,
          },
        },
        priceAdjustments: {
          where: { visibleToCustomer: true },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            amountPaise: true,
            reason: true,
            createdAt: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const paidAmountPaise = order.payments.reduce((sum, p) => sum + p.amountPaise, 0);
    const totalAmountPaise = order.totalAmountPaise;
    const remainingBalancePaise = Math.max(0, totalAmountPaise - paidAmountPaise);
    const totalAmount = paiseToRupees(totalAmountPaise);

    return {
      id: order.id,
      publicToken: order.publicToken,
      orderCode: order.orderCode,
      ticketNumber: order.ticketNumber,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      holdReason: order.holdReason,
      subtotalPaise: order.subtotalPaise,
      subtotal: paiseToRupees(order.subtotalPaise),
      totalAmount,
      totalAmountPaise,
      paidAmountPaise,
      paidAmount: paiseToRupees(paidAmountPaise),
      remainingBalancePaise,
      remainingBalance: paiseToRupees(remainingBalancePaise),
      queuePosition: order.queuePosition,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      shop: order.shop,
      documents: order.documents,
      priceAdjustments: order.priceAdjustments,
    };
  }

  async getShopQueue(
    shopId: string,
    userId: string,
    view: 'active' | 'ready' | 'unpaid' | 'completed' | 'all' = 'active',
    page = 1,
    pageSize = 20,
  ) {
    await this.assertShopAccess(shopId, userId);

    const safePage = Math.max(1, Math.floor(page || 1));
    const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize || 20)));

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const activeStatuses = [...ACTIVE_QUEUE_STATUSES] as OrderStatus[];
    const activeSet = new Set<string>(activeStatuses);
    const pendingSet = new Set<string>([
      'SUBMITTED',
      'WAITING_IN_QUEUE',
      'PROCESSING',
      'ON_HOLD',
    ]);

    // Single server-side grouped count query (never fetches all orders)
    const grouped = await this.prisma.$queryRaw<
      {
        order_status: string;
        payment_status: string;
        is_today: boolean;
        cnt: number;
      }[]
    >`
      WITH base AS (
        SELECT "order_status"::text AS order_status,
               "payment_status"::text AS payment_status,
               ("created_at" >= ${startOfToday}) AS is_today
        FROM "orders"
        WHERE "shop_id" = ${shopId}
      )
      SELECT order_status, payment_status, is_today, COUNT(*)::int AS cnt
      FROM base
      GROUP BY order_status, payment_status, is_today
    `;

    const counts = { active: 0, ready: 0, unpaid: 0, completed: 0, all: 0 };
    let ordersToday = 0;
    let pendingOrders = 0;
    let printingOrders = 0;
    let completedOrders = 0;

    for (const row of grouped) {
      const c = Number(row.cnt) || 0;
      counts.all += c;
      if (row.is_today) ordersToday += c;
      if (activeSet.has(row.order_status)) counts.active += c;
      if (row.order_status === 'READY_FOR_COLLECTION') counts.ready += c;
      if (row.payment_status !== 'PAID' && row.order_status !== 'CANCELLED') {
        counts.unpaid += c;
      }
      if (['COLLECTED', 'COMPLETED'].includes(row.order_status)) {
        completedOrders += c;
        if (row.is_today) counts.completed += c;
      }
      if (pendingSet.has(row.order_status)) pendingOrders += c;
      if (row.order_status === 'PRINTING') printingOrders += c;
    }

    const collectedAgg = await this.prisma.payment.aggregate({
      _sum: { amountPaise: true },
      where: {
        order: { shopId },
        recordedAt: { gte: startOfToday },
      },
    });
    const totalCollectedTodayPaise = collectedAgg._sum.amountPaise ?? 0;

    let where: Prisma.OrderWhereInput = { shopId };
    let orderBy: Prisma.OrderOrderByWithRelationInput[] = [
      { queuePosition: 'asc' },
      { createdAt: 'asc' },
    ];
    let usePagination = false;

    if (view === 'active') {
      where = { shopId, orderStatus: { in: activeStatuses } };
    } else if (view === 'ready') {
      where = { shopId, orderStatus: 'READY_FOR_COLLECTION' };
    } else if (view === 'unpaid') {
      where = {
        shopId,
        paymentStatus: { not: 'PAID' },
        orderStatus: { not: 'CANCELLED' },
      };
    } else if (view === 'completed') {
      where = {
        shopId,
        orderStatus: { in: ['COLLECTED', 'COMPLETED'] },
        createdAt: { gte: startOfToday },
      };
      orderBy = [{ createdAt: 'desc' }];
      usePagination = true;
    } else if (view === 'all') {
      where = { shopId };
      orderBy = [{ createdAt: 'desc' }];
      usePagination = true;
    }

    const totalForView = counts[view] ?? counts.all;
    const orders = await this.prisma.order.findMany({
      where,
      orderBy,
      ...(usePagination && {
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      include: ORDER_INCLUDE_FOR_STAFF,
    });

    const stats = {
      ordersToday,
      pendingOrders,
      printingOrders,
      readyForCollection: counts.ready,
      completedOrders,
      unpaidOrders: counts.unpaid,
      totalCollectedTodayPaise,
      totalCollectedToday: paiseToRupees(totalCollectedTodayPaise),
    };

    return {
      orders,
      counts,
      stats,
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        total: totalForView,
        totalPages: Math.max(1, Math.ceil(totalForView / safePageSize)),
      },
    };
  }

  async updateOrderStatus(
    orderId: string,
    userId: string,
    status: OrderStatus,
    notes?: string,
    holdReason?: string,
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    await this.assertShopAccess(order.shopId, userId);

    if (!isValidOrderTransition(order.orderStatus, status)) {
      throw new BadRequestException(
        `Invalid order status transition from ${order.orderStatus} to ${status}`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextOrderStatus: OrderStatus =
        status === 'COLLECTED' && order.paymentStatus === 'PAID'
          ? 'COMPLETED'
          : status;

      const nextHoldReason =
        nextOrderStatus === 'ON_HOLD'
          ? holdReason?.trim() || order.holdReason || null
          : ['WAITING_IN_QUEUE', 'PRINTING', 'PROCESSING'].includes(nextOrderStatus)
            ? null
            : order.holdReason;

      const res = await tx.order.update({
        where: { id: orderId },
        data: {
          orderStatus: nextOrderStatus,
          holdReason: nextHoldReason,
          ...(notes !== undefined && { notes }),
        },
        include: ORDER_INCLUDE_FOR_STAFF,
      });

      if (status === 'READY_FOR_COLLECTION') {
        await tx.collection.updateMany({
          where: { orderId },
          data: { collectionStatus: 'READY' },
        });
      } else if (status === 'COLLECTED' || nextOrderStatus === 'COMPLETED') {
        await tx.collection.updateMany({
          where: { orderId },
          data: {
            collectionStatus: 'COLLECTED',
            collectedById: userId,
            collectedAt: new Date(),
          },
        });
      }

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: `ORDER_STATUS_${nextOrderStatus}`,
          entityType: 'Order',
          entityId: order.id,
          metadata: { previousStatus: order.orderStatus, newStatus: nextOrderStatus },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  /**
   * Moves an active order behind the next active order without changing status.
   */
  async skipOrder(orderId: string, userId: string) {
    return this.reorderOrder(orderId, userId, 'DOWN', 'ORDER_SKIPPED');
  }

  /**
   * Moves an active order UP or DOWN in queuePosition and writes ActivityLog.
   */
  async reorderOrder(
    orderId: string,
    userId: string,
    direction: 'UP' | 'DOWN',
    actionName: 'ORDER_REORDERED' | 'ORDER_SKIPPED' = 'ORDER_REORDERED',
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.assertShopAccess(order.shopId, userId);

    const activeStatuses = [...ACTIVE_QUEUE_STATUSES] as OrderStatus[];
    const activeOrders = await this.prisma.order.findMany({
      where: { shopId: order.shopId, orderStatus: { in: activeStatuses } },
      orderBy: [{ queuePosition: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, queuePosition: true },
    });

    const idx = activeOrders.findIndex((o) => o.id === order.id);
    if (idx === -1) {
      throw new BadRequestException('Only active queue orders can be reordered');
    }

    const swapIdx = direction === 'UP' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= activeOrders.length) {
      throw new BadRequestException(
        direction === 'UP' ? 'Order is already first in queue' : 'Order is already last in queue',
      );
    }

    const target = activeOrders[swapIdx];
    const currentPos = order.queuePosition;
    const targetPos =
      target.queuePosition === currentPos
        ? direction === 'UP'
          ? Math.max(1, currentPos - 1)
          : currentPos + 1
        : target.queuePosition;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: target.id },
        data: { queuePosition: currentPos },
      });
      const res = await tx.order.update({
        where: { id: order.id },
        data: { queuePosition: targetPos },
        include: ORDER_INCLUDE_FOR_STAFF,
      });
      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: actionName,
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            direction,
            fromPosition: currentPos,
            toPosition: targetPos,
            swappedWithOrderId: target.id,
          },
        },
      });
      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  async reprintOrder(orderId: string, userId: string, reason?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE_FOR_STAFF,
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.assertShopAccess(order.shopId, userId);

    await this.prisma.activityLog.create({
      data: {
        shopId: order.shopId,
        userId,
        action: 'ORDER_REPRINTED',
        entityType: 'Order',
        entityId: order.id,
        metadata: { reason: reason?.trim() || 'Operator requested reprint' },
      },
    });

    return order;
  }

  /**
   * Reverts ONLY the last non-financial order status transition.
   * Cannot reopen COLLECTED, COMPLETED, or CANCELLED orders that have any payment recorded.
   */
  async revertLastStatus(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    await this.assertShopAccess(order.shopId, userId);

    if (
      ['COLLECTED', 'COMPLETED', 'CANCELLED'].includes(order.orderStatus) &&
      order.payments.length > 0
    ) {
      throw new BadRequestException(
        'Cannot reopen a collected, completed, or cancelled order that has recorded payments',
      );
    }

    const lastStatusLog = await this.prisma.activityLog.findFirst({
      where: {
        shopId: order.shopId,
        entityType: 'Order',
        entityId: order.id,
        action: { startsWith: 'ORDER_STATUS_' },
      },
      orderBy: { createdAt: 'desc' },
    });

    const meta = lastStatusLog?.metadata as
      | { previousStatus?: OrderStatus; newStatus?: OrderStatus }
      | null
      | undefined;

    if (!lastStatusLog || !meta?.previousStatus) {
      throw new BadRequestException('No previous status transition available to revert');
    }

    const previousStatus = meta.previousStatus;

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.update({
        where: { id: order.id },
        data: { orderStatus: previousStatus },
        include: ORDER_INCLUDE_FOR_STAFF,
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: 'ORDER_STATUS_REVERTED',
          entityType: 'Order',
          entityId: order.id,
          metadata: { fromStatus: order.orderStatus, revertedTo: previousStatus },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  /**
   * Append-only PriceAdjustment record. Never modifies historical unit snapshots.
   */
  async addPriceAdjustment(
    orderId: string,
    userId: string,
    data: { amountPaise: number; reason: string; visibleToCustomer?: boolean },
  ) {
    if (!Number.isInteger(data.amountPaise) || data.amountPaise === 0) {
      throw new BadRequestException('amountPaise must be a non-zero integer');
    }
    if (!data.reason?.trim()) {
      throw new BadRequestException('A reason is required for price adjustments');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { priceAdjustments: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const shop = await this.assertShopAccess(order.shopId, userId);
    const isOwner =
      shop.ownerId === userId ||
      shop.staff.some((s) => s.userId === userId && s.role === 'OWNER');
    if (!isOwner) {
      throw new ForbiddenException('Only shop owners can adjust order prices');
    }

    const basePaise = order.subtotalPaise;
    const existingAdjPaise = order.priceAdjustments.reduce(
      (sum, a) => sum + a.amountPaise,
      0,
    );
    const newTotalPaise = Math.max(0, basePaise + existingAdjPaise + data.amountPaise);
    const newTotalRupees = paiseToRupees(newTotalPaise);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.priceAdjustment.create({
        data: {
          orderId: order.id,
          amountPaise: data.amountPaise,
          reason: data.reason.trim(),
          adjustedById: userId,
          visibleToCustomer: data.visibleToCustomer ?? true,
        },
      });

      const res = await tx.order.update({
        where: { id: order.id },
        data: {
          totalAmountPaise: newTotalPaise,
          totalAmount: newTotalRupees,
        },
        include: ORDER_INCLUDE_FOR_STAFF,
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: 'PRICE_ADJUSTED',
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            amountPaise: data.amountPaise,
            reason: data.reason.trim(),
            newTotalPaise,
          },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  async recordPayment(
    orderId: string,
    userId: string,
    data: {
      amountPaise?: number;
      amount?: number;
      paymentMethod: PaymentMethod;
      notes?: string;
    },
  ) {
    const amountPaise =
      data.amountPaise !== undefined
        ? data.amountPaise
        : data.amount !== undefined
          ? rupeesToPaise(data.amount)
          : 0;

    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new BadRequestException('Payment amountPaise must be a positive integer');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    await this.assertShopAccess(order.shopId, userId);

    const alreadyPaidPaise = order.payments.reduce((sum, p) => sum + p.amountPaise, 0);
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
          paymentMethod: data.paymentMethod,
          paymentStatus: newPaymentStatus,
          recordedById: userId,
          notes: data.notes,
        },
      });

      const res = await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: newPaymentStatus,
          orderStatus: nextOrderStatus,
        },
        include: ORDER_INCLUDE_FOR_STAFF,
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: 'PAYMENT_RECORDED',
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            amountPaise,
            paymentMethod: data.paymentMethod,
            paymentStatus: newPaymentStatus,
          },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  private async assertShopAccess(shopId: string, userId: string) {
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
