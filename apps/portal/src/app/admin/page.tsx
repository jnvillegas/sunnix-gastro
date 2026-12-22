'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';
import { apiFetch, formatArs, MENU_BASE, PAYMENT_METHOD_LABEL } from '@/lib/api';

interface AdminBootstrap {
  branch: { id: string; name: string };
  sectors: Array<{ id: string; name: string }>;
  stations: Array<{ id: string; name: string; type: string }>;
  tables: Array<{
    id: string;
    number: string;
    capacity: number;
    qrCode: string;
    sector: { name: string };
  }>;
  categories: Array<{
    id: string;
    name: string;
    products: Array<{
      id: string;
      name: string;
      priceCents: number;
      isAvailable: boolean;
      prepStation: { id: string; name: string };
    }>;
  }>;
  staff: Array<{
    id: string;
    email: string;
    fullName: string;
    role: string;
  }>;
  slaConfig: {
    orderAcceptMaxSec: number;
    kitchenPrepMaxSec: number;
    barPrepMaxSec: number;
    pickupMaxSec: number;
    attentionCallMaxSec: number;
    billDeliveryMaxSec: number;
    billPaymentMaxSec: number;
  } | null;
}

interface ReportsDashboard {
  salesTodayCents: number;
  collectedTodayCents: number;
  pendingCollectionCents: number;
  guestsServedToday: number;
  averageTicketCents: number;
  averagePrepMinutes: number;
  qrOrderPercentage: number;
  occupancyPercentage: number;
  paymentBreakdown: Array<{ method: string; amountCents: number }>;
  topProducts: Array<{ name: string; quantity: number; revenueCents: number }>;
}

const STORAGE_KEY = 'sunnix_admin_session';

