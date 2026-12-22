import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import {
  CreateProductInput,
  CreateStaffUserInput,
  CreateTableInput,
  UpdateProductPriceInput,
  UpdateSlaConfigInput,
} from '@sunnix/shared';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getBootstrap(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const [branch, sectors, stations, tables, categories, staff, slaConfig] =
        await Promise.all([
          tx.branch.findUniqueOrThrow({ where: { id: user.branchId! } }),
          tx.sector.findMany({
            where: { branchId: user.branchId!, isActive: true },
            orderBy: { displayOrder: 'asc' },
          }),
          tx.prepStation.findMany({
            where: { branchId: user.branchId!, isActive: true },
            orderBy: { name: 'asc' },
          }),
          tx.diningTable.findMany({
            where: { branchId: user.branchId!, isActive: true },
            orderBy: { number: 'asc' },
            include: {
              sector: { select: { name: true } },
              assignedWaiter: { select: { id: true, fullName: true } },
            },
          }),
          tx.category.findMany({
            where: { branchId: user.branchId!, isActive: true },
            orderBy: { displayOrder: 'asc' },
            include: {
              products: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
                include: { prepStation: { select: { id: true, name: true } } },
              },
            },
          }),
          tx.staffUser.findMany({
            where: { branchId: user.branchId! },
            orderBy: { fullName: 'asc' },
            select: {
              id: true,
              email: true,
              fullName: true,
              role: true,
              isActive: true,
            },
          }),
          tx.slaAlertConfig.findUnique({
            where: { branchId: user.branchId! },
          }),
        ]);

      return { branch, sectors, stations, tables, categories, staff, slaConfig };
    });
  }

  async createProduct(user: AuthUser, input: CreateProductInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const product = await tx.product.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          categoryId: input.categoryId,
          prepStationId: input.prepStationId,
          name: input.name,
          description: input.description,
          priceCents: input.priceCents,
          isAvailable: input.isAvailable,
        },
        include: { prepStation: { select: { id: true, name: true } } },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'Product',
          entityId: product.id,
          action: 'PRODUCT_CREATED',
          metadata: { name: product.name, priceCents: product.priceCents },
        },
      });

      return product;
    });
  }

  async updateProduct(
    user: AuthUser,
    productId: string,
    input: UpdateProductPriceInput,
  ) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, branchId: user.branchId! },
      });
      if (!existing) throw new NotFoundException('Product not found');

      const updated = await tx.product.update({
        where: { id: existing.id },
        data: {
          priceCents: input.priceCents,
          ...(input.name ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.isAvailable !== undefined
            ? { isAvailable: input.isAvailable }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'Product',
          entityId: updated.id,
          action: 'PRODUCT_UPDATED',
          fromState: String(existing.priceCents),
          toState: String(updated.priceCents),
          metadata: { name: updated.name },
        },
      });

      return updated;
    });
  }

  async createTable(user: AuthUser, input: CreateTableInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const [org, branch] = await Promise.all([
        tx.organization.findUniqueOrThrow({ where: { id: user.organizationId } }),
        tx.branch.findUniqueOrThrow({ where: { id: user.branchId! } }),
      ]);

      const normalizedNum = input.number.padStart(2, '0');
      const existing = await tx.diningTable.findUnique({
        where: {
          branchId_number: { branchId: branch.id, number: normalizedNum },
        },
      });
      if (existing) {
        throw new ConflictException(`Table ${normalizedNum} already exists`);
      }

      const qrCode = `${org.slug}-${branch.slug}-mesa-${normalizedNum}`;
      const table = await tx.diningTable.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          sectorId: input.sectorId,
          number: normalizedNum,
          capacity: input.capacity,
          qrCode,
        },
        include: { sector: { select: { name: true } } },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          actorUserId: user.sub,
          entityType: 'DiningTable',
          entityId: table.id,
          action: 'TABLE_CREATED',
          metadata: { number: normalizedNum, qrCode },
        },
      });

      return table;
    });
  }

  async createStaffUser(user: AuthUser, input: CreateStaffUserInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const email = input.email.toLowerCase();
    const existing = await this.prisma.withAuthLookup((tx) =>
      tx.staffUser.findUnique({ where: { email } }),
    );
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const kdsPinHash = input.kdsPin ? await bcrypt.hash(input.kdsPin, 10) : null;

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const created = await tx.staffUser.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          email,
          passwordHash,
          fullName: input.fullName,
          role: input.role,
          kdsPinHash,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          isActive: true,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'StaffUser',
          entityId: created.id,
          action: 'STAFF_CREATED',
          metadata: { role: created.role, email: created.email },
        },
      });

      return created;
    });
  }

  async updateSlaConfig(user: AuthUser, input: UpdateSlaConfigInput) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const saved = await tx.slaAlertConfig.upsert({
        where: { branchId: user.branchId! },
        update: input,
        create: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          ...input,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          branchId: user.branchId!,
          actorUserId: user.sub,
          entityType: 'SlaAlertConfig',
          entityId: saved.id,
          action: 'SLA_CONFIG_UPDATED',
          metadata: input,
        },
      });

      return saved;
    });
  }
}
