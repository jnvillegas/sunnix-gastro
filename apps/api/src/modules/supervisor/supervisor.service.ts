import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SocketEvents, SocketRooms } from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface OperationalAlert {
  id: string;
  type:
    | 'ORDER_ACCEPT_DELAY'
    | 'PREP_DELAY'
    | 'PICKUP_DELAY'
    | 'ATTENTION_DELAY'
    | 'BILL_DELIVERY_DELAY'
    | 'BILL_PAYMENT_DELAY';
  tableNumber: string;
  title: string;
  detail: string;
  elapsedSec: number;
  thresholdSec: number;
}

@Injectable()
export class SupervisorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getOverview(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const [tables, waiters, slaConfig, activeComandas, activeAttentions, activeBills] =
        await Promise.all([
          tx.diningTable.findMany({
            where: { branchId: user.branchId!, isActive: true },
            orderBy: { number: 'asc' },
            include: {
              sector: { select: { id: true, name: true } },
              assignedWaiter: { select: { id: true, fullName: true } },
              sessions: {
                where: { status: 'OPEN' },
                take: 1,
                include: {
                  assignedWaiter: { select: { id: true, fullName: true } },
                  bill: true,
                  orders: {
                    where: { status: { notIn: ['REJECTED', 'CANCELED'] } },
                    select: {
                      id: true,
                      orderNumber: true,
                      status: true,
                      submittedAt: true,
                    },
                  },
                  attentionRequests: {
                    where: {
                      status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] },
                    },
                    select: { id: true, status: true, requestedAt: true, reason: true },
                  },
                },
              },
            },
          }),
          tx.staffUser.findMany({
            where: {
              branchId: user.branchId!,
              role: 'WAITER',
              isActive: true,
            },
            orderBy: { fullName: 'asc' },
            select: { id: true, fullName: true, email: true },
          }),
          tx.slaAlertConfig.findUnique({
            where: { branchId: user.branchId! },
          }),
          tx.comanda.findMany({
            where: {
              branchId: user.branchId!,
              status: { in: ['NEW', 'IN_PREPARATION', 'READY'] },
            },
            include: {
              prepStation: { select: { name: true, type: true } },
              order: {
                include: {
                  tableSession: {
                    include: { diningTable: { select: { number: true } } },
                  },
                },
              },
            },
          }),
          tx.attentionRequest.findMany({
            where: {
              branchId: user.branchId!,
              status: { in: ['PENDING', 'ACKNOWLEDGED'] },
            },
            include: {
              tableSession: {
                include: { diningTable: { select: { number: true } } },
              },
            },
          }),
          tx.bill.findMany({
            where: {
              branchId: user.branchId!,
              status: { in: ['BILL_REQUESTED', 'BILL_PRESENTED', 'PARTIAL_PAYMENT'] },
            },
            include: {
              tableSession: {
                include: { diningTable: { select: { number: true } } },
              },
            },
          }),
        ]);

      const cfg = slaConfig ?? {
        orderAcceptMaxSec: 180,
        kitchenPrepMaxSec: 1500,
        barPrepMaxSec: 420,
        pickupMaxSec: 180,
        attentionCallMaxSec: 300,
        billDeliveryMaxSec: 300,
        billPaymentMaxSec: 600,
      };

      const nowMs = Date.now();
      const alerts: OperationalAlert[] = [];

      // 1. Order acceptance delays
      for (const table of tables) {
        const session = table.sessions[0];
        if (!session) continue;
        for (const ord of session.orders) {
          if (ord.status === 'PENDING_ACCEPTANCE') {
            const elapsedSec = Math.floor(
              (nowMs - ord.submittedAt.getTime()) / 1000,
            );
            if (elapsedSec >= cfg.orderAcceptMaxSec) {
              alerts.push({
                id: `order-accept-${ord.id}`,
                type: 'ORDER_ACCEPT_DELAY',
                tableNumber: table.number,
                title: `Mesa ${table.number} · Pedido sin aceptar`,
                detail: `Pedido #${ord.orderNumber} espera aprobación hace ${Math.floor(elapsedSec / 60)} minutos.`,
                elapsedSec,
                thresholdSec: cfg.orderAcceptMaxSec,
              });
            }
          }
        }
      }

      // 2. Kitchen/Bar prep & pickup delays
      for (const c of activeComandas) {
        const tableNum = c.order.tableSession.diningTable.number;
        if (c.status === 'NEW' || c.status === 'IN_PREPARATION') {
          const elapsedSec = Math.floor(
            (nowMs - c.receivedAt.getTime()) / 1000,
          );
          const threshold =
            c.prepStation.type === 'BAR'
              ? cfg.barPrepMaxSec
              : cfg.kitchenPrepMaxSec;
          if (elapsedSec >= threshold) {
            alerts.push({
              id: `prep-${c.id}`,
              type: 'PREP_DELAY',
              tableNumber: tableNum,
              title: `Mesa ${tableNum} · Demora en ${c.prepStation.name.toLowerCase()}`,
              detail: `Comanda #${c.comandaNumber} en preparación hace ${Math.floor(elapsedSec / 60)} minutos.`,
              elapsedSec,
              thresholdSec: threshold,
            });
          }
        } else if (c.status === 'READY' && c.readyAt) {
          const elapsedSec = Math.floor((nowMs - c.readyAt.getTime()) / 1000);
          if (elapsedSec >= cfg.pickupMaxSec) {
            alerts.push({
              id: `pickup-${c.id}`,
              type: 'PICKUP_DELAY',
              tableNumber: tableNum,
              title: `Mesa ${tableNum} · Demora de retiro`,
              detail: `Comanda lista en ${c.prepStation.name} hace ${Math.floor(elapsedSec / 60)} minutos.`,
              elapsedSec,
              thresholdSec: cfg.pickupMaxSec,
            });
          }
        }
      }

      // 3. Attention request delays
      for (const att of activeAttentions) {
        const elapsedSec = Math.floor(
          (nowMs - att.requestedAt.getTime()) / 1000,
        );
        if (elapsedSec >= cfg.attentionCallMaxSec) {
          const tableNum = att.tableSession.diningTable.number;
          alerts.push({
            id: `att-${att.id}`,
            type: 'ATTENTION_DELAY',
            tableNumber: tableNum,
            title: `Mesa ${tableNum} · Cliente esperando atención`,
            detail: `Solicitó al mozo hace ${Math.floor(elapsedSec / 60)} minutos.`,
            elapsedSec,
            thresholdSec: cfg.attentionCallMaxSec,
          });
        }
      }

      // 4. Bill delivery & payment delays
      for (const b of activeBills) {
        const tableNum = b.tableSession.diningTable.number;
        if (b.status === 'BILL_REQUESTED' && b.requestedAt) {
          const elapsedSec = Math.floor(
            (nowMs - b.requestedAt.getTime()) / 1000,
          );
          if (elapsedSec >= cfg.billDeliveryMaxSec) {
            alerts.push({
              id: `bill-req-${b.id}`,
              type: 'BILL_DELIVERY_DELAY',
              tableNumber: tableNum,
              title: `Mesa ${tableNum} · Demora en entrega de cuenta`,
              detail: `Cuenta solicitada hace ${Math.floor(elapsedSec / 60)} minutos.`,
              elapsedSec,
              thresholdSec: cfg.billDeliveryMaxSec,
            });
          }
        } else if (
          (b.status === 'BILL_PRESENTED' || b.status === 'PARTIAL_PAYMENT') &&
          b.presentedAt
        ) {
          const elapsedSec = Math.floor(
            (nowMs - b.presentedAt.getTime()) / 1000,
          );
          if (elapsedSec >= cfg.billPaymentMaxSec) {
            alerts.push({
              id: `bill-pay-${b.id}`,
              type: 'BILL_PAYMENT_DELAY',
              tableNumber: tableNum,
              title: `Mesa ${tableNum} · Cobro pendiente`,
              detail: `Cuenta entregada hace ${Math.floor(elapsedSec / 60)} minutos.`,
              elapsedSec,
              thresholdSec: cfg.billPaymentMaxSec,
            });
          }
        }
      }

      alerts.sort((a, b) => b.elapsedSec - a.elapsedSec);

      const waiterWorkloads = waiters.map((w) => {
        const assignedTables = tables.filter((t) => t.assignedWaiterId === w.id);
        const occupiedTables = assignedTables.filter(
          (t) => t.sessions.length > 0,
        );
        const pendingOrders = occupiedTables.reduce(
          (sum, t) =>
            sum +
            t.sessions[0].orders.filter((o) => o.status === 'PENDING_ACCEPTANCE')
              .length,
          0,
        );
        const activeCalls = occupiedTables.reduce(
          (sum, t) => sum + t.sessions[0].attentionRequests.length,
          0,
        );
        return {
          ...w,
          assignedTableCount: assignedTables.length,
          occupiedTableCount: occupiedTables.length,
          pendingOrders,
          activeCalls,
        };
      });

      return {
        tables,
        alerts,
        waiters: waiterWorkloads,
        slaConfig: cfg,
      };
    });
  }

  /**
   * Reassigns a table and its active session, pending orders & attention calls to another waiter (RN-022).
   */
  async reassignTableWaiter(
    user: AuthUser,
    diningTableId: string,
    newWaiterId: string,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const result = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const [table, waiter] = await Promise.all([
          tx.diningTable.findFirst({
            where: { id: diningTableId, branchId: user.branchId! },
            include: {
              sessions: { where: { status: 'OPEN' }, take: 1 },
            },
          }),
          tx.staffUser.findFirst({
            where: {
              id: newWaiterId,
              branchId: user.branchId!,
              isActive: true,
            },
          }),
        ]);

        if (!table) throw new NotFoundException('Table not found');
        if (!waiter) throw new NotFoundException('Target waiter not found');

        const previousWaiterId = table.assignedWaiterId;

        await tx.diningTable.update({
          where: { id: table.id },
          data: { assignedWaiterId: waiter.id },
        });

        const activeSession = table.sessions[0];
        if (activeSession) {
          await tx.tableSession.update({
            where: { id: activeSession.id },
            data: { assignedWaiterId: waiter.id },
          });
          await tx.order.updateMany({
            where: {
              tableSessionId: activeSession.id,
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
            data: { assignedWaiterId: waiter.id },
          });
          await tx.attentionRequest.updateMany({
            where: {
              tableSessionId: activeSession.id,
              status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] },
            },
            data: { assignedWaiterId: waiter.id },
          });
        }

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'DiningTable',
            entityId: table.id,
            action: 'WAITER_REASSIGNED',
            fromState: previousWaiterId ?? 'UNASSIGNED',
            toState: waiter.id,
            metadata: {
              tableNumber: table.number,
              newWaiterName: waiter.fullName,
            },
          },
        });

        return {
          tableId: table.id,
          tableNumber: table.number,
          previousWaiterId,
          newWaiterId: waiter.id,
          newWaiterName: waiter.fullName,
          activeSessionId: activeSession?.id ?? null,
        };
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.TABLE_REASSIGNED,
      result,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchWaiter(user.branchId, result.newWaiterId),
      SocketEvents.TABLE_REASSIGNED,
      result,
    );
    if (result.previousWaiterId && result.previousWaiterId !== result.newWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, result.previousWaiterId),
        SocketEvents.TABLE_REASSIGNED,
        result,
      );
    }
    if (result.activeSessionId) {
      this.realtime.emitToRoom(
        SocketRooms.tableSession(result.activeSessionId),
        SocketEvents.TABLE_REASSIGNED,
        result,
      );
    }

    return result;
  }
}
