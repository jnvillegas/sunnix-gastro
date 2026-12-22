import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomInt } from 'crypto';
import {
  OpenTableSessionInput,
  SocketEvents,
  SocketRooms,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Public QR hydration endpoint for the Client Portal (zero login, RN-004).
   */
  async resolveByQrCode(qrCode: string) {
    const tableRef = await this.prisma.withQrLookup((tx) =>
      tx.diningTable.findUnique({
        where: { qrCode },
        select: {
          id: true,
          organizationId: true,
          branchId: true,
          isActive: true,
        },
      }),
    );

    if (!tableRef || !tableRef.isActive) {
      throw new NotFoundException('Table QR not found');
    }

    return this.prisma.withTenant(tableRef.organizationId, async (tx) => {
      const [organization, branch, table, activeSession, categories] =
        await Promise.all([
          tx.organization.findUniqueOrThrow({
            where: { id: tableRef.organizationId },
            select: { id: true, name: true, slug: true, logoUrl: true },
          }),
          tx.branch.findUniqueOrThrow({
            where: { id: tableRef.branchId },
            select: {
              id: true,
              name: true,
              currency: true,
              requireSessionPin: true,
            },
          }),
          tx.diningTable.findUniqueOrThrow({
            where: { id: tableRef.id },
            include: {
              sector: { select: { id: true, name: true } },
              assignedWaiter: { select: { id: true, fullName: true } },
            },
          }),
          tx.tableSession.findFirst({
            where: { diningTableId: tableRef.id, status: 'OPEN' },
            include: {
              assignedWaiter: { select: { id: true, fullName: true } },
              bill: {
                include: { payments: { orderBy: { paidAt: 'asc' } } },
              },
              attentionRequests: {
                where: { status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] } },
                orderBy: { requestedAt: 'desc' },
              },
              orders: {
                orderBy: { submittedAt: 'asc' },
                include: {
                  items: {
                    orderBy: { createdAt: 'asc' },
                  },
                },
              },
            },
          }),
          tx.category.findMany({
            where: { branchId: tableRef.branchId, isActive: true },
            orderBy: { displayOrder: 'asc' },
            include: {
              products: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
                include: {
                  prepStation: { select: { id: true, name: true, type: true } },
                },
              },
            },
          }),
        ]);

      return {
        organization,
        branch,
        table: {
          id: table.id,
          number: table.number,
          capacity: table.capacity,
          qrCode: table.qrCode,
          occupancyStatus: table.occupancyStatus,
          sector: table.sector,
          assignedWaiter: table.assignedWaiter,
        },
        session: activeSession
          ? {
              id: activeSession.id,
              sessionToken: activeSession.sessionToken,
              requiresPin: branch.requireSessionPin,
              guestCount: activeSession.guestCount,
              status: activeSession.status,
              openedAt: activeSession.openedAt,
              assignedWaiter: activeSession.assignedWaiter,
              bill: activeSession.bill,
              attentionRequests: activeSession.attentionRequests,
              orders: activeSession.orders,
            }
          : null,
        menu: categories,
      };
    });
  }

  /**
   * Lists tables and their live sessions for Waiters, Supervisors, Cashiers, and Admins.
   */
  async listBranchTables(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, (tx) =>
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
                orderBy: { submittedAt: 'desc' },
                include: { items: true },
              },
            },
          },
        },
      }),
    );
  }

  /**
   * Opens a table session (RN-002: at most one OPEN session per table).
   */
  async openSession(user: AuthUser, input: OpenTableSessionInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const result = await this.prisma.withTenant(user.organizationId, async (tx) => {
      const table = await tx.diningTable.findFirst({
        where: { id: input.diningTableId, branchId: user.branchId!, isActive: true },
        include: { branch: { select: { requireSessionPin: true } } },
      });

      if (!table) {
        throw new NotFoundException('Dining table not found');
      }

      const existingOpen = await tx.tableSession.findFirst({
        where: { diningTableId: table.id, status: 'OPEN' },
      });
      if (existingOpen) {
        throw new ConflictException('Table already has an active session (RN-002)');
      }

      const sessionToken = randomBytes(24).toString('hex');
      const sessionPin = table.branch.requireSessionPin
        ? String(randomInt(1000, 10000))
        : null;

      const waiterId =
        user.role === 'WAITER' ? user.sub : (table.assignedWaiterId ?? user.sub);

      const session = await tx.tableSession.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          diningTableId: table.id,
          assignedWaiterId: waiterId,
          sessionToken,
          sessionPin,
          guestCount: input.guestCount,
          status: 'OPEN',
        },
        include: {
          diningTable: { select: { id: true, number: true, qrCode: true } },
          assignedWaiter: { select: { id: true, fullName: true } },
        },
      });

      await tx.bill.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          tableSessionId: session.id,
          status: 'OPEN',
        },
      });

      await tx.diningTable.update({
        where: { id: table.id },
        data: { occupancyStatus: 'OCCUPIED', assignedWaiterId: waiterId },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'TableSession',
          entityId: session.id,
          action: 'TABLE_OPENED',
          fromState: table.occupancyStatus,
          toState: 'OCCUPIED',
          metadata: { guestCount: input.guestCount, tableNumber: table.number },
        },
      });

      return session;
    });

    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.TABLE_OPENED,
      result,
    );
    if (result.assignedWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, result.assignedWaiterId),
        SocketEvents.TABLE_OPENED,
        result,
      );
    }

    return result;
  }
}
