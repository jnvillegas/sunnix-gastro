import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CreateClientOrderInput,
  CreateManualOrderInput,
  SocketEvents,
  SocketRooms,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Public client order submission via QR + active session token (RN-005, RN-007, RN-009, RN-013, RN-025).
   */
  async submitClientOrder(
    qrCode: string,
    sessionToken: string,
    input: CreateClientOrderInput,
  ) {
    const tableRef = await this.prisma.withQrLookup((tx) =>
      tx.diningTable.findUnique({
        where: { qrCode },
        select: { id: true, organizationId: true, branchId: true, isActive: true },
      }),
    );
    if (!tableRef || !tableRef.isActive) {
      throw new NotFoundException('Table QR not found');
    }

    const { order, isDuplicate, waiterId, branchId } = await this.prisma.withTenant(
      tableRef.organizationId,
      async (tx) => {
        const session = await tx.tableSession.findFirst({
          where: {
            diningTableId: tableRef.id,
            sessionToken,
            status: 'OPEN',
          },
          include: {
            branch: { select: { requireSessionPin: true } },
            diningTable: { select: { number: true } },
          },
        });

        if (!session) {
          throw new ForbiddenException(
            'No active session found for this table (RN-025)',
          );
        }

        if (
          session.branch.requireSessionPin &&
          session.sessionPin &&
          input.sessionPin !== session.sessionPin
        ) {
          throw new ForbiddenException('Invalid table session PIN');
        }

        // Idempotency check (RN-013)
        const existing = await tx.order.findUnique({
          where: {
            tableSessionId_idempotencyKey: {
              tableSessionId: session.id,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: { items: true },
        });
        if (existing) {
          return {
            order: existing,
            isDuplicate: true,
            waiterId: session.assignedWaiterId,
            branchId: session.branchId,
          };
        }

        const productIds = [...new Set(input.items.map((i) => i.productId))];
        const products = await tx.product.findMany({
          where: {
            id: { in: productIds },
            branchId: session.branchId,
            isActive: true,
          },
        });

        const productMap = new Map(products.map((p) => [p.id, p]));
        let subtotalCents = 0;

        const itemsToCreate = input.items.map((item) => {
          const product = productMap.get(item.productId);
          if (!product) {
            throw new BadRequestException(`Product ${item.productId} not found`);
          }
          if (!product.isAvailable) {
            throw new BadRequestException(
              `Product "${product.name}" is currently out of stock (RN-007)`,
            );
          }
          subtotalCents += product.priceCents * item.quantity;
          return {
            productId: product.id,
            productNameSnapshot: product.name,
            unitPriceCents: product.priceCents,
            quantity: item.quantity,
            notes: item.notes,
            replacesOrderItemId: item.replacesOrderItemId,
          };
        });

        const maxOrder = await tx.order.aggregate({
          where: { branchId: session.branchId },
          _max: { orderNumber: true },
        });
        const nextOrderNumber = (maxOrder._max.orderNumber ?? 0) + 1;
        const isReplacement = input.items.some((i) => Boolean(i.replacesOrderItemId));

        const created = await tx.order.create({
          data: {
            organizationId: tableRef.organizationId,
            branchId: session.branchId,
            tableSessionId: session.id,
            assignedWaiterId: session.assignedWaiterId,
            orderNumber: nextOrderNumber,
            idempotencyKey: input.idempotencyKey,
            source: isReplacement ? 'REPLACEMENT' : 'CLIENT_QR',
            status: 'PENDING_ACCEPTANCE',
            subtotalCents,
            items: { create: itemsToCreate },
          },
          include: {
            items: true,
            tableSession: {
              include: {
                diningTable: { select: { number: true } },
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: tableRef.organizationId,
            branchId: session.branchId,
            entityType: 'Order',
            entityId: created.id,
            action: 'ORDER_SUBMITTED',
            toState: 'PENDING_ACCEPTANCE',
            metadata: {
              orderNumber: created.orderNumber,
              tableNumber: session.diningTable.number,
              subtotalCents,
            },
          },
        });

        return {
          order: created,
          isDuplicate: false,
          waiterId: session.assignedWaiterId,
          branchId: session.branchId,
        };
      },
    );

    if (!isDuplicate) {
      this.realtime.emitToRoom(
        SocketRooms.tableSession(order.tableSessionId),
        SocketEvents.ORDER_SUBMITTED,
        order,
      );
      this.realtime.emitToRoom(
        SocketRooms.branchSupervisor(branchId),
        SocketEvents.ORDER_SUBMITTED,
        order,
      );
      if (waiterId) {
        this.realtime.emitToRoom(
          SocketRooms.branchWaiter(branchId, waiterId),
          SocketEvents.ORDER_SUBMITTED,
          order,
        );
      }
    }

    return order;
  }

  /**
   * Manual order created by waiter (RN-021): immediately confirmed and routed to stations.
   */
  async createManualOrder(user: AuthUser, input: CreateManualOrderInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const { order, comandas } = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const session = await tx.tableSession.findFirst({
          where: {
            id: input.tableSessionId,
            branchId: user.branchId!,
            status: 'OPEN',
          },
        });
        if (!session) {
          throw new NotFoundException('Active table session not found');
        }

        const existing = await tx.order.findUnique({
          where: {
            tableSessionId_idempotencyKey: {
              tableSessionId: session.id,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: { items: true, comandas: true },
        });
        if (existing) {
          return { order: existing, comandas: existing.comandas };
        }

        const productIds = [...new Set(input.items.map((i) => i.productId))];
        const products = await tx.product.findMany({
          where: {
            id: { in: productIds },
            branchId: user.branchId!,
            isActive: true,
          },
        });
        const productMap = new Map(products.map((p) => [p.id, p]));
        let subtotalCents = 0;

        const itemsToCreate = input.items.map((item) => {
          const product = productMap.get(item.productId);
          if (!product) {
            throw new BadRequestException(`Product ${item.productId} not found`);
          }
          if (!product.isAvailable) {
            throw new BadRequestException(
              `Product "${product.name}" is out of stock (RN-007)`,
            );
          }
          subtotalCents += product.priceCents * item.quantity;
          return {
            productId: product.id,
            productNameSnapshot: product.name,
            unitPriceCents: product.priceCents,
            quantity: item.quantity,
            notes: item.notes,
          };
        });

        const maxOrder = await tx.order.aggregate({
          where: { branchId: user.branchId! },
          _max: { orderNumber: true },
        });

        const created = await tx.order.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            tableSessionId: session.id,
            assignedWaiterId: session.assignedWaiterId ?? user.sub,
            orderNumber: (maxOrder._max.orderNumber ?? 0) + 1,
            idempotencyKey: input.idempotencyKey,
            source: 'WAITER_MANUAL',
            status: 'CONFIRMED',
            acceptedAt: new Date(),
            subtotalCents,
            items: { create: itemsToCreate },
          },
          include: {
            items: { include: { product: { select: { prepStationId: true } } } },
          },
        });

        const createdComandas = await this.generateComandasForOrder(
          tx,
          user.organizationId,
          user.branchId!,
          created,
        );

        await this.recalculateBill(tx, session.id);

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Order',
            entityId: created.id,
            action: 'MANUAL_ORDER_CREATED',
            toState: 'CONFIRMED',
            metadata: { orderNumber: created.orderNumber, subtotalCents },
          },
        });

        return { order: created, comandas: createdComandas };
      },
    );

    this.broadcastOrderConfirmed(user.branchId, order, comandas);
    return { order, comandas };
  }

  /**
   * Lists orders for waiters/supervisors in the branch.
   */
  async listBranchOrders(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, (tx) =>
      tx.order.findMany({
        where: {
          branchId: user.branchId!,
          status: {
            in: [
              'PENDING_ACCEPTANCE',
              'CONFIRMED',
              'IN_PREPARATION',
              'READY',
              'PICKED_UP',
            ],
          },
        },
        orderBy: { submittedAt: 'desc' },
        include: {
          items: { orderBy: { createdAt: 'asc' } },
          tableSession: {
            include: {
              diningTable: { select: { id: true, number: true } },
            },
          },
          comandas: {
            include: {
              prepStation: { select: { id: true, name: true, type: true } },
            },
          },
        },
      }),
    );
  }

  /**
   * Waiter accepts a pending order (RN-005) and automatically splits comandas per PrepStation (RN-006).
   */
  async acceptOrder(user: AuthUser, orderId: string) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const { order, comandas } = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const existing = await tx.order.findFirst({
          where: { id: orderId, branchId: user.branchId! },
          include: {
            items: {
              include: { product: { select: { prepStationId: true } } },
            },
          },
        });
        if (!existing) {
          throw new NotFoundException('Order not found');
        }
        if (existing.status !== 'PENDING_ACCEPTANCE') {
          throw new BadRequestException(
            `Order cannot be accepted from state ${existing.status}`,
          );
        }

        const updated = await tx.order.update({
          where: { id: existing.id },
          data: {
            status: 'CONFIRMED',
            acceptedAt: new Date(),
            assignedWaiterId: existing.assignedWaiterId ?? user.sub,
          },
          include: {
            items: {
              include: { product: { select: { prepStationId: true } } },
            },
            tableSession: {
              include: { diningTable: { select: { number: true } } },
            },
          },
        });

        const createdComandas = await this.generateComandasForOrder(
          tx,
          user.organizationId,
          user.branchId!,
          updated,
        );

        await this.recalculateBill(tx, updated.tableSessionId);

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Order',
            entityId: updated.id,
            action: 'ORDER_ACCEPTED',
            fromState: 'PENDING_ACCEPTANCE',
            toState: 'CONFIRMED',
            metadata: { comandaCount: createdComandas.length },
          },
        });

        return { order: updated, comandas: createdComandas };
      },
    );

    this.broadcastOrderConfirmed(user.branchId, order, comandas);
    return { order, comandas };
  }

  /**
   * Waiter rejects a pending order with a justification.
   */
  async rejectOrder(user: AuthUser, orderId: string, reason: string) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const existing = await tx.order.findFirst({
          where: { id: orderId, branchId: user.branchId! },
        });
        if (!existing) {
          throw new NotFoundException('Order not found');
        }
        if (existing.status !== 'PENDING_ACCEPTANCE') {
          throw new BadRequestException(
            `Order cannot be rejected from state ${existing.status}`,
          );
        }

        const rejected = await tx.order.update({
          where: { id: existing.id },
          data: {
            status: 'REJECTED',
            rejectionReason: reason,
          },
          include: { items: true },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Order',
            entityId: rejected.id,
            action: 'ORDER_REJECTED',
            fromState: 'PENDING_ACCEPTANCE',
            toState: 'REJECTED',
            reason,
          },
        });

        return rejected;
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.tableSession(updated.tableSessionId),
      SocketEvents.ORDER_REJECTED,
      updated,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.ORDER_REJECTED,
      updated,
    );

    return updated;
  }

  private async generateComandasForOrder(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId: string,
    order: {
      id: string;
      items: Array<{ id: string; product: { prepStationId: string } }>;
    },
  ) {
    const grouped = new Map<string, string[]>();
    for (const item of order.items) {
      const stationId = item.product.prepStationId;
      const list = grouped.get(stationId) ?? [];
      list.push(item.id);
      grouped.set(stationId, list);
    }

    const maxComanda = await tx.comanda.aggregate({
      where: { branchId },
      _max: { comandaNumber: true },
    });
    let nextNumber = (maxComanda._max.comandaNumber ?? 0) + 1;

    const createdComandas = [];
    for (const [prepStationId, orderItemIds] of grouped.entries()) {
      const comanda = await tx.comanda.create({
        data: {
          organizationId,
          branchId,
          orderId: order.id,
          prepStationId,
          comandaNumber: nextNumber++,
          status: 'NEW',
          items: {
            create: orderItemIds.map((orderItemId) => ({
              orderItemId,
              status: 'NEW',
            })),
          },
        },
        include: {
          prepStation: { select: { id: true, name: true, type: true } },
          order: {
            include: {
              tableSession: {
                include: { diningTable: { select: { number: true } } },
              },
            },
          },
          items: {
            include: { orderItem: true },
          },
        },
      });
      createdComandas.push(comanda);
    }

    return createdComandas;
  }

  async recalculateBill(tx: Prisma.TransactionClient, tableSessionId: string) {
    const confirmedOrders = await tx.order.findMany({
      where: {
        tableSessionId,
        status: { notIn: ['PENDING_ACCEPTANCE', 'REJECTED', 'CANCELED'] },
      },
      include: { items: true },
    });

    let subtotalCents = 0;
    for (const ord of confirmedOrders) {
      for (const item of ord.items) {
        if (item.status !== 'CANCELED') {
          subtotalCents += item.unitPriceCents * item.quantity;
        }
      }
    }

    const bill = await tx.bill.findUnique({ where: { tableSessionId } });
    if (bill) {
      const totalCents = Math.max(0, subtotalCents - bill.discountCents);
      await tx.bill.update({
        where: { id: bill.id },
        data: { subtotalCents, totalCents },
      });
    }
  }

  private broadcastOrderConfirmed(
    branchId: string,
    order: { tableSessionId: string; assignedWaiterId: string | null },
    comandas: Array<{ prepStationId: string }>,
  ) {
    this.realtime.emitToRoom(
      SocketRooms.tableSession(order.tableSessionId),
      SocketEvents.ORDER_ACCEPTED,
      order,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(branchId),
      SocketEvents.ORDER_ACCEPTED,
      order,
    );
    if (order.assignedWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(branchId, order.assignedWaiterId),
        SocketEvents.ORDER_ACCEPTED,
        order,
      );
    }
    for (const comanda of comandas) {
      this.realtime.emitToRoom(
        SocketRooms.branchStation(branchId, comanda.prepStationId),
        SocketEvents.COMANDA_CREATED,
        comanda,
      );
    }
  }
}
