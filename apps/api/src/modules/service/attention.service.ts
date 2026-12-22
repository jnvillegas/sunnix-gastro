import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AttentionRequestStatus as PrismaAttentionStatus } from '@prisma/client';
import {
  CreateAttentionRequestInput,
  SocketEvents,
  SocketRooms,
  UpdateAttentionRequestInput,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const VALID_TRANSITIONS: Record<PrismaAttentionStatus, PrismaAttentionStatus[]> = {
  PENDING: ['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CANCELED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'RESOLVED', 'CANCELED'],
  IN_PROGRESS: ['RESOLVED', 'CANCELED'],
  RESOLVED: [],
  CANCELED: [],
};

@Injectable()
export class AttentionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async createFromClient(
    qrCode: string,
    sessionToken: string,
    input: CreateAttentionRequestInput,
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

    const created = await this.prisma.withTenant(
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
          },
        });
        if (!session) {
          throw new ForbiddenException(
            'No active session found for this table (RN-025)',
          );
        }

        const req = await tx.attentionRequest.create({
          data: {
            organizationId: tableRef.organizationId,
            branchId: session.branchId,
            tableSessionId: session.id,
            assignedWaiterId: session.assignedWaiterId,
            reason: input.reason || 'Atención general',
            status: 'PENDING',
          },
          include: {
            tableSession: {
              include: { diningTable: { select: { number: true } } },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: tableRef.organizationId,
            branchId: session.branchId,
            entityType: 'AttentionRequest',
            entityId: req.id,
            action: 'ATTENTION_REQUESTED',
            toState: 'PENDING',
            reason: req.reason,
          },
        });

        return req;
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.tableSession(created.tableSessionId),
      SocketEvents.ATTENTION_REQUESTED,
      created,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(created.branchId),
      SocketEvents.ATTENTION_REQUESTED,
      created,
    );
    if (created.assignedWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(created.branchId, created.assignedWaiterId),
        SocketEvents.ATTENTION_REQUESTED,
        created,
      );
    }

    return created;
  }

  async listActive(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, (tx) =>
      tx.attentionRequest.findMany({
        where: {
          branchId: user.branchId!,
          status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] },
        },
        orderBy: { requestedAt: 'asc' },
        include: {
          assignedWaiter: { select: { id: true, fullName: true } },
          tableSession: {
            include: { diningTable: { select: { id: true, number: true } } },
          },
        },
      }),
    );
  }

  async updateStatus(
    user: AuthUser,
    requestId: string,
    input: UpdateAttentionRequestInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const updated = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const existing = await tx.attentionRequest.findFirst({
          where: { id: requestId, branchId: user.branchId! },
        });
        if (!existing) {
          throw new NotFoundException('Attention request not found');
        }

        const nextStatus = input.status as PrismaAttentionStatus;
        if (!VALID_TRANSITIONS[existing.status].includes(nextStatus)) {
          throw new BadRequestException(
            `Invalid transition from ${existing.status} to ${nextStatus}`,
          );
        }

        const now = new Date();
        const saved = await tx.attentionRequest.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            assignedWaiterId: existing.assignedWaiterId ?? user.sub,
            ...(nextStatus === 'ACKNOWLEDGED' ? { acknowledgedAt: now } : {}),
            ...(nextStatus === 'RESOLVED' ? { resolvedAt: now } : {}),
          },
          include: {
            tableSession: {
              include: { diningTable: { select: { number: true } } },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'AttentionRequest',
            entityId: saved.id,
            action: 'ATTENTION_STATUS_CHANGED',
            fromState: existing.status,
            toState: nextStatus,
          },
        });

        return saved;
      },
    );

    this.realtime.emitToRoom(
      SocketRooms.tableSession(updated.tableSessionId),
      SocketEvents.ATTENTION_UPDATED,
      updated,
    );
    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.ATTENTION_UPDATED,
      updated,
    );
    if (updated.assignedWaiterId) {
      this.realtime.emitToRoom(
        SocketRooms.branchWaiter(user.branchId, updated.assignedWaiterId),
        SocketEvents.ATTENTION_UPDATED,
        updated,
      );
    }

    return updated;
  }
}
