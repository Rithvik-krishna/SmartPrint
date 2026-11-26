import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class RealtimeGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('join-shop')
  handleJoinShop(@MessageBody() data: { shopId: string }, @ConnectedSocket() client: Socket) {
    if (data?.shopId) {
      client.join(`shop:${data.shopId}`);
    }
    return { joined: data?.shopId };
  }

  @SubscribeMessage('join-order')
  handleJoinOrder(@MessageBody() data: { publicToken: string }, @ConnectedSocket() client: Socket) {
    if (data?.publicToken) {
      client.join(`order:${data.publicToken}`);
    }
    return { joined: data?.publicToken };
  }

  emitOrderCreated(shopId: string, order: unknown) {
    this.server.to(`shop:${shopId}`).emit('order:created', order);
  }

  emitOrderUpdated(shopId: string, publicToken: string, order: unknown) {
    this.server.to(`shop:${shopId}`).emit('order:updated', order);
    this.server.to(`order:${publicToken}`).emit('order:updated', order);
  }
}
