import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { getAllowedOrigins } from '../common/cors';

function sanitizeOrderForCustomer(order: unknown): unknown {
  if (!order || typeof order !== 'object') return order;
  const o = order as Record<string, unknown>;
  return {
    id: o.id,
    publicToken: o.publicToken,
    orderCode: o.orderCode,
    ticketNumber: o.ticketNumber,
    orderStatus: o.orderStatus,
    paymentStatus: o.paymentStatus,
    holdReason: o.holdReason ?? null,
    totalAmountPaise: o.totalAmountPaise,
    queuePosition: o.queuePosition,
    createdAt: o.createdAt,
  };
}

@WebSocketGateway({
  cors: {
    origin: (_origin, callback) => {
      if (!_origin || getAllowedOrigins().includes(_origin.replace(/\/+$/, ''))) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by WebSocket CORS'));
      }
    },
    credentials: true,
  },
})
export class RealtimeGateway {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  private extractUserId(client: Socket): string | null {
    const authToken = client.handshake.auth?.token as string | undefined;
    const headerAuth = client.handshake.headers?.authorization as string | undefined;
    const raw =
      authToken ||
      (headerAuth?.startsWith('Bearer ') ? headerAuth.slice(7) : undefined);

    const secret = process.env.JWT_SECRET;
    if (!raw || !secret || secret.length < 32) return null;
    try {
      const payload = this.jwtService.verify(raw, { secret });
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }

  @SubscribeMessage('join-shop')
  async handleJoinShop(
    @MessageBody() data: { shopId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const shopId = data?.shopId;
    if (!shopId) {
      return { ok: false, error: 'Missing shopId' };
    }

    const userId = this.extractUserId(client);
    if (!userId) {
      return { ok: false, error: 'Authentication required' };
    }

    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      include: { staff: { where: { userId } } },
    });

    if (!shop || (shop.ownerId !== userId && shop.staff.length === 0)) {
      return { ok: false, error: 'Forbidden: not a member of this shop' };
    }

    await client.join(`shop:${shopId}`);
    return { ok: true, joined: `shop:${shopId}` };
  }

  @SubscribeMessage('join-order')
  async handleJoinOrder(
    @MessageBody() data: { publicToken: string },
    @ConnectedSocket() client: Socket,
  ) {
    const publicToken = data?.publicToken;
    if (!publicToken || publicToken.length < 20) {
      return { ok: false, error: 'Invalid tracking token' };
    }

    const order = await this.prisma.order.findUnique({
      where: { publicToken },
      select: { id: true },
    });
    if (!order) {
      return { ok: false, error: 'Order not found' };
    }

    await client.join(`order:${publicToken}`);
    return { ok: true, joined: `order:${publicToken}` };
  }

  emitOrderCreated(shopId: string, order: unknown) {
    this.server.to(`shop:${shopId}`).emit('order:created', order);
  }

  emitOrderUpdated(shopId: string, publicToken: string, order: unknown) {
    this.server.to(`shop:${shopId}`).emit('order:updated', order);
    this.server
      .to(`order:${publicToken}`)
      .emit('order:updated', sanitizeOrderForCustomer(order));
  }
}
