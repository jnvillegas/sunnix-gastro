import Link from 'next/link';

const MODULES = [
  {
    code: '01',
    title: 'Portal del cliente',
    description: 'Carta QR, pedidos, consumos, llamado al mozo y solicitud de cuenta.',
    href: '/m/argento-central-mesa-05',
  },
  {
    code: '02',
    title: 'Gestión de mozos',
    description: 'Mesas asignadas, aceptación de pedidos, atención y entregas.',
    href: '/waiter',
  },
  {
    code: '03',
    title: 'Gestión de cocina',
    description: 'Comandas, preparación, estados y productos agotados.',
    href: '/kds/cocina',
  },
  {
    code: '04',
    title: 'Gestión de barra',
    description: 'Preparación de bebidas y disponibilidad.',
    href: '/kds/barra',
  },
  {
    code: '05',
    title: 'Caja y cobros',
    description: 'Cuentas, medios de pago, pagos parciales y cierres.',
    href: '/cashier',
  },
  {
    code: '06',
    title: 'Supervisor',
    description: 'Control de salón, alertas, demoras y gestión del personal.',
    href: '/supervisor',
  },
  {
    code: '07',
    title: 'Administración',
    description: 'Configuración, usuarios, carta, QR y reportes básicos.',
    href: '/admin',
  },
] as const;

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
          ARGENTO Parrilla &amp; Restaurante · Piloto
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
          Sunnix Gastro
        </h1>
        <p className="mt-1 text-sm text-neutral-400">
          Una nueva forma de pedir, atender y gestionar en tiempo real.
        </p>
      </header>

      <section className="divide-y divide-neutral-800 rounded-2xl border border-neutral-800 bg-[#141414]">
        {MODULES.map((mod) => (
          <Link
            key={mod.code}
            href={mod.href}
            className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-neutral-900/70"
          >
            <div>
              <h2 className="text-sm font-semibold text-white">
                <span className="text-[#D8B36A]">{mod.code}</span> · {mod.title}
              </h2>
              <p className="mt-0.5 text-xs text-neutral-400">{mod.description}</p>
            </div>
            <span className="rounded-full border border-neutral-700 px-2.5 py-1 text-[11px] font-medium text-neutral-300">
              {mod.href}
            </span>
          </Link>
        ))}
      </section>
    </main>
  );
}
