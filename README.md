# Sunnix Gastro

Real-time gastronomic operations platform connecting diners (QR web portal without login), waiters, kitchen/bar KDS, cashier, supervisor, and administration in a multi-tenant SaaS architecture.

## Architecture

- **Monorepo:** `pnpm` + Turborepo (`apps/api`, `apps/web`, `packages/shared`)
- **Backend (`apps/api`):** NestJS (Fastify adapter) + Socket.IO + Prisma ORM + PostgreSQL 16 with **Row-Level Security (RLS)** for tenant isolation (`RN-020`)
- **Frontend (`apps/web`):** Next.js 15 (App Router) + Tailwind CSS + PWA manifest
- **Shared (`packages/shared`):** Domain enums, Socket.IO room/event contracts, and Zod validation schemas

## MVP Modules Implemented

| Code | Module | Route |
| :--- | :--- | :--- |
| `01` | Client Portal (QR menu, cart, live status, call waiter, request bill) | `/m/[qrCode]` |
| `02` | Waiter Management (tables, order acceptance, calls, deliveries) | `/waiter` |
| `03` | Kitchen Display System (KDS) | `/kds/cocina` |
| `04` | Bar Display System (KDS) | `/kds/barra` |
| `05` | Cashier & Payments (partial/combined payments, equal split, table release) | `/cashier` |
| `06` | Supervisor (live floor map, SLA alerts, dynamic waiter reassignment) | `/supervisor` |
| `07` | Administration (commercial dashboard, catalog/prices, tables/QR, SLA config) | `/admin` |

## Local Setup

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies and start PostgreSQL:
   ```bash
   pnpm install
   pnpm db:up
   ```
3. Push schema, apply RLS policies, and seed pilot restaurant (**ARGENTO Parrilla & Restaurante**):
   ```bash
   pnpm --filter @sunnix/api prisma:push
   Get-Content apps/api/prisma/rls.sql | docker exec -i sunnix-gastro-postgres psql -U sunnix_admin -d sunnix_gastro -v ON_ERROR_STOP=1
   pnpm db:seed
   ```
4. Run API (`:4000`) and Web (`:3000`):
   ```bash
   pnpm dev
   ```

## Pilot Seed Accounts (`ARGENTO`)

All development seed accounts use password `Password123!`:
- Admin: `admin@argento.com`
- Supervisor: `supervisor@argento.com`
- Waiter: `martin@argento.com`
- Kitchen KDS: `cocina@argento.com`
- Bar KDS: `barra@argento.com`
- Cashier: `caja@argento.com`
