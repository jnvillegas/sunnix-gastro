'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { SocketEvents } from '@sunnix/shared';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';
import {
  apiFetch,
  BILL_STATUS_LABEL,
  COMANDA_STATUS_LABEL,
  createRealtimeSocket,
  formatArs,
  MENU_BASE,
} from '@/lib/api';

interface TableRow {
  id: string;
  number: string;
  capacity: number;
  qrCode: string;
  occupancyStatus: string;
  sector: { name: string };
  sessions: Array<{
    id: string;
    guestCount: number;
    bill: { totalCents: number; status: string } | null;
  }>;
}

interface OrderRow {
  id: string;
  orderNumber: number;
  status: string;
  subtotalCents: number;
  tableSession: { diningTable: { number: string } };
  items: Array<{
    id: string;
    quantity: number;
    productNameSnapshot: string;
    notes: string | null;
  }>;
  comandas: Array<{
    id: string;
    comandaNumber: number;
    status: string;
    prepStation: { name: string };
  }>;
}

interface AttentionRow {
  id: string;
  reason: string | null;
  status: string;
  tableSession: { diningTable: { number: string } };
}

interface BillRow {
  id: string;
  status: string;
  totalCents: number;
  paidCents: number;
  tableSession: { diningTable: { number: string } };
}

const STORAGE_KEY = 'sunnix_waiter_session';

