'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { SocketEvents } from '@sunnix/shared';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';
import {
  apiFetch,
  COMANDA_STATUS_LABEL,
  createRealtimeSocket,
} from '@/lib/api';

interface StationDto {
  id: string;
  name: string;
  type: string;
}

interface ComandaRow {
  id: string;
  comandaNumber: number;
  status: string;
  receivedAt: string;
  order: {
    orderNumber: number;
    tableSession: { diningTable: { number: string } };
  };
  items: Array<{
    id: string;
    status: string;
    orderItem: {
      id: string;
      quantity: number;
      productNameSnapshot: string;
      notes: string | null;
      status: string;
    };
  }>;
}

interface MenuResponse {
  categories: Array<{
    id: string;
    name: string;
    products: Array<{
      id: string;
      name: string;
      isAvailable: boolean;
      prepStation: { id: string; name: string };
    }>;
  }>;
}

export default function KdsStationPage() {
  const params = useParams<{ station: string }>();
  const stationSlug = (params.station || 'cocina').toLowerCase();
  const storageKey = `sunnix_kds_${stationSlug}_session`;

  const [session, setSession] = useState<StaffSession | null>(null);
  const [station, setStation] = useState<StationDto | null>(null);
  const [comandas, setComandas] = useState<ComandaRow[]>([]);
  const [stationProducts, setStationProducts] = useState<
    Array<{ id: string; name: string; isAvailable: boolean }>
  >([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      try {
        setSession(JSON.parse(raw) as StaffSession);
      } catch {
        sessionStorage.removeItem(storageKey);
      }
    }
  }, [storageKey]);

  const handleAuth = (s: StaffSession) => {
    sessionStorage.setItem(storageKey, JSON.stringify(s));
    setSession(s);
  };

  const loadStationAndComandas = useCallback(async () => {
    if (!session) return;
    try {
      const stations = await apiFetch<StationDto[]>('/kitchen/stations', {
        token: session.accessToken,
      });
      const matched =
        stations.find(
          (st) =>
            st.name.toLowerCase() === stationSlug ||
            st.type.toLowerCase() === stationSlug,
        ) ?? stations[0];

      if (!matched) {
        setError('No se encontró la estación de preparación');
        return;
      }
      setStation(matched);

      const [cList, menu] = await Promise.all([
        apiFetch<ComandaRow[]>(`/kitchen/stations/${matched.id}/comandas`, {
          token: session.accessToken,
        }),
        apiFetch<MenuResponse>('/catalog/menu', { token: session.accessToken }),
      ]);
      setComandas(cList);

      const prods = menu.categories
        .flatMap((c) => c.products)
        .filter((p) => p.prepStation.id === matched.id)
        .map((p) => ({ id: p.id, name: p.name, isAvailable: p.isAvailable }));
      setStationProducts(prods);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar comandas');
    }
  }, [session, stationSlug]);

  useEffect(() => {
    loadStationAndComandas();
  }, [loadStationAndComandas]);

  useEffect(() => {
    if (!session?.user.branchId || !station?.id) return;
    const socket = createRealtimeSocket();
    const joinAndSync = () => {
      socket.emit('join.station', {
        branchId: session.user.branchId,
        stationId: station.id,
      });
      loadStationAndComandas();
    };
    socket.on('connect', joinAndSync);
    socket.on(SocketEvents.COMANDA_CREATED, loadStationAndComandas);
    socket.on(SocketEvents.COMANDA_STATUS_CHANGED, loadStationAndComandas);
    socket.on(SocketEvents.PRODUCT_AVAILABILITY_CHANGED, loadStationAndComandas);
    return () => {
      socket.disconnect();
    };
  }, [session, station?.id, loadStationAndComandas]);

  const setComandaStatus = async (
    comandaId: string,
    status: 'IN_PREPARATION' | 'READY',
  ) => {
    if (!session) return;
    setBusyId(comandaId);
    try {
      await apiFetch(`/kitchen/comandas/${comandaId}/status`, {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify({ status }),
      });
      await loadStationAndComandas();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cambiar estado');
    } finally {
      setBusyId(null);
    }
  };

  const markOutOfStock = async (orderItemId: string) => {
    if (!session) return;
    setBusyId(orderItemId);
    try {
      await apiFetch(`/kitchen/order-items/${orderItemId}/out-of-stock`, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({
          reason: `Producto agotado en ${station?.name ?? 'sector'}`,
          markProductUnavailable: true,
        }),
      });
      await loadStationAndComandas();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al marcar agotado');
    } finally {
      setBusyId(null);
    }
  };

  const toggleProduct = async (productId: string, current: boolean) => {
    if (!session) return;
    setBusyId(productId);
    try {
      await apiFetch(`/catalog/products/${productId}/availability`, {
        method: 'PATCH',
        token: session.accessToken,
        body: JSON.stringify({ isAvailable: !current }),
      });
      await loadStationAndComandas();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar stock');
    } finally {
      setBusyId(null);
    }
  };

  if (!session) {
    return (
      <StaffLoginCard
        title={`KDS · ${stationSlug === 'barra' ? 'Barra' : 'Cocina'}`}
        defaultEmail={
          stationSlug === 'barra' ? 'barra@argento.com' : 'cocina@argento.com'
        }
        onAuthenticated={handleAuth}
      />
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-5 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
            KDS · Tiempo real
          </p>
          <h1 className="text-2xl font-bold text-white">
            {station?.name ?? stationSlug}
          </h1>
        </div>
        <button
          onClick={() => {
            sessionStorage.removeItem(storageKey);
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

      {/* Comandas Grid */}
      <section className="mb-8">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#D8B36A]">
          Comandas activas ({comandas.length})
        </h2>
        {comandas.length === 0 ? (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-6 text-sm text-neutral-400">
            Sin comandas pendientes en {station?.name ?? stationSlug}.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {comandas.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-2xl border border-neutral-800 bg-[#141414] p-5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold text-white">
                      Mesa {c.order.tableSession.diningTable.number}
                    </span>
                    <span className="rounded-full bg-[#D8B36A]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#D8B36A]">
                      {COMANDA_STATUS_LABEL[c.status] ?? c.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-400">
                    Comanda #{String(c.comandaNumber).padStart(3, '0')} · Pedido #
                    {String(c.order.orderNumber).padStart(3, '0')}
                  </p>

                  <ul className="my-4 space-y-2 border-y border-neutral-800 py-3">
                    {c.items.map((ci) => (
                      <li
                        key={ci.id}
                        className="flex items-start justify-between gap-2 text-sm"
                      >
                        <div
                          className={
                            ci.orderItem.status === 'CANCELED'
                              ? 'line-through text-neutral-500'
                              : 'text-white'
                          }
                        >
                          <span className="font-semibold">
                            {ci.orderItem.quantity} ×{' '}
                            {ci.orderItem.productNameSnapshot}
                          </span>
                          {ci.orderItem.notes && (
                            <p className="text-xs text-[#D8B36A]">
                              Nota: {ci.orderItem.notes}
                            </p>
                          )}
                        </div>
                        {ci.orderItem.status !== 'CANCELED' &&
                          c.status !== 'READY' &&
                          c.status !== 'PICKED_UP' && (
                            <button
                              disabled={busyId === ci.orderItem.id}
                              onClick={() => markOutOfStock(ci.orderItem.id)}
                              className="shrink-0 rounded-lg border border-orange-500/40 px-2 py-0.5 text-[10px] font-semibold text-orange-400 hover:bg-orange-500/20"
                            >
                              Agotado
                            </button>
                          )}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex gap-2">
                  {c.status === 'NEW' && (
                    <button
                      disabled={busyId === c.id}
                      onClick={() => setComandaStatus(c.id, 'IN_PREPARATION')}
                      className="w-full rounded-xl bg-[#D8B36A] py-2 text-xs font-bold text-black disabled:opacity-50"
                    >
                      Iniciar preparación
                    </button>
                  )}
                  {c.status === 'IN_PREPARATION' && (
                    <button
                      disabled={busyId === c.id}
                      onClick={() => setComandaStatus(c.id, 'READY')}
                      className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold text-black disabled:opacity-50"
                    >
                      Marcar Listo
                    </button>
                  )}
                  {(c.status === 'READY' || c.status === 'PICKED_UP') && (
                    <p className="w-full text-center text-xs text-emerald-400">
                      Esperando retiro/entrega del mozo
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Station Product Availability */}
      <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-neutral-400">
          Disponibilidad de productos ({station?.name})
        </h2>
        <div className="flex flex-wrap gap-2">
          {stationProducts.map((p) => (
            <button
              key={p.id}
              disabled={busyId === p.id}
              onClick={() => toggleProduct(p.id, p.isAvailable)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                p.isAvailable
                  ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-300'
                  : 'border-red-800/60 bg-red-950/40 text-red-300'
              }`}
            >
              {p.name} · {p.isAvailable ? 'Disponible' : 'Agotado'}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
