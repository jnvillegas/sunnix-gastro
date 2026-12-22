'use client';

import { useCallback, useEffect, useState } from 'react';
import { SocketEvents } from '@sunnix/shared';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';
import {
  apiFetch,
  BILL_STATUS_LABEL,
  createRealtimeSocket,
  formatArs,
} from '@/lib/api';

interface SupervisorOverview {
  tables: Array<{
    id: string;
    number: string;
    capacity: number;
    occupancyStatus: string;
    sector: { name: string };
    assignedWaiter: { id: string; fullName: string } | null;
    sessions: Array<{
      id: string;
      guestCount: number;
      bill: { status: string; totalCents: number } | null;
      orders: Array<{ id: string; status: string }>;
      attentionRequests: Array<{ id: string; status: string }>;
    }>;
  }>;
  alerts: Array<{
    id: string;
    type: string;
    tableNumber: string;
    title: string;
    detail: string;
    elapsedSec: number;
  }>;
  waiters: Array<{
    id: string;
    fullName: string;
    assignedTableCount: number;
    occupiedTableCount: number;
    pendingOrders: number;
    activeCalls: number;
  }>;
}

const STORAGE_KEY = 'sunnix_supervisor_session';

export default function SupervisorPortalPage() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [overview, setOverview] = useState<SupervisorOverview | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const loadOverview = useCallback(async () => {
    if (!session) return;
    try {
      const data = await apiFetch<SupervisorOverview>('/supervisor/overview', {
        token: session.accessToken,
      });
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar supervisión',
      );
    }
  }, [session]);

  useEffect(() => {
    loadOverview();
    const timer = setInterval(loadOverview, 15000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  useEffect(() => {
    if (!session?.user.branchId) return;
    const socket = createRealtimeSocket();
    const joinAndSync = () => {
      socket.emit('join.supervisor', { branchId: session.user.branchId });
      loadOverview();
    };
    socket.on('connect', joinAndSync);
    socket.on(SocketEvents.TABLE_OPENED, loadOverview);
    socket.on(SocketEvents.TABLE_CLOSED, loadOverview);
    socket.on(SocketEvents.TABLE_REASSIGNED, loadOverview);
    socket.on(SocketEvents.ORDER_SUBMITTED, loadOverview);
    socket.on(SocketEvents.ORDER_ACCEPTED, loadOverview);
    socket.on(SocketEvents.COMANDA_STATUS_CHANGED, loadOverview);
    socket.on(SocketEvents.ATTENTION_REQUESTED, loadOverview);
    socket.on(SocketEvents.ATTENTION_UPDATED, loadOverview);
    socket.on(SocketEvents.BILL_REQUESTED, loadOverview);
    socket.on(SocketEvents.BILL_UPDATED, loadOverview);
    return () => {
      socket.disconnect();
    };
  }, [session, loadOverview]);

  const reassignWaiter = async (tableId: string, waiterId: string) => {
    if (!session || !waiterId) return;
    setBusyId(tableId);
    try {
      await apiFetch(`/supervisor/tables/${tableId}/reassign`, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({ waiterId }),
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al reasignar mozo');
    } finally {
      setBusyId(null);
    }
  };

  if (!session) {
    return (
      <StaffLoginCard
        title="06 · Supervisor de salón"
        defaultEmail="supervisor@argento.com"
        onAuthenticated={handleAuth}
      />
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
            06 · Supervisión y control operativo
          </p>
          <h1 className="text-2xl font-bold text-white">
            {session.user.fullName}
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

      {error && (
        <div className="mb-4 rounded-xl border border-red-800/60 bg-red-950/40 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {overview && (
        <div className="space-y-8">
          {/* Operational Alerts */}
          <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Alertas operativas
              </h2>
              <span className="rounded-full bg-red-950/80 px-3 py-1 text-xs font-semibold text-red-400">
                {overview.alerts.length} pendientes
              </span>
            </div>
            {overview.alerts.length === 0 ? (
              <p className="text-xs text-emerald-400">
                Sin demoras fuera de SLA en este momento.
              </p>
            ) : (
              <div className="divide-y divide-neutral-800">
                {overview.alerts.map((al) => (
                  <div key={al.id} className="py-3">
                    <p className="text-sm font-semibold text-white">
                      {al.title}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      {al.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Floor Map */}
          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#D8B36A]">
              Mapa del salón en tiempo real
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {overview.tables.map((t) => {
                const sess = t.sessions[0];
                const hasCall = (sess?.attentionRequests.length ?? 0) > 0;
                const pendingCount =
                  sess?.orders.filter((o) => o.status === 'PENDING_ACCEPTANCE')
                    .length ?? 0;

                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl border p-4 ${
                      hasCall
                        ? 'border-red-500/70 bg-red-950/20'
                        : sess
                          ? 'border-[#D8B36A]/50 bg-[#141414]'
                          : 'border-neutral-800 bg-[#111111]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base font-bold text-white">
                        Mesa {t.number}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          sess
                            ? 'bg-[#D8B36A]/20 text-[#D8B36A]'
                            : 'bg-neutral-800 text-neutral-400'
                        }`}
                      >
                        {sess
                          ? BILL_STATUS_LABEL[sess.bill?.status ?? 'OPEN']
                          : 'Libre'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-400">
                      {t.sector.name} ·{' '}
                      {sess
                        ? `${sess.guestCount} com. · ${formatArs(sess.bill?.totalCents ?? 0)}`
                        : `Cap. ${t.capacity}`}
                    </p>
                    {pendingCount > 0 && (
                      <p className="mt-1 text-xs font-semibold text-amber-400">
                        {pendingCount} pedido(s) sin aceptar
                      </p>
                    )}
                    {hasCall && (
                      <p className="mt-1 text-xs font-semibold text-red-400">
                        Llamando al mozo
                      </p>
                    )}

                    <div className="mt-3">
                      <label className="block text-[10px] text-neutral-500">
                        Mozo asignado
                      </label>
                      <select
                        disabled={busyId === t.id}
                        value={t.assignedWaiter?.id ?? ''}
                        onChange={(e) => reassignWaiter(t.id, e.target.value)}
                        className="mt-1 w-full rounded-lg border border-neutral-800 bg-[#0A0A0A] px-2 py-1.5 text-xs text-neutral-200"
                      >
                        <option value="">Sin asignar</option>
                        {overview.waiters.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Waiter Workload */}
          <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-neutral-400">
              Carga de trabajo por mozo
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {overview.waiters.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl border border-neutral-800 bg-[#0A0A0A] p-4"
                >
                  <p className="text-sm font-bold text-white">{w.fullName}</p>
                  <p className="mt-1 text-xs text-neutral-400">
                    Mesas ocupadas: {w.occupiedTableCount} / {w.assignedTableCount}
                  </p>
                  <p className="text-xs text-neutral-400">
                    Pedidos pendientes: {w.pendingOrders} · Llamados: {w.activeCalls}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