export default function WaiterPortalPage() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [attentions, setAttentions] = useState<AttentionRow[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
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

  const loadData = useCallback(async () => {
    if (!session) return;
    try {
      const [t, o, a, b] = await Promise.all([
        apiFetch<TableRow[]>('/sessions/tables', { token: session.accessToken }),
        apiFetch<OrderRow[]>('/orders', { token: session.accessToken }),
        apiFetch<AttentionRow[]>('/attention', { token: session.accessToken }),
        apiFetch<BillRow[]>('/bills', { token: session.accessToken }),
      ]);
      setTables(t);
      setOrders(o);
      setAttentions(a);
      setBills(b);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar salón');
    }
  }, [session]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!session?.user.branchId) return;
    const socket = createRealtimeSocket();
    const joinAndSync = () => {
      socket.emit('join.waiter', {
        branchId: session.user.branchId,
        userId: session.user.sub,
      });
      socket.emit('join.supervisor', { branchId: session.user.branchId });
      loadData();
    };
    socket.on('connect', joinAndSync);
    socket.on(SocketEvents.TABLE_OPENED, loadData);
    socket.on(SocketEvents.ORDER_SUBMITTED, loadData);
    socket.on(SocketEvents.ORDER_ACCEPTED, loadData);
    socket.on(SocketEvents.ORDER_REJECTED, loadData);
    socket.on(SocketEvents.COMANDA_STATUS_CHANGED, loadData);
    socket.on(SocketEvents.ITEM_OUT_OF_STOCK, loadData);
    socket.on(SocketEvents.ATTENTION_REQUESTED, loadData);
    socket.on(SocketEvents.ATTENTION_UPDATED, loadData);
    socket.on(SocketEvents.BILL_REQUESTED, loadData);
    socket.on(SocketEvents.BILL_UPDATED, loadData);
    socket.on(SocketEvents.TABLE_CLOSED, loadData);
    return () => {
      socket.disconnect();
    };
  }, [session, loadData]);

  const openTable = async (diningTableId: string) => {
    if (!session) return;
    setBusyId(diningTableId);
    try {
      await apiFetch('/sessions/open', {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({ diningTableId, guestCount: 4 }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al abrir mesa');
    } finally {
      setBusyId(null);
    }
  };

  const acceptOrder = async (orderId: string) => {
    if (!session) return;
    setBusyId(orderId);
    try {
      await apiFetch(`/orders/${orderId}/accept`, {
        method: 'POST',
        token: session.accessToken,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al aceptar pedido');
    } finally {
      setBusyId(null);
    }
  };

  const rejectOrder = async (orderId: string) => {
    if (!session) return;
    const reason = window.prompt('Motivo del rechazo:', 'Sin disponibilidad en salón');
    if (!reason) return;
    setBusyId(orderId);
    try {
      await apiFetch(`/orders/${orderId}/reject`, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({ reason }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al rechazar pedido');
    } finally {
      setBusyId(null);
    }
  };

  const advanceComanda = async (
    comandaId: string,
    status: 'PICKED_UP' | 'DELIVERED',
  ) => {
    if (!session) return;
    setBusyId(comandaId);
    try {
      await apiFetch(`/kitchen/comandas/${comandaId}/status`, {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar comanda');
    } finally {
      setBusyId(null);
    }
  };

  const updateAttention = async (
    requestId: string,
    status: 'ACKNOWLEDGED' | 'RESOLVED',
  ) => {
    if (!session) return;
    setBusyId(requestId);
    try {
      await apiFetch(`/attention/${requestId}/status`, {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar llamado');
    } finally {
      setBusyId(null);
    }
  };

  const presentBill = async (billId: string) => {
    if (!session) return;
    setBusyId(billId);
    try {
      await apiFetch(`/bills/${billId}/present`, {
        method: 'POST',
        token: session.accessToken,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al presentar cuenta');
    } finally {
      setBusyId(null);
    }
  };

  if (!session) {
    return (
      <StaffLoginCard
        title="02 · Gestión de mozos"
        defaultEmail="martin@argento.com"
        onAuthenticated={handleAuth}
      />
    );
  }

  const pendingOrders = orders.filter((o) => o.status === 'PENDING_ACCEPTANCE');
  const readyOrPickedComandas = orders.flatMap((ord) =>
    ord.comandas
      .filter((c) => c.status === 'READY' || c.status === 'PICKED_UP')
      .map((c) => ({ ...c, orderNumber: ord.orderNumber, tableNumber: ord.tableSession.diningTable.number })),
  );

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-5 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
            Gestión de salón
          </p>
          <h1 className="text-2xl font-bold text-white">
            Mozo · {session.user.fullName}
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

      {/* Attention Calls */}
      {attentions.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-amber-400">
            Llamados de atención ({attentions.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {attentions.map((att) => (
              <div
                key={att.id}
                className="rounded-2xl border border-amber-500/40 bg-[#141414] p-4"
              >
                <p className="text-lg font-bold text-[#D8B36A]">
                  Mesa {att.tableSession.diningTable.number} te llama
                </p>
                <p className="mt-0.5 text-xs text-neutral-300">
                  {att.reason || 'Solicitud de atención'}
                </p>
                <div className="mt-3 flex gap-2">
                  {att.status === 'PENDING' && (
                    <button
                      disabled={busyId === att.id}
                      onClick={() => updateAttention(att.id, 'ACKNOWLEDGED')}
                      className="flex-1 rounded-xl bg-[#D8B36A] py-2 text-xs font-bold text-black"
                    >
                      Voy a la mesa
                    </button>
                  )}
                  <button
                    disabled={busyId === att.id}
                    onClick={() => updateAttention(att.id, 'RESOLVED')}
                    className="flex-1 rounded-xl border border-emerald-700/60 bg-emerald-950/30 py-2 text-xs font-semibold text-emerald-300"
                  >
                    Atendida
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Requested Bills */}
      {bills.filter((b) => b.status === 'BILL_REQUESTED' || b.status === 'BILL_PRESENTED').length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#D8B36A]">
            Cuentas solicitadas / pendientes de cobro
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {bills
              .filter(
                (b) =>
                  b.status === 'BILL_REQUESTED' || b.status === 'BILL_PRESENTED',
              )
              .map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-2xl border border-neutral-800 bg-[#141414] p-4"
                >
                  <div>
                    <p className="text-sm font-bold text-white">
                      Mesa {b.tableSession.diningTable.number} ·{' '}
                      {formatArs(b.totalCents)}
                    </p>
                    <p className="text-xs text-neutral-400">
                      {BILL_STATUS_LABEL[b.status] ?? b.status}
                    </p>
                  </div>
                  {b.status === 'BILL_REQUESTED' ? (
                    <button
                      disabled={busyId === b.id}
                      onClick={() => presentBill(b.id)}
                      className="rounded-xl bg-[#D8B36A] px-3 py-2 text-xs font-bold text-black"
                    >
                      Entregar cuenta
                    </button>
                  ) : (
                    <Link
                      href="/cashier"
                      className="rounded-xl border border-[#D8B36A]/50 px-3 py-2 text-xs font-semibold text-[#D8B36A]"
                    >
                      Ir a cobro
                    </Link>
                  )}
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Pending Acceptance Orders */}
      <section className="mb-8">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#D8B36A]">
          Pedidos pendientes de aceptación ({pendingOrders.length})
        </h2>
        {pendingOrders.length === 0 ? (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 text-xs text-neutral-400">
            No hay pedidos pendientes de aprobación en este momento.
          </div>
        ) : (
          <div className="space-y-4">
            {pendingOrders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl border border-[#D8B36A]/40 bg-[#141414] p-5"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#D8B36A]">
                  NUEVO PEDIDO · AHORA
                </p>
                <h3 className="mt-1 text-2xl font-bold text-white">
                  Mesa {ord.tableSession.diningTable.number}
                </h3>
                <p className="text-xs text-neutral-400">
                  Pedido #{String(ord.orderNumber).padStart(6, '0')}
                </p>

                <ul className="my-4 space-y-1 border-y border-neutral-800 py-3 text-sm text-neutral-200">
                  {ord.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity} × {item.productNameSnapshot}
                      {item.notes ? (
                        <span className="text-xs text-neutral-400">
                          {' '}
                          ({item.notes})
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                <div className="mb-4 flex items-center justify-between">
                  <span className="text-sm text-neutral-400">Total</span>
                  <span className="text-lg font-bold text-white">
                    {formatArs(ord.subtotalCents)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    disabled={busyId === ord.id}
                    onClick={() => acceptOrder(ord.id)}
                    className="rounded-xl bg-[#D8B36A] py-2.5 text-sm font-bold text-black disabled:opacity-50"
                  >
                    Aceptar
                  </button>
                  <button
                    disabled={busyId === ord.id}
                    onClick={() => rejectOrder(ord.id)}
                    className="rounded-xl border border-neutral-700 py-2.5 text-sm font-semibold text-neutral-200 disabled:opacity-50"
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Ready / Picked-up Comandas */}
      {readyOrPickedComandas.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-400">
            Comandas listas para retirar / entregar ({readyOrPickedComandas.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {readyOrPickedComandas.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-emerald-800/50 bg-[#141414] p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">
                    Mesa {c.tableNumber} · {c.prepStation.name}
                  </p>
                  <p className="text-xs text-neutral-400">
                    Comanda #{String(c.comandaNumber).padStart(3, '0')} ·{' '}
                    {COMANDA_STATUS_LABEL[c.status]}
                  </p>
                </div>
                {c.status === 'READY' ? (
                  <button
                    disabled={busyId === c.id}
                    onClick={() => advanceComanda(c.id, 'PICKED_UP')}
                    className="rounded-xl bg-[#D8B36A] px-3 py-2 text-xs font-bold text-black"
                  >
                    Retirar
                  </button>
                ) : (
                  <button
                    disabled={busyId === c.id}
                    onClick={() => advanceComanda(c.id, 'DELIVERED')}
                    className="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-black"
                  >
                    Entregado
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Salon Tables */}
      <section>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-neutral-400">
          Mesas del salón
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {tables.map((t) => {
            const activeSession = t.sessions[0];
            return (
              <div
                key={t.id}
                className={`rounded-2xl border p-4 ${
                  activeSession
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
                      activeSession
                        ? 'bg-[#D8B36A]/20 text-[#D8B36A]'
                        : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {activeSession ? 'Ocupada' : 'Libre'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  {t.sector.name} · Cap. {t.capacity}
                </p>

                {activeSession ? (
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">
                      {formatArs(activeSession.bill?.totalCents ?? 0)}
                    </span>
                    <a
                      href={`${MENU_BASE}/m/${t.qrCode}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-[#D8B36A] underline"
                    >
                      Ver QR
                    </a>
                  </div>
                ) : (
                  <button
                    disabled={busyId === t.id}
                    onClick={() => openTable(t.id)}
                    className="mt-3 w-full rounded-xl border border-[#D8B36A]/50 py-1.5 text-xs font-semibold text-[#D8B36A] hover:bg-[#D8B36A] hover:text-black disabled:opacity-50"
                  >
                    Abrir mesa
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
