import { PrismaClient, StaffRole, StationType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
    },
  },
});

async function main() {
  console.log('Seeding pilot restaurant: ARGENTO Parrilla & Restaurante...');

  const org = await prisma.organization.upsert({
    where: { slug: 'argento' },
    update: {},
    create: {
      name: 'ARGENTO Parrilla & Restaurante',
      slug: 'argento',
    },
  });

  const branch = await prisma.branch.upsert({
    where: {
      organizationId_slug: {
        organizationId: org.id,
        slug: 'casa-central',
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      name: 'ARGENTO - Casa Central',
      slug: 'casa-central',
      address: 'Av. El Éxodo esq. 23 de Agosto - Perico, Jujuy',
      currency: 'ARS',
      requireSessionPin: false,
    },
  });

  // SLA Alert defaults
  await prisma.slaAlertConfig.upsert({
    where: { branchId: branch.id },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      orderAcceptMaxSec: 180,
      kitchenPrepMaxSec: 1500,
      barPrepMaxSec: 420,
      pickupMaxSec: 180,
      attentionCallMaxSec: 300,
      billDeliveryMaxSec: 300,
      billPaymentMaxSec: 600,
    },
  });

  // Staff users (dev password: Password123!)
  const passwordHash = await bcrypt.hash('Password123!', 10);
  const kdsPinHash = await bcrypt.hash('1234', 10);

  const staffSeed: Array<{
    email: string;
    fullName: string;
    role: StaffRole;
    pin?: boolean;
  }> = [
    { email: 'admin@argento.com', fullName: 'Nicolás Admin', role: StaffRole.ADMIN },
    { email: 'supervisor@argento.com', fullName: 'Laura Supervisora', role: StaffRole.SUPERVISOR },
    { email: 'martin@argento.com', fullName: 'Martín', role: StaffRole.WAITER },
    { email: 'cocina@argento.com', fullName: 'Estación Cocina', role: StaffRole.KITCHEN, pin: true },
    { email: 'barra@argento.com', fullName: 'Estación Barra', role: StaffRole.BAR, pin: true },
    { email: 'caja@argento.com', fullName: 'Caja Principal', role: StaffRole.CASHIER },
  ];

  let waiterId: string | null = null;
  for (const s of staffSeed) {
    const user = await prisma.staffUser.upsert({
      where: { email: s.email },
      update: {},
      create: {
        organizationId: org.id,
        branchId: branch.id,
        email: s.email,
        passwordHash,
        fullName: s.fullName,
        role: s.role,
        kdsPinHash: s.pin ? kdsPinHash : null,
      },
    });
    if (s.role === StaffRole.WAITER) {
      waiterId = user.id;
    }
  }

  // Sectors
  const mainHall = await prisma.sector.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Salón principal' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Salón principal',
      displayOrder: 1,
    },
  });

  await prisma.sector.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Terraza' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Terraza',
      displayOrder: 2,
    },
  });

  // Preparation Stations
  const kitchen = await prisma.prepStation.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Cocina' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Cocina',
      type: StationType.KITCHEN,
    },
  });

  const bar = await prisma.prepStation.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Barra' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Barra',
      type: StationType.BAR,
    },
  });

  // Dining Tables (Mesa 01..12)
  for (let i = 1; i <= 12; i++) {
    const num = String(i).padStart(2, '0');
    await prisma.diningTable.upsert({
      where: { branchId_number: { branchId: branch.id, number: num } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: branch.id,
        sectorId: mainHall.id,
        assignedWaiterId: waiterId,
        number: num,
        capacity: i % 3 === 0 ? 6 : 4,
        qrCode: `argento-central-mesa-${num}`,
      },
    });
  }

  // Categories
  const drinksCat = await prisma.category.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Bebidas' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Bebidas',
      displayOrder: 1,
    },
  });

  const startersCat = await prisma.category.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Entradas y Guarniciones' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Entradas y Guarniciones',
      displayOrder: 2,
    },
  });

  const mainsCat = await prisma.category.upsert({
    where: { branchId_name: { branchId: branch.id, name: 'Platos Principales y Parrilla' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: branch.id,
      name: 'Platos Principales y Parrilla',
      displayOrder: 3,
    },
  });

  // Products (prices in cents, matching mockups: $3.000, $6.500, $14.500, $22.000)
  const products = [
    {
      name: 'Coca-Cola',
      description: 'Línea Coca-Cola 500ml bien fría.',
      priceCents: 300000,
      categoryId: drinksCat.id,
      prepStationId: bar.id,
      displayOrder: 1,
    },
    {
      name: 'Papas fritas',
      description: 'Porción abundante de papas fritas crocantes.',
      priceCents: 650000,
      categoryId: startersCat.id,
      prepStationId: kitchen.id,
      displayOrder: 1,
    },
    {
      name: 'Milanesa al plato con papas',
      description: 'Milanesa de ternera casera acompañada con papas fritas.',
      priceCents: 1450000,
      categoryId: mainsCat.id,
      prepStationId: kitchen.id,
      displayOrder: 1,
    },
    {
      name: 'Bife de chorizo con papas',
      description: 'Corte clásico a la parrilla de 400g con papas fritas.',
      priceCents: 2200000,
      categoryId: mainsCat.id,
      prepStationId: kitchen.id,
      displayOrder: 2,
    },
  ];

  for (const p of products) {
    const existing = await prisma.product.findFirst({
      where: { branchId: branch.id, name: p.name },
    });
    if (!existing) {
      await prisma.product.create({
        data: {
          organizationId: org.id,
          branchId: branch.id,
          ...p,
        },
      });
    }
  }

  console.log('Seed completed for ARGENTO Parrilla & Restaurante.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
