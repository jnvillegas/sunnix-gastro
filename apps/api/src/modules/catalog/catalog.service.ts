import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SocketEvents, SocketRooms } from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getBranchMenu(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const [categories, stations] = await Promise.all([
        tx.category.findMany({
          where: { branchId: user.branchId!, isActive: true },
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
        tx.prepStation.findMany({
          where: { branchId: user.branchId!, isActive: true },
          orderBy: { name: 'asc' },
        }),
      ]);

      return { categories, stations };
    });
  }

  async setProductAvailability(
    user: AuthUser,
    productId: string,
    isAvailable: boolean,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const { updated, openSessionIds } = await this.prisma.withTenant(
      user.organizationId,
      async (tx) => {
        const product = await tx.product.findFirst({
          where: { id: productId, branchId: user.branchId! },
        });
        if (!product) {
          throw new NotFoundException('Product not found');
        }

        const updatedProduct = await tx.product.update({
          where: { id: product.id },
          data: { isAvailable },
        });

        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            branchId: user.branchId!,
            actorUserId: user.sub,
            entityType: 'Product',
            entityId: product.id,
            action: isAvailable ? 'PRODUCT_ENABLED' : 'PRODUCT_MARKED_OUT_OF_STOCK',
            fromState: String(product.isAvailable),
            toState: String(isAvailable),
          },
        });

        const sessions = await tx.tableSession.findMany({
          where: { branchId: user.branchId!, status: 'OPEN' },
          select: { id: true },
        });

        return {
          updated: updatedProduct,
          openSessionIds: sessions.map((s) => s.id),
        };
      },
    );

    const payload = {
      productId: updated.id,
      name: updated.name,
      isAvailable: updated.isAvailable,
    };

    this.realtime.emitToRoom(
      SocketRooms.branchSupervisor(user.branchId),
      SocketEvents.PRODUCT_AVAILABILITY_CHANGED,
      payload,
    );
    for (const sessionId of openSessionIds) {
      this.realtime.emitToRoom(
        SocketRooms.tableSession(sessionId),
        SocketEvents.PRODUCT_AVAILABILITY_CHANGED,
        payload,
      );
    }

    return updated;
  }
}
