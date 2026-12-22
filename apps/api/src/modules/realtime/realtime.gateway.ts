import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { SocketEventName, SocketRooms } from '@sunnix/shared';

@WebSocketGateway({
  cors: {
    origin: (
      process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001'
    )
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    credentials: true,
  },
})
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket) {
    this.logger.debug(`Socket connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  @SubscribeMessage('join.session')
  async joinTableSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { sessionId: string },
  ) {
    if (payload?.sessionId) {
      await client.join(SocketRooms.tableSession(payload.sessionId));
      return { joined: SocketRooms.tableSession(payload.sessionId) };
    }
    return { joined: null };
  }

  @SubscribeMessage('join.station')
  async joinStation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { branchId: string; stationId: string },
  ) {
    if (payload?.branchId && payload?.stationId) {
      const room = SocketRooms.branchStation(payload.branchId, payload.stationId);
      await client.join(room);
      return { joined: room };
    }
    return { joined: null };
  }

  @SubscribeMessage('join.waiter')
  async joinWaiter(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { branchId: string; userId: string },
  ) {
    if (payload?.branchId && payload?.userId) {
      const room = SocketRooms.branchWaiter(payload.branchId, payload.userId);
      await client.join(room);
      return { joined: room };
    }
    return { joined: null };
  }

  @SubscribeMessage('join.supervisor')
  async joinSupervisor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { branchId: string },
  ) {
    if (payload?.branchId) {
      const room = SocketRooms.branchSupervisor(payload.branchId);
      await client.join(room);
      return { joined: room };
    }
    return { joined: null };
  }

  @SubscribeMessage('join.cashier')
  async joinCashier(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { branchId: string },
  ) {
    if (payload?.branchId) {
      const room = SocketRooms.branchCashier(payload.branchId);
      await client.join(room);
      return { joined: room };
    }
    return { joined: null };
  }

  emitToRoom(room: string, event: SocketEventName, payload: unknown) {
    this.server.to(room).emit(event, payload);
  }
}
