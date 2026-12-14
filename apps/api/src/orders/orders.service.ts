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
  calculateOrderTotalsPaise,
  DEFAULT_SHOP_PRICING,
  estimateWaitMinutes,
  isValidOrderTransition,
  paiseToRupees,
  PrintSettingsInput,
  rupeesToPaise,
  ShopAddon,
  ShopPricingConfig,
} from '@smartprint/shared';
import {
  OrderStatus,
  PaymentEntryType,
  PaymentMethod,
  PaymentStatus,
  PrintJobStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { DocumentsService } from '../documents/documents.service';
import { assertShopSubscriptionActive } from '../billing/subscription.helper';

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
    },
  },
  payments: {
    orderBy: { recordedAt: 'asc' as const },
  },
  priceAdjustments: {
    orderBy: { createdAt: 'asc' as const },
  },
  manualItems: {
    orderBy: { createdAt: 'asc' as const },
  },
  printJobs: {
    orderBy: { createdAt: 'desc' as const },
  },
  collection: true,
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly documentsService: DocumentsService,
  ) {}

  async createOrder(
    data: {
      shopId: string;
      customerReference?: string;
      customerPhone?: string;
      notes?: string;
      idempotencyKey?: string;
      addonIds?: string[];
      items: OrderDocumentItemInput[];
      manualItems?: {
        label: string;
        quantity: number;
        unitPricePaise: number;
        reason: string;
      }[];
    },
    isWalkIn = false,
  ) {
    const hasDocs = Boolean(data.items && data.items.length > 0);
    const hasManual = Boolean(data.manualItems && data.manualItems.length > 0);
    if (!isWalkIn && hasManual) {
      throw new ForbiddenException('Manual items are only allowed on walk-in staff orders');
    }
    if (!hasDocs && !hasManual) {
      throw new BadRequestException('At least one document or manual item is required');
    }

    const shop = await this.prisma.shop.findUnique({ where: { id: data.shopId } });
    if (!shop || shop.status !== 'ACTIVE') {
      throw new NotFoundException('Shop not found or inactive');
    }
    assertShopSubscriptionActive(shop);

    if (!isWalkIn) {
      if (!shop.isOpen) {
        throw new BadRequestException('This shop is currently closed.');
      }
      if (shop.isPaused) {
        throw new BadRequestException(
          shop.pauseMessage || 'New orders are temporarily paused.',
        );
      }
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

    const docIds = (data.items || []).map((i) => i.documentId);
    const docs = docIds.length
      ? await this.prisma.document.findMany({
          where: {
            id: { in: docIds },
            shopId: shop.id,
            orderId: null,
          },
        })
      : [];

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

    let docsSubtotalPaise = 0;
    let totalBilledPages = 0;
    const itemCalculations = (data.items || []).map((item, idx) => {
      const doc = docMap.get(item.documentId)!;
      const calc = calculateDocumentPricePaise(item, doc.pageCount, pricing);
      docsSubtotalPaise += calc.totalPricePaise;
      totalBilledPages += calc.selectedPages * Math.max(1, Math.floor(item.copies || 1));
      return { item, doc, calc, sortOrder: idx };
    });

    // Shop add-ons (optional)
    const shopAddons = Array.isArray(shop.addonsConfig)
      ? (shop.addonsConfig as unknown as ShopAddon[])
      : [];
    const selectedAddonItems = (data.addonIds || [])
      .map((id) => shopAddons.find((a) => a.id === id))
      .filter((a): a is ShopAddon => Boolean(a));
    const addonsPaise = selectedAddonItems.reduce((s, a) => s + (a.pricePaise || 0), 0);

    // Manual walk-in items (if any)
    const manualItemsData = (data.manualItems || []).map((m) => {
      const qty = Math.max(1, Math.floor(m.quantity || 1));
      const unitPaise = Math.max(0, Math.round(m.unitPricePaise || 0));
      if (!m.label?.trim() || !m.reason?.trim()) {
        throw new BadRequestException('Manual line items require a label and reason');
      }
      return {
        label: m.label.trim(),
        quantity: qty,
        unitPricePaise: unitPaise,
        totalPricePaise: qty * unitPaise,
        reason: m.reason.trim(),
      };
    });
    const manualPaise = manualItemsData.reduce((s, m) => s + m.totalPricePaise, 0);

    const totals = calculateOrderTotalsPaise(
      docsSubtotalPaise,
      totalBilledPages,
      pricing,
      addonsPaise + manualPaise,
    );

    const subtotalPaise = totals.subtotalPaise;
    const totalAmountPaise = totals.totalAmountPaise;
    const subtotalRupees = paiseToRupees(subtotalPaise);
    const totalRupees = paiseToRupees(totalAmountPaise);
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
            customerPhone: data.customerPhone?.trim() || null,
            subtotal: subtotalRupees,
            totalAmount: totalRupees,
            subtotalPaise,
            totalAmountPaise,
            orderStatus: 'WAITING_IN_QUEUE',
            paymentStatus: 'UNPAID',
            queuePosition: queueCount + 1,
            notes: data.notes,
            ...(manualItemsData.length > 0 && {
              manualItems: {
                create: manualItemsData,
              },
            }),
            collection: {
              create: {
                collectionStatus: 'PENDING',
                collectionReference: `COL-${orderCode}`,
              },
            },
          },
          include: ORDER_INCLUDE_FOR_STAFF,
        });

        for (const { item, calc, sortOrder } of itemCalculations) {
          await tx.document.update({
            where: { id: item.documentId },
            data: {
              orderId: order.id,
              sortOrder,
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
            secondsPerPage: true,
            customerUpiEnabled: true,
            upiId: true,
          },
        },
        documents: {
          orderBy: { sortOrder: 'asc' },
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
        manualItems: {
          orderBy: { createdAt: 'asc' },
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

    let ordersAhead = 0;
    let estimatedWaitMinutes = 0;
    if (['SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING', 'ON_HOLD'].includes(order.orderStatus)) {
      const [agg] = await this.prisma.$queryRaw<
        { orders_ahead: number; pages_ahead: number }[]
      >`
        SELECT COUNT(DISTINCT o."id")::int AS orders_ahead,
               COALESCE(SUM(d."page_count" * GREATEST(1, d."copies")), 0)::int AS pages_ahead
        FROM "orders" o
        LEFT JOIN "documents" d ON d."order_id" = o."id"
        WHERE o."shop_id" = ${order.shopId}
          AND o."order_status"::text IN ('SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING', 'PRINTING')
          AND o."queue_position" < ${order.queuePosition}
      `;
      ordersAhead = Number(agg?.orders_ahead) || 0;
      const pagesAhead = Number(agg?.pages_ahead) || 0;
      estimatedWaitMinutes = estimateWaitMinutes(pagesAhead, order.shop.secondsPerPage);
    }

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
      ordersAhead,
      estimatedWaitMinutes,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      shop: {
        name: order.shop.name,
        slug: order.shop.slug,
        address: order.shop.address,
        contact: order.shop.contact,
        customerUpiEnabled: order.shop.customerUpiEnabled,
        upiId: order.shop.customerUpiEnabled ? order.shop.upiId : null,
      },
      documents: order.documents,
      manualItems: order.manualItems,
      priceAdjustments: order.priceAdjustments,
    };
  }

  async cancelOrderByPublicToken(publicToken: string) {
    if (!publicToken || publicToken.length < 20) {
      throw new NotFoundException('Order not found');
    }
    const order = await this.prisma.order.findUnique({ where: { publicToken } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (!['WAITING_IN_QUEUE', 'ON_HOLD'].includes(order.orderStatus)) {
      throw new BadRequestException(
        'Orders can only be cancelled while waiting in queue or on hold',
      );
    }

    const retentionExpiresAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.update({
        where: { id: order.id },
        data: { orderStatus: 'CANCELLED' },
        include: ORDER_INCLUDE_FOR_STAFF,
      });
      await tx.document.updateMany({
        where: { orderId: order.id },
        data: { retentionExpiresAt },
      });
      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          action: 'ORDER_CANCELLED_BY_CUSTOMER',
          entityType: 'Order',
          entityId: order.id,
          metadata: { previousStatus: order.orderStatus },
        },
      });
      return res;
    });

    await this.documentsService.deleteDocumentsForOrder(order.id);
    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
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

    // Run independent queue queries in parallel to minimize DB round-trip latency
    const [grouped, collectedAgg, orders] = await Promise.all([
      this.prisma.$queryRaw<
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
      `,
      this.prisma.payment.aggregate({
        _sum: { amountPaise: true },
        where: {
          order: { shopId },
          recordedAt: { gte: startOfToday },
        },
      }),
      this.prisma.order.findMany({
        where,
        orderBy,
        ...(usePagination && {
          skip: (safePage - 1) * safePageSize,
          take: safePageSize,
        }),
        include: ORDER_INCLUDE_FOR_STAFF,
      }),
    ]);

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

    const totalCollectedTodayPaise = collectedAgg._sum.amountPaise ?? 0;
    const totalForView = counts[view] ?? counts.all;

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

    await this.assertShopAccess(order.shopId, userId, true);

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

      if (['COMPLETED', 'COLLECTED', 'CANCELLED'].includes(nextOrderStatus)) {
        await tx.document.updateMany({
          where: { orderId },
          data: { retentionExpiresAt: new Date() },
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

    if (['COMPLETED', 'COLLECTED', 'CANCELLED'].includes(updated.orderStatus)) {
      await this.documentsService.deleteDocumentsForOrder(orderId);
    }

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
    await this.assertShopAccess(order.shopId, userId, true);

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
    await this.assertShopAccess(order.shopId, userId, true);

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

    await this.assertShopAccess(order.shopId, userId, true);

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

    const shop = await this.assertShopAccess(order.shopId, userId, true);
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

    await this.assertShopAccess(order.shopId, userId, true);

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

      if (nextOrderStatus === 'COMPLETED' && order.orderStatus !== 'COMPLETED') {
        await tx.document.updateMany({
          where: { orderId: order.id },
          data: { retentionExpiresAt: new Date() },
        });
      }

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

    if (['COMPLETED', 'COLLECTED'].includes(updated.orderStatus)) {
      await this.documentsService.deleteDocumentsForOrder(order.id);
    }

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  async createWalkInOrder(
    userId: string,
    data: {
      shopId: string;
      customerReference?: string;
      customerPhone?: string;
      notes?: string;
      idempotencyKey?: string;
      items?: OrderDocumentItemInput[];
      manualItems?: {
        label: string;
        quantity: number;
        unitPricePaise: number;
        reason: string;
      }[];
    },
  ) {
    await this.assertShopAccess(data.shopId, userId, true);
    const created = await this.createOrder(
      {
        shopId: data.shopId,
        customerReference: data.customerReference,
        customerPhone: data.customerPhone,
        notes: data.notes,
        idempotencyKey: data.idempotencyKey,
        items: data.items || [],
        manualItems: data.manualItems,
      },
      true,
    );
    if (created) {
      await this.prisma.activityLog.create({
        data: {
          shopId: data.shopId,
          userId,
          action: 'WALK_IN_ORDER_CREATED',
          entityType: 'Order',
          entityId: created.id,
          metadata: { ticketNumber: created.ticketNumber },
        },
      });
    }
    return created;
  }

  async recordPrintJob(
    orderId: string,
    userId: string,
    data: {
      documentId: string;
      printStatus: PrintJobStatus;
      notes?: string;
    },
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { documents: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.assertShopAccess(order.shopId, userId, true);

    const doc = order.documents.find((d) => d.id === data.documentId);
    if (!doc) {
      throw new BadRequestException('Document does not belong to this order');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.printJob.create({
        data: {
          orderId: order.id,
          documentId: doc.id,
          copies: doc.copies,
          pageRange: doc.pageRange,
          colourMode: doc.colourMode,
          duplexMode: doc.duplexMode,
          paperSize: doc.paperSize,
          printStatus: data.printStatus,
          submittedAt: new Date(),
          ...(data.printStatus === 'COMPLETED' && { completedAt: new Date() }),
        },
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action:
            data.printStatus === 'FAILED' ? 'PRINT_JOB_FAILED' : 'PRINT_JOB_COMPLETED',
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            documentId: doc.id,
            printStatus: data.printStatus,
            notes: data.notes,
          },
        },
      });

      return tx.order.findUnique({
        where: { id: order.id },
        include: ORDER_INCLUDE_FOR_STAFF,
      });
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  async recordPaymentCorrection(
    orderId: string,
    userId: string,
    data: {
      entryType: 'VOID' | 'REFUND';
      amountPaise: number;
      paymentMethod: PaymentMethod;
      reason: string;
      relatedPaymentId?: string;
    },
  ) {
    if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
      throw new BadRequestException('Correction amountPaise must be a positive integer');
    }
    if (!data.reason?.trim()) {
      throw new BadRequestException('A reason is required for void/refund corrections');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.assertShopAccess(order.shopId, userId, true);

    const alreadyPaidPaise = order.payments.reduce((sum, p) => sum + p.amountPaise, 0);
    if (data.amountPaise > alreadyPaidPaise) {
      throw new BadRequestException(
        'Correction amount cannot exceed net collected amount',
      );
    }

    const negPaise = -Math.abs(data.amountPaise);
    const newNetPaise = alreadyPaidPaise + negPaise;

    let newPaymentStatus: PaymentStatus = 'UNPAID';
    if (newNetPaise >= order.totalAmountPaise && order.totalAmountPaise > 0) {
      newPaymentStatus = 'PAID';
    } else if (newNetPaise > 0) {
      newPaymentStatus = 'PARTIALLY_PAID';
    } else if (data.entryType === 'REFUND' && alreadyPaidPaise > 0) {
      newPaymentStatus = 'REFUNDED';
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          orderId: order.id,
          amount: paiseToRupees(negPaise),
          amountPaise: negPaise,
          entryType: data.entryType as PaymentEntryType,
          relatedPaymentId: data.relatedPaymentId || null,
          paymentMethod: data.paymentMethod,
          paymentStatus: newPaymentStatus,
          recordedById: userId,
          notes: data.reason.trim(),
        },
      });

      const res = await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: newPaymentStatus },
        include: ORDER_INCLUDE_FOR_STAFF,
      });

      await tx.activityLog.create({
        data: {
          shopId: order.shopId,
          userId,
          action: data.entryType === 'VOID' ? 'PAYMENT_VOIDED' : 'PAYMENT_REFUNDED',
          entityType: 'Order',
          entityId: order.id,
          metadata: {
            amountPaise: negPaise,
            reason: data.reason.trim(),
            relatedPaymentId: data.relatedPaymentId,
            newNetPaise,
          },
        },
      });

      return res;
    });

    this.realtime.emitOrderUpdated(order.shopId, order.publicToken, updated);
    return updated;
  }

  async lookupOrders(shopId: string, userId: string, q: string) {
    await this.assertShopAccess(shopId, userId);
    const query = q.trim();
    if (!query) return [];

    const asNum = parseInt(query.replace(/^#/, ''), 10);
    const orFilters: Prisma.OrderWhereInput[] = [
      { orderCode: { contains: query, mode: 'insensitive' } },
      { customerReference: { contains: query, mode: 'insensitive' } },
      { customerPhone: { contains: query, mode: 'insensitive' } },
      { publicToken: query },
    ];
    if (!Number.isNaN(asNum)) {
      orFilters.push({ ticketNumber: asNum });
    }

    return this.prisma.order.findMany({
      where: {
        shopId,
        OR: orFilters,
      },
      orderBy: { createdAt: 'desc' },
      take: 15,
      include: ORDER_INCLUDE_FOR_STAFF,
    });
  }

  async getTodaySummary(shopId: string, userId: string) {
    await this.assertShopAccess(shopId, userId);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const todayOrders = await this.prisma.order.findMany({
      where: { shopId, createdAt: { gte: startOfToday } },
      orderBy: { createdAt: 'desc' },
      include: ORDER_INCLUDE_FOR_STAFF,
    });

    const todayPayments = await this.prisma.payment.findMany({
      where: {
        order: { shopId },
        recordedAt: { gte: startOfToday },
      },
    });

    let expectedPaise = 0;
    const unpaidOrders: typeof todayOrders = [];
    for (const o of todayOrders) {
      if (o.orderStatus !== 'CANCELLED') {
        expectedPaise += o.totalAmountPaise;
        if (o.paymentStatus !== 'PAID') unpaidOrders.push(o);
      }
    }

    let cashPaise = 0;
    let upiPaise = 0;
    let otherPaise = 0;
    let correctionsPaise = 0;

    for (const p of todayPayments) {
      if (p.amountPaise < 0) correctionsPaise += p.amountPaise;
      if (p.paymentMethod === 'CASH') cashPaise += p.amountPaise;
      else if (p.paymentMethod === 'UPI') upiPaise += p.amountPaise;
      else otherPaise += p.amountPaise;
    }

    const netCollectedPaise = cashPaise + upiPaise + otherPaise;

    return {
      date: startOfToday.toISOString().slice(0, 10),
      totalOrders: todayOrders.length,
      expectedPaise,
      netCollectedPaise,
      outstandingPaise: Math.max(0, expectedPaise - netCollectedPaise),
      cashPaise,
      upiPaise,
      otherPaise,
      correctionsPaise,
      unpaidOrders,
    };
  }

  async exportTodayCsv(shopId: string, userId: string) {
    await this.assertShopAccess(shopId, userId);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const orders = await this.prisma.order.findMany({
      where: { shopId, createdAt: { gte: startOfToday } },
      orderBy: { createdAt: 'asc' },
      include: { payments: true },
    });

    const header = [
      'Ticket',
      'OrderCode',
      'Customer',
      'Phone',
      'Status',
      'PaymentStatus',
      'TotalINR',
      'PaidINR',
      'CreatedAt',
    ].join(',');

    const escapeCsv = (val: string | number | null | undefined) => {
      let s = String(val ?? '');
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };

    const rows = orders.map((o) => {
      const paidPaise = o.payments.reduce((s, p) => s + p.amountPaise, 0);
      return [
        o.ticketNumber,
        o.orderCode,
        escapeCsv(o.customerReference),
        escapeCsv(o.customerPhone),
        o.orderStatus,
        o.paymentStatus,
        paiseToRupees(o.totalAmountPaise).toFixed(2),
        paiseToRupees(paidPaise).toFixed(2),
        o.createdAt.toISOString(),
      ].join(',');
    });

    return [header, ...rows].join('\n');
  }

  private async assertShopAccess(
    shopId: string,
    userId: string,
    requireActiveSubscription = false,
  ) {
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
    if (requireActiveSubscription) {
      assertShopSubscriptionActive(shop);
    }
    return shop;
  }
}
