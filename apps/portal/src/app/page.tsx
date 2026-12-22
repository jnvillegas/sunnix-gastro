import Link from 'next/link';
import { MENU_BASE } from '@/lib/api';

const STAFF_MODULES = [
  {
    code: '02',
    title: 'Gestión de mozos',
    description: 'Mesas asignadas, aceptación de pedidos, llamados y entregas.',
    href: '/waiter',
  },
  {
    code: '03',
    title: 'Gestión de cocina',
    description: 'Comandas en vivo, preparación, estados y productos agotados.',
    href: '/kds/cocina',
  },
  {
    code: '04',
    title: 'Gestión de barra',
    description: 'Preparación de bebidas y disponibilidad en tiempo real.',
    href: '/kds/barra',
  },
  {
    code: '05',
    title: 'Caja y cobros',
    description: 'Cuentas, medios de pago combinados, división y cierres.',
    href: '/cashier',
  },
  {
    code: '06',
    title: 'Supervisor',
    description: 'Mapa de salón, alertas SLA y reasignación dinámica de mozos.',
    href: '/supervisor',
  },
  {
    code: '07',
    title: 'Administración',
    description: 'Dashboard comercial, carta, mesas/QR, usuarios y alertas.',
    href: '/admin',
  },
] as const;

export default function PortalHomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-[#C89B54] uppercase">
            ARGENTO Parrilla &amp; Restaurante · Portal Operativo
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#F5F2EB]">
            Sunnix Gastro
          </h1>
          <p className="mt-1 text-sm text-[#A69F95]">
            Plataforma interna del restaurante (módulos 02 a 07).
          </p>
        </div>
        <Link
          href="/login"
          className="rounded-xl bg-[#C89B54] px-4 py-2.5 text-xs font-bold text-[#0B0B0B] transition-colors hover:bg-[#E0B975]"
        >
          Ingreso único por rol
        </Link>
      </header>

      <section className="divide-y divide-[#2C2824] rounded-2xl border border-[#2C2824] bg-[#141210]">
        {STAFF_MODULES.map((mod) => (
          <Link
            key={mod.code}
            href={mod.href}
            className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-[#1C1916]"
          >
            <div>
              <h2 className="text-sm font-semibold text-[#F5F2EB]">
                <span className="text-[#C89B54]">{mod.code}</span> · {mod.title}
              </h2>
              <p className="mt-0.5 text-xs text-[#A69F95]">{mod.description}</p>
            </div>
            <span className="rounded-full border border-[#2C2824] px-2.5 py-1 text-xs font-medium text-[#A69F95]">
              {mod.href}
            </span>
          </Link>
        ))}
      </section>

      <footer className="mt-6 flex items-center justify-between rounded-2xl border border-[#C89B54]/30 bg-[#141210] px-5 py-4">
        <div>
          <p className="text-xs font-semibold text-[#C89B54]">
            01 · Portal Público del Cliente (apps/menu)
          </p>
          <p className="mt-0.5 text-xs text-[#A69F95]">
            Corre de forma independiente para los comensales sin login.
          </p>
        </div>
        <a
          href={`${MENU_BASE}/m/argento-central-mesa-05`}
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-[#C89B54]/50 px-3.5 py-2 text-xs font-semibold text-[#C89B54] hover:bg-[#C89B54] hover:text-[#0B0B0B]"
        >
          Abrir Carta QR →
        </a>
      </footer>
    </main>
  );
}
