# Sunnix Gastro

Real-time gastronomic operations platform connecting diners (public QR web menu without login), waiters, kitchen/bar KDS, cashier, supervisor, and administration in a multi-tenant SaaS architecture.

## Architecture (Monorepo)

- **Backend (`apps/api`, `:4000`):** NestJS (Fastify adapter) + Socket.IO + Prisma ORM + PostgreSQL 16 with **Row-Level Security (RLS)** (`RN-020`)
- **Public Client QR Menu (`apps/menu`, `:3001`):** Lightweight Next.js 15 app dedicated to diners (`/m/[qrCode]`), zero login, ARGENTO Parrilla visual identity
- **Restaurant Staff Portal (`apps/portal`, `:3000`):** Next.js 15 PWA with unified role-based `/login` for Waiters, Kitchen/Bar KDS, Cashier, Supervisor, and Admin
- **Shared (`packages/shared`):** Domain enums, Socket.IO room/event contracts, and Zod validation schemas

## MVP Modules

| Code | Module | App & Route |
| :--- | :--- | :--- |
| `01` | Client Portal (QR menu, cart, live status, call waiter, bill) | `apps/menu` → `/m/[qrCode]` |
| `02` | Waiter Management | `apps/portal` → `/waiter` |
| `03` | Kitchen Display System (KDS) | `apps/portal` → `/kds/cocina` |
| `04` | Bar Display System (KDS) | `apps/portal` → `/kds/barra` |
| `05` | Cashier & Payments | `apps/portal` → `/cashier` |
| `06` | Supervisor (Floor map, SLA alerts, waiter reassignment) | `apps/portal` → `/supervisor` |
| `07` | Administration (Commercial dashboard, catalog, tables/QR, SLA) | `apps/portal` → `/admin` |

## Local Setup

```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm --filter @sunnix/api prisma:push
pnpm db:seed
pnpm dev
```

## Pilot Seed Accounts (`ARGENTO Parrilla & Restaurante`)

All development seed accounts use password `Password123!`:
- Admin: `admin@argento.com`
- Supervisor: `supervisor@argento.com`
- Waiter: `martin@argento.com`
- Kitchen KDS: `cocina@argento.com`
- Bar KDS: `barra@argento.com`
- Cashier: `caja@argento.com`
