import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApplyDiscountInput,
  RecordPaymentsInput,
  ReleaseTableInput,
  RequestBillInput,
  SocketEvents,
  SocketRooms,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Client requests the bill (Section 5.16). Checks pending orders before proceeding.
   */
  async requestBillFromClient(
    qrCode: string,
    sessionToken: string,
    input: RequestBillInput,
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

    const result = await this.prisma.withTenant(
      tableRef.organizationId,
      async (tx) => {
        const session = await tx.tableSession.findFirst({
          where: {
            diningTableId: tableRef.id,
            sessionToken,
            status: 'OPEN',
          },
          include: {
            diningTable: { select: { number: true } },
            bill: true,
            orders: {
              where: {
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
              select: { id: true, orderNumber: true, status: true },
            },
          },
        });

        if (!session || !session.bill) {
          throw new ForbiddenException(
            'No active session found for this table (RN-025)',
          );
        }

        if (session.orders.length > 0 && !input.acknowledgePendingOrders) {
          return {
            requiresConfirmation: true,
            pendingOrders: session.orders,
            bill: session.bill,
            sessionId: session.id,
            branchId: session.branchId,
            waiterId: session.assignedWaiterId,
          };
        }

        const updatedBill = await tx.bill.update({
          where: { id: session.bill.id },
          data: {
            status:
              session.bill.status === 'OPEN'
                ? 'BILL_REQUESTED'
                : session.bill.status,
            requestedAt: session.bill.requestedAt ?? new Date(),
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: tableRef.organizationId,
            branchId: session.branchId,
            entityType: 'Bill',
            entityId: updatedBill.id,
            action: 'BILL_REQUESTED',
            fromState: session.bill.status,
            toState: updatedBill.status,
            metadata: { tableNumber: session.diningTable.number },
          },
        });

        return {
          requiresConfirmation: false,
          pendingOrders: session.orders,
          bill: updatedBill,
          sessionId: session.id,
          branchId: session.branchId,
          waiterId: session.assignedWaiterId,
        };
      },
    );

    if (!result.requiresConfirmation) {
      this.realtime.emitToRoom(
        SocketRooms.tableSession(result.sessionId),
        SocketEvents.BILL_REQUESTED,
        result.bill,
      );
      this.realtime.emitToRoom(
        SocketRooms.branchCashier(result.branchId),
        SocketEvents.BILL_REQUESTED,
        result.bill,
      );
      this.realtime.emitToRoom(
        SocketRooms.branchSupervisor(result.branchId),
        SocketEvents.BILL_REQUESTED,
        result.bill,
      );
      if (result.waiterId) {
        this.realtime.emitToRoom(
          SocketRooms.branchWaiter(result.branchId, result.waiterId),
          SocketEvents.BILL_REQUESTED,
          result.bill,
        );
      }
    }

    return {
      requiresConfirmation: result.requiresConfirmation,
      pendingOrders: result.pendingOrders,
      bill: result.bill,
    };
  }

  /**
   * Lists open/active bills for Cashier, Waiter, Supervisor, Admin.
   */
  async listActiveBills(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, (tx) =>
      tx.bill.findMany({
        where: {
          branchId: user.branchId!,
          status: { not: 'CLOSED' },
        },
        orderBy: [{ requestedAt: 'asc' }, { createdAt: 'desc' }],
        include: {
          payments: { orderBy: { paidAt: 'asc' } },
          tableSession: {
            include: {
              diningTable: { select: { id: true, number: true, occupancyStatus: true } },
              assignedWaiter: { select: { id: true, fullName: true } },
              orders: {
                where: { status: { notIn: ['REJECTED', 'CANCELED'] } },
                orderBy: { submittedAt: 'asc' },
                include: { items: true },
              },
            },
          },
        },
      }),
    );
  }

  /**
   * Confirms bill presentation to client (5.17: Esperando cuenta -> Pendiente de cobro).
   */
  async presentBill(user: AuthUser, billId: string) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const bill = await tx.bill.findFirst({
          where: { id: billId, branchId: user.branchId! },
          include: { tableSession: true },
        });
        if (!bill) throw new NotFoundException('Bill not found');
        if (bill.status === 'CLOSED' || bill.status === 'PAID') {
          throw new BadRequestException(`Bill is already ${bill.status}`);
        }

        const saved = await tx.bill.update({
          where: { id: bill.id },
          data: {
            status: 'BILL_PRESENTED',
            presentedAt: new Date(),
          },
          include: { tableSession: true, payments: true },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Bill',
            entityId: saved.id,
            action: 'BILL_PRESENTED',
            fromState: bill.status,
            toState: 'BILL_PRESENTED',
          },
        });

        return saved;
      },
    );

    this.broadcastBillUpdate(user.branchId, updated);
    return updated;
  }

  /**
   * Applies an authorized discount to an active bill.
   */
  async applyDiscount(
    user: AuthUser,
    billId: string,
    input: ApplyDiscountInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const bill = await tx.bill.findFirst({
          where: { id: billId, branchId: user.branchId! },
        });
        if (!bill) throw new NotFoundException('Bill not found');
        if (bill.status === 'CLOSED') {
          throw new BadRequestException('Cannot discount a closed bill');
        }
        if (input.discountCents > bill.subtotalCents) {
          throw new BadRequestException('Discount exceeds bill subtotal');
        }

        const totalCents = Math.max(0, bill.subtotalCents - input.discountCents);
        const saved = await tx.bill.update({
          where: { id: bill.id },
          data: {
            discountCents: input.discountCents,
            discountReason: input.reason,
            totalCents,
            status:
              bill.paidCents >= totalCents && totalCents > 0
                ? 'PAID'
                : bill.status,
          },
          include: { tableSession: true, payments: true },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Bill',
            entityId: saved.id,
            action: 'BILL_DISCOUNT_APPLIED',
            reason: input.reason,
            metadata: { discountCents: input.discountCents, totalCents },
          },
        });

        return saved;
      },
    );

    this.broadcastBillUpdate(user.branchId, updated);
    return updated;
  }

  /**
   * Records partial or combined payments (5.18, RN-024).
   */
  async recordPayments(
    user: AuthUser,
    billId: string,
    input: RecordPaymentsInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const bill = await tx.bill.findFirst({
          where: { id: billId, branchId: user.branchId! },
        });
        if (!bill) throw new NotFoundException('Bill not found');
        if (bill.status === 'CLOSED') {
          throw new BadRequestException('Bill is already closed');
        }

        const incomingTotal = input.payments.reduce(
          (sum, p) => sum + p.amountCents,
          0,
        );
        const remaining = bill.totalCents - bill.paidCents;
        if (incomingTotal > remaining) {
          throw new BadRequestException(
            `Payment total (${incomingTotal}) exceeds remaining balance (${remaining})`,
          );
        }

        for (const p of input.payments) {
          await tx.payment.create({
            data: {
              organizationId: user.organizationId,
              branchId: user.branchId!,
              billId: bill.id,
              recordedByUserId: user.sub,
              method: p.method,
              amountCents: p.amountCents,
              reference: p.reference,
            },
          });
        }

        const newPaidCents = bill.paidCents + incomingTotal;
        const isFullyPaid = newPaidCents >= bill.totalCents;
        const nextStatus = isFullyPaid ? 'PAID' : 'PARTIAL_PAYMENT';

        const saved = await tx.bill.update({
          where: { id: bill.id },
          data: {
            paidCents: newPaidCents,
            status: nextStatus,
            ...(isFullyPaid ? { paidAt: new Date() } : {}),
          },
          include: { tableSession: true, payments: true },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Bill',
            entityId: saved.id,
            action: isFullyPaid ? 'BILL_PAID' : 'BILL_PARTIAL_PAYMENT',
            fromState: bill.status,
            toState: nextStatus,
            metadata: { incomingTotal, newPaidCents, totalCents: bill.totalCents },
          },
        });

        return saved;
      },
    );

    this.broadcastBillUpdate(user.branchId, updated);
    return updated;
  }

  /**
   * Closes the paid bill, invalidates the table QR session (RN-018), and releases the table (RN-016, RN-017).
   */
  async closeAndReleaseTable(
    user: AuthUser,
    billId: string,
    input: ReleaseTableInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const closed = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const bill = await tx.bill.findFirst({
          where: { id: billId, branchId: user.branchId! },
          include: {
            tableSession: {
              include: { diningTable: true },
            },
          },
        });
        if (!bill) throw new NotFoundException('Bill not found');
        if (bill.status === 'CLOSED') {
          throw new BadRequestException('Bill is already closed');
        }

        // Enforce RN-016: cannot close with remaining balance
        if (bill.paidCents < bill.totalCents) {
          throw new BadRequestException(
            'Cannot close a bill with remaining unpaid balance (RN-016)',
          );
        }

        const now = new Date();
        const savedBill = await tx.bill.update({
          where: { id: bill.id },
          data: { status: 'CLOSED', closedAt: now },
        });

        // Invalidate table session (RN-018)
        await tx.tableSession.update({
          where: { id: bill.tableSessionId },
          data: { status: 'CLOSED', closedAt: now },
        });

        // Resolve/cancel any lingering open attention requests
        await tx.attentionRequest.updateMany({
          where: {
            tableSessionId: bill.tableSessionId,
            status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] },
          },
          data: { status: 'CANCELED', resolvedAt: now },
        });

        const nextOccupancy = input.markNeedsCleaning ? 'NEEDS_CLEANING' : 'FREE';
        await tx.diningTable.update({
          where: { id: bill.tableSession.diningTableId },
          data: { occupancyStatus: nextOccupancy },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'TableSession',
            entityId: bill.tableSessionId,
            action: 'TABLE_CLOSED_AND_RELEASED',
            fromState: 'OCCUPIED',
            toState: nextOccupancy,
            metadata: {
              tableNumber: bill.tableSession.diningTable.number,
              totalCents: bill.totalCents,
            },
          },
        });

        return {
          bill: savedBill,
          tableSessionId: bill.tableSessionId,
          diningTableId: bill.tableSession.diningTableId,
          tableNumber: bill.tableSession.diningTable.number,
          waiterId: bill.tableSession.assignedWaiterId,
          occupancyStatus: nextOccupancy,
        };
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.tableSession(closed.tableSessionId),
      SocketEvents.TABLE_CLOSED,
      closed,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchCashier(user.branchId),
      SocketEvents.TABLE_CLOSED,
      closed,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.TABLE_CLOSED,
      closed,
    );
    if (closed.waiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, closed.waiterId),
        SocketEvents.TABLE_CLOSED,
        closed,
      );
    }

    return closed;
  }

  /**
   * Marks a NEEDS_CLEANING table as FREE (Section 8.1).
   */
  async markTableFree(user: AuthUser, diningTableId: string) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const table = await tx.diningTable.findFirst({
        where: { id: diningTableId, branchId: user.branchId! },
      });
      if (!table) throw new NotFoundException('Table not found');
      if (table.occupancyStatus !== 'NEEDS_CLEANING') {
        throw new BadRequestException(
          `Table is in status ${table.occupancyStatus}, expected NEEDS_CLEANING`,
        );
      }

      const updated = await tx.diningTable.update({
        where: { id: table.id },
        data: { occupancyStatus: 'FREE' },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'DiningTable',
          entityId: table.id,
          action: 'TABLE_MARKED_FREE',
          fromState: 'NEEDS_CLEANING',
          toState: 'FREE',
        },
      });

      return updated;
    });
  }

  private broadcastBillUpdate(
    branchId: string,
    bill: { tableSessionId: string; tableSession?: { assignedWaiterId: string | null } },
  ) {
    this.realtime.emitToRoom(
      SocketRooms.tableSession(bill.tableSessionId),
      SocketEvents.BILL_UPDATED,
      bill,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchCashier(branchId),
      SocketEvents.BILL_UPDATED,
      bill,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(branchId),
      SocketEvents.BILL_UPDATED,
      bill,
    );
    if (bill.tableSession?.assignedWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(branchId, bill.tableSession.assignedWaiterId),
        SocketEvents.BILL_UPDATED,
        bill,
      );
    }
  }
}