export default function AdminPortalPage() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [tab, setTab] = useState<'dashboard' | 'menu' | 'tables' | 'sla'>(
    'dashboard',
  );
  const [bootstrap, setBootstrap] = useState<AdminBootstrap | null>(null);
  const [dashboard, setDashboard] = useState<ReportsDashboard | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New Product form
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodStationId, setProdStationId] = useState('');

  // New Table form
  const [tableNumber, setTableNumber] = useState('');
  const [tableCapacity, setTableCapacity] = useState('4');
  const [tableSectorId, setTableSectorId] = useState('');

  // SLA form
  const [slaForm, setSlaForm] = useState({
    orderAcceptMaxSec: 180,
    kitchenPrepMaxSec: 1500,
    barPrepMaxSec: 420,
    pickupMaxSec: 180,
    attentionCallMaxSec: 300,
    billDeliveryMaxSec: 300,
    billPaymentMaxSec: 600,
  });

  useEffect(() => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        setSession(JSON.parse(raw) as StaffSession);
      } catch {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    }
  }, []);

  const handleAuth = (s: StaffSession) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    setSession(s);
  };

  const loadAll = useCallback(async () => {
    if (!session) return;
    try {
      const [b, d] = await Promise.all([
        apiFetch<AdminBootstrap>('/admin/bootstrap', {
          token: session.accessToken,
        }),
        apiFetch<ReportsDashboard>('/reports/dashboard', {
          token: session.accessToken,
        }),
      ]);
      setBootstrap(b);
      setDashboard(d);
      if (b.categories[0] && !prodCategoryId) {
        setProdCategoryId(b.categories[0].id);
      }
      if (b.stations[0] && !prodStationId) {
        setProdStationId(b.stations[0].id);
      }
      if (b.sectors[0] && !tableSectorId) {
        setTableSectorId(b.sectors[0].id);
      }
      if (b.slaConfig) {
        setSlaForm(b.slaConfig);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar panel');
    }
  }, [session, prodCategoryId, prodStationId, tableSectorId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setFeedback(null);
    setError(null);
    try {
      await apiFetch('/admin/products', {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({
          categoryId: prodCategoryId,
          prepStationId: prodStationId,
          name: prodName,
          priceCents: Math.round(Number(prodPrice) * 100),
          isAvailable: true,
        }),
      });
      setProdName('');
      setProdPrice('');
      setFeedback('Producto agregado a la carta.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear producto');
    }
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setFeedback(null);
    setError(null);
    try {
      await apiFetch('/admin/tables', {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({
          sectorId: tableSectorId,
          number: tableNumber,
          capacity: Number(tableCapacity) || 4,
        }),
      });
      setTableNumber('');
      setFeedback('Mesa creada con código QR único.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear mesa');
    }
  };

  const handleSaveSla = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setFeedback(null);
    setError(null);
    try {
      await apiFetch('/admin/sla-config', {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify(slaForm),
      });
      setFeedback('Umbrales de alertas SLA actualizados.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar alertas');
    }
  };

  if (!session) {
    return (
      <StaffLoginCard
        title="07 · Administración"
        defaultEmail="admin@argento.com"
        onAuthenticated={handleAuth}
      />
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
            07 · Administración · {bootstrap?.branch.name ?? 'ARGENTO'}
          </p>
          <h1 className="text-2xl font-bold text-white">
            Panel Gerencial y Configuración
          </h1>
        </div>
        <button
          onClick={() => {
            sessionStorage.removeItem(STORAGE_KEY);
            setSession(null);
          }}
          className="rounded-xl border border-neutral-800 px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
        >
          Salir
        </button>
      </header>

      <nav className="mb-6 flex flex-wrap gap-2">
        {[
          { key: 'dashboard', label: 'Resumen comercial' },
          { key: 'menu', label: 'Carta y precios' },
          { key: 'tables', label: 'Mesas y QR' },
          { key: 'sla', label: 'Alertas SLA' },
        ].map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              tab === item.key
                ? 'bg-[#D8B36A] text-black'
                : 'border border-neutral-800 bg-[#141414] text-neutral-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {feedback && (
        <div className="mb-4 rounded-xl border border-emerald-800/60 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-xl border border-red-800/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {tab === 'dashboard' && dashboard && (
        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Ventas del día', value: formatArs(dashboard.salesTodayCents) },
              { label: 'Total cobrado', value: formatArs(dashboard.collectedTodayCents) },
              {
                label: 'Pendiente de cobro',
                value: formatArs(dashboard.pendingCollectionCents),
              },
              { label: 'Comensales atendidos', value: String(dashboard.guestsServedToday) },
              {
                label: 'Ticket promedio por mesa',
                value: formatArs(dashboard.averageTicketCents),
              },
              {
                label: 'Preparación promedio',
                value: `${dashboard.averagePrepMinutes} min`,
              },
              {
                label: 'Pedidos mediante QR',
                value: `${dashboard.qrOrderPercentage}%`,
              },
              {
                label: 'Ocupación actual',
                value: `${dashboard.occupancyPercentage}%`,
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-2xl border border-neutral-800 bg-[#141414] p-4"
              >
                <p className="text-xs text-neutral-400">{kpi.label}</p>
                <p className="mt-1.5 text-2xl font-bold text-white">
                  {kpi.value}
                </p>
              </div>
            ))}
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
              <h2 className="text-sm font-bold text-white">
                Cobros por medio de pago
              </h2>
              {dashboard.paymentBreakdown.length === 0 ? (
                <p className="mt-3 text-xs text-neutral-400">
                  Sin cobros registrados hoy.
                </p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {dashboard.paymentBreakdown.map((p) => (
                    <li key={p.method} className="flex justify-between">
                      <span className="text-neutral-300">
                        {PAYMENT_METHOD_LABEL[p.method] ?? p.method}
                      </span>
                      <span className="font-semibold text-[#D8B36A]">
                        {formatArs(p.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
              <h2 className="text-sm font-bold text-white">
                Productos más vendidos hoy
              </h2>
              {dashboard.topProducts.length === 0 ? (
                <p className="mt-3 text-xs text-neutral-400">
                  Sin ventas registradas hoy.
                </p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {dashboard.topProducts.map((prod) => (
                    <li key={prod.name} className="flex justify-between">
                      <span className="text-neutral-300">
                        {prod.quantity} × {prod.name}
                      </span>
                      <span className="font-semibold text-white">
                        {formatArs(prod.revenueCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'menu' && bootstrap && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateProduct}
            className="space-y-3 rounded-2xl border border-neutral-800 bg-[#141414] p-5 lg:col-span-4"
          >
            <h2 className="text-sm font-bold text-white">Nuevo producto</h2>
            <input
              required
              placeholder="Nombre (ej. Empanada de carne)"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            />
            <input
              required
              type="number"
              min={1}
              placeholder="Precio en ARS (ej. 2500)"
              value={prodPrice}
              onChange={(e) => setProdPrice(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            />
            <select
              value={prodCategoryId}
              onChange={(e) => setProdCategoryId(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            >
              {bootstrap.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={prodStationId}
              onChange={(e) => setProdStationId(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            >
              {bootstrap.stations.map((s) => (
                <option key={s.id} value={s.id}>
                  Sector: {s.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#D8B36A] py-2.5 text-xs font-bold text-black"
            >
              Agregar producto
            </button>
          </form>

          <section className="space-y-4 lg:col-span-8">
            {bootstrap.categories.map((cat) => (
              <div
                key={cat.id}
                className="rounded-2xl border border-neutral-800 bg-[#141414] p-5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#D8B36A]">
                  {cat.name}
                </h3>
                <ul className="mt-3 divide-y divide-neutral-800">
                  {cat.products.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-medium text-white">{p.name}</span>
                        <span className="ml-2 text-xs text-neutral-400">
                          ({p.prepStation.name})
                        </span>
                      </div>
                      <span className="font-semibold text-[#D8B36A]">
                        {formatArs(p.priceCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === 'tables' && bootstrap && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateTable}
            className="space-y-3 rounded-2xl border border-neutral-800 bg-[#141414] p-5 lg:col-span-4"
          >
            <h2 className="text-sm font-bold text-white">Nueva mesa con QR</h2>
            <input
              required
              placeholder="Número (ej. 13)"
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            />
            <input
              required
              type="number"
              min={1}
              max={30}
              value={tableCapacity}
              onChange={(e) => setTableCapacity(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            />
            <select
              value={tableSectorId}
              onChange={(e) => setTableSectorId(e.target.value)}
              className="w-full rounded-xl border border-neutral-800 bg-[#0A0A0A] px-3 py-2 text-xs text-white"
            >
              {bootstrap.sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#D8B36A] py-2.5 text-xs font-bold text-black"
            >
              Crear mesa
            </button>
          </form>

          <section className="grid gap-3 sm:grid-cols-2 lg:col-span-8">
            {bootstrap.tables.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-2xl border border-neutral-800 bg-[#141414] p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">
                    Mesa {t.number} · Cap. {t.capacity}
                  </p>
                  <p className="text-xs text-neutral-400">
                    {t.sector.name} · QR: {t.qrCode}
                  </p>
                </div>
                <a
                  href={`${MENU_BASE}/m/${t.qrCode}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-[#D8B36A]/50 px-2.5 py-1 text-xs text-[#D8B36A]"
                >
                  Abrir QR
                </a>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === 'sla' && (
        <form
          onSubmit={handleSaveSla}
          className="max-w-xl space-y-4 rounded-2xl border border-neutral-800 bg-[#141414] p-6"
        >
          <h2 className="text-sm font-bold text-white">
            Tiempos máximos de atención (segundos · RN-015)
          </h2>
          {(
            [
              ['orderAcceptMaxSec', 'Aceptación de pedido por mozo'],
              ['kitchenPrepMaxSec', 'Preparación en cocina'],
              ['barPrepMaxSec', 'Preparación en barra'],
              ['pickupMaxSec', 'Retiro de comanda lista'],
              ['attentionCallMaxSec', 'Respuesta a llamado al mozo'],
              ['billDeliveryMaxSec', 'Entrega de cuenta solicitada'],
              ['billPaymentMaxSec', 'Cobro tras presentar cuenta'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-4">
              <label className="text-xs text-neutral-300">{label}</label>
              <input
                type="number"
                min={30}
                value={slaForm[key]}
                onChange={(e) =>
                  setSlaForm((prev) => ({
                    ...prev,
                    [key]: Number(e.target.value) || 60,
                  }))
                }
                className="w-28 rounded-xl border border-neutral-700 bg-[#0A0A0A] px-3 py-1.5 text-right text-xs text-white"
              />
            </div>
          ))}
          <button
            type="submit"
            className="w-full rounded-xl bg-[#D8B36A] py-2.5 text-xs font-bold text-black"
          >
            Guardar configuración SLA
          </button>
        </form>
      )}
    </main>
  );
}
