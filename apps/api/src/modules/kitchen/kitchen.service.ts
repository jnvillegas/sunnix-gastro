import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ComandaStatus as PrismaComandaStatus } from '@prisma/client';
import {
  MarkItemOutOfStockInput,
  SocketEvents,
  SocketRooms,
  UpdateComandaStatusInput,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const VALID_TRANSITIONS: Record<PrismaComandaStatus, PrismaComandaStatus[]> = {
  NEW: ['IN_PREPARATION', 'CANCELED'],
  IN_PREPARATION: ['READY', 'CANCELED'],
  READY: ['PICKED_UP', 'CANCELED'],
  PICKED_UP: ['DELIVERED'],
  DELIVERED: [],
  CANCELED: [],
};

@Injectable()
export class KitchenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly ordersService: OrdersService,
  ) {}

  async listStations(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }
    return this.prisma.withTenant(user.organizationId, (tx) =>
      tx.prepStation.findMany({
        where: { branchId: user.branchId!, isActive: true },
        orderBy: { name: 'asc' },
      }),
    );
  }

  async listStationComandas(user: AuthUser, stationId: string) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, (tx) =>
      tx.comanda.findMany({
        where: {
          branchId: user.branchId!,
          prepStationId: stationId,
          status: { in: ['NEW', 'IN_PREPARATION', 'READY', 'PICKED_UP'] },
        },
        orderBy: { receivedAt: 'asc' },
        include: {
          prepStation: { select: { id: true, name: true, type: true } },
          order: {
            include: {
              tableSession: {
                include: {
                  diningTable: { select: { number: true } },
                  assignedWaiter: { select: { id: true, fullName: true } },
                },
              },
            },
          },
          items: {
            include: { orderItem: true },
          },
        },
      }),
    );
  }

  async updateComandaStatus(
    user: AuthUser,
    comandaId: string,
    input: UpdateComandaStatusInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const comanda = await tx.comanda.findFirst({
          where: { id: comandaId, branchId: user.branchId! },
          include: {
            items: true,
            order: {
              include: {
                tableSession: {
                  include: { diningTable: { select: { number: true } } },
                },
              },
            },
          },
        });

        if (!comanda) {
          throw new NotFoundException('Comanda not found');
        }

        const nextStatus = input.status as PrismaComandaStatus;
        if (!VALID_TRANSITIONS[comanda.status].includes(nextStatus)) {
          throw new BadRequestException(
            `Invalid transition from ${comanda.status} to ${nextStatus}`,
          );
        }

        const now = new Date();
        const timestamps: Record<string, Date> = {};
        if (nextStatus === 'IN_PREPARATION') timestamps.startedAt = now;
        if (nextStatus === 'READY') timestamps.readyAt = now;
        if (nextStatus === 'PICKED_UP') timestamps.pickedUpAt = now;
        if (nextStatus === 'DELIVERED') timestamps.deliveredAt = now;

        const saved = await tx.comanda.update({
          where: { id: comanda.id },
          data: { status: nextStatus, ...timestamps },
          include: {
            prepStation: { select: { id: true, name: true, type: true } },
            order: {
              include: {
                tableSession: {
                  include: { diningTable: { select: { number: true } } },
                },
              },
            },
            items: { include: { orderItem: true } },
          },
        });

        // Update non-canceled comanda items & order items
        const activeOrderItemIds = comanda.items
          .filter((ci) => ci.status !== 'CANCELED')
          .map((ci) => ci.orderItemId);

        if (activeOrderItemIds.length > 0) {
          await tx.comandaItem.updateMany({
            where: {
              comandaId: comanda.id,
              status: { not: 'CANCELED' },
            },
            data: { status: nextStatus },
          });

          await tx.orderItem.updateMany({
            where: {
              id: { in: activeOrderItemIds },
              status: { not: 'CANCELED' },
            },
            data: {
              status: nextStatus,
              ...(nextStatus === 'CANCELED' && input.reason
                ? { cancelReason: input.reason }
                : {}),
            },
          });
        }

        // Sync parent order aggregate status
        const siblingComandas = await tx.comanda.findMany({
          where: { orderId: comanda.orderId },
        });
        const allDelivered = siblingComandas.every(
          (c) => c.status === 'DELIVERED' || c.status === 'CANCELED',
        );
        const allCanceled = siblingComandas.every((c) => c.status === 'CANCELED');
        const anyReady = siblingComandas.some((c) => c.status === 'READY');
        const anyInPrep = siblingComandas.some(
          (c) => c.status === 'IN_PREPARATION',
        );

        let nextOrderStatus = comanda.order.status;
        if (allCanceled) nextOrderStatus = 'CANCELED';
        else if (allDelivered) nextOrderStatus = 'DELIVERED';
        else if (anyReady) nextOrderStatus = 'READY';
        else if (anyInPrep) nextOrderStatus = 'IN_PREPARATION';

        await tx.order.update({
          where: { id: comanda.orderId },
          data: {
            status: nextOrderStatus,
            ...(nextOrderStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
          },
        });

        if (nextStatus === 'CANCELED') {
          await this.ordersService.recalculateBill(
            tx,
            comanda.order.tableSessionId,
          );
        }

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Comanda',
            entityId: comanda.id,
            action: 'COMANDA_STATUS_CHANGED',
            fromState: comanda.status,
            toState: nextStatus,
            reason: input.reason,
          },
        });

        return saved;
      },
    );

    const sessionId = updated.order.tableSessionId;
    const waiterId = updated.order.assignedWaiterId;

    this.realtime.emitToRoom(
      SocketRooms.branchStation(user.branchId, updated.prepStationId),
      SocketEvents.COMANDA_STATUS_CHANGED,
      updated,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.COMANDA_STATUS_CHANGED,
      updated,
    );
    this.realtime.emitToRoom(
      SocketRooms.tableSession(sessionId),
      SocketEvents.COMANDA_STATUS_CHANGED,
      updated,
    );
    if (waiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, waiterId),
        SocketEvents.COMANDA_STATUS_CHANGED,
        updated,
      );
    }

    return updated;
  }

  /**
   * Immutable cancellation of an ordered item when Kitchen/Bar runs out of stock (5.10, RN-008, RN-023).
   */
  async markOrderItemOutOfStock(
    user: AuthUser,
    orderItemId: string,
    input: MarkItemOutOfStockInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const result = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const orderItem = await tx.orderItem.findFirst({
          where: {
            id: orderItemId,
            order: { branchId: user.branchId! },
          },
          include: {
            product: true,
            order: {
              include: {
                tableSession: {
                  include: { diningTable: { select: { number: true } } },
                },
              },
            },
            comandaItems: true,
          },
        });

        if (!orderItem) {
          throw new NotFoundException('Order item not found');
        }
        if (orderItem.status === 'DELIVERED' || orderItem.status === 'CANCELED') {
          throw new BadRequestException(
            `Cannot mark item out of stock in status ${orderItem.status}`,
          );
        }

        await tx.orderItem.update({
          where: { id: orderItem.id },
          data: {
            status: 'CANCELED',
            cancelReason: input.reason,
          },
        });

        await tx.comandaItem.updateMany({
          where: { orderItemId: orderItem.id },
          data: { status: 'CANCELED' },
        });

        if (input.markProductUnavailable) {
          await tx.product.update({
            where: { id: orderItem.productId },
            data: { isAvailable: false },
          });
        }

        // Recalculate order subtotal (excluding canceled items, RN-008)
        const remainingItems = await tx.orderItem.findMany({
          where: { orderId: orderItem.orderId, status: { not: 'CANCELED' } },
        });
        const newSubtotal = remainingItems.reduce(
          (sum, i) => sum + i.unitPriceCents * i.quantity,
          0,
        );
        await tx.order.update({
          where: { id: orderItem.orderId },
          data: {
            subtotalCents: newSubtotal,
            ...(remainingItems.length === 0 ? { status: 'CANCELED' } : {}),
          },
        });

        await this.ordersService.recalculateBill(
          tx,
          orderItem.order.tableSessionId,
        );

        const alternatives = await tx.product.findMany({
          where: {
            branchId: user.branchId!,
            categoryId: orderItem.product.categoryId,
            isActive: true,
            isAvailable: true,
            id: { not: orderItem.productId },
          },
          take: 3,
          orderBy: { displayOrder: 'asc' },
          select: { id: true, name: true, priceCents: true, description: true },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'OrderItem',
            entityId: orderItem.id,
            action: 'ITEM_CANCELED_OUT_OF_STOCK',
            fromState: orderItem.status,
            toState: 'CANCELED',
            reason: input.reason,
            metadata: {
              productName: orderItem.productNameSnapshot,
              markProductUnavailable: input.markProductUnavailable,
            },
          },
        });

        return {
          orderItemId: orderItem.id,
          orderId: orderItem.orderId,
          tableSessionId: orderItem.order.tableSessionId,
          tableNumber: orderItem.order.tableSession.diningTable.number,
          waiterId: orderItem.order.assignedWaiterId,
          productId: orderItem.productId,
          productName: orderItem.productNameSnapshot,
          reason: input.reason,
          alternatives,
        };
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.tableSession(result.tableSessionId),
      SocketEvents.ITEM_OUT_OF_STOCK,
      result,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.ITEM_OUT_OF_STOCK,
      result,
    );
    if (result.waiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, result.waiterId),
        SocketEvents.ITEM_OUT_OF_STOCK,
        result,
      );
    }

    return result;
  }
}
