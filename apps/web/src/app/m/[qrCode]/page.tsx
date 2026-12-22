'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { SocketEvents } from '@sunnix/shared';
import {
  apiFetch,
  BILL_STATUS_LABEL,
  createRealtimeSocket,
  formatArs,
  ORDER_STATUS_LABEL,
} from '@/lib/api';

interface ProductDto {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  isAvailable: boolean;
  prepStation: { id: string; name: string; type: string };
}

interface CategoryDto {
  id: string;
  name: string;
  products: ProductDto[];
}

interface OrderItemDto {
  id: string;
  productId: string;
  productNameSnapshot: string;
  unitPriceCents: number;
  quantity: number;
  notes: string | null;
  status: string;
  cancelReason: string | null;
}

interface OrderDto {
  id: string;
  orderNumber: number;
  status: string;
  rejectionReason: string | null;
  subtotalCents: number;
  items: OrderItemDto[];
}

interface QrPayload {
  organization: { id: string; name: string };
  branch: { id: string; name: string; currency: string; requireSessionPin: boolean };
  table: {
    id: string;
    number: string;
    occupancyStatus: string;
    sector: { name: string };
    assignedWaiter: { fullName: string } | null;
  };
  session: {
    id: string;
    sessionToken: string;
    requiresPin: boolean;
    guestCount: number;
    assignedWaiter: { fullName: string } | null;
    bill: { subtotalCents: number; totalCents: number; paidCents: number; status: string } | null;
    attentionRequests: Array<{
      id: string;
      reason: string | null;
      status: string;
    }>;
    orders: OrderDto[];
  } | null;
  menu: CategoryDto[];
}

interface CartEntry {
  product: ProductDto;
  quantity: number;
  notes: string;
}

interface OutOfStockNotice {
  orderItemId: string;
  productName: string;
  alternatives: Array<{ id: string; name: string; priceCents: number }>;
}

export default function ClientQrPortalPage() {
  const params = useParams<{ qrCode: string }>();
  const qrCode = params.qrCode;

  const [data, setData] = useState<QrPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [outOfStock, setOutOfStock] = useState<OutOfStockNotice | null>(null);
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [pendingBillWarning, setPendingBillWarning] = useState<
    Array<{ orderNumber: number; status: string }> | null
  >(null);

  const loadData = useCallback(async () => {
    try {
      const res = await apiFetch<QrPayload>(`/public/qr/${qrCode}`);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar la mesa');
    } finally {
      setLoading(false);
    }
  }, [qrCode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time Socket.IO subscription + full resync on reconnect
  useEffect(() => {
    const sessionId = data?.session?.id;
    if (!sessionId) return;

    const socket = createRealtimeSocket();
    const joinAndSync = () => {
      socket.emit('join.session', { sessionId });
      loadData();
    };

    socket.on('connect', joinAndSync);
    socket.on(SocketEvents.ORDER_SUBMITTED, loadData);
    socket.on(SocketEvents.ORDER_ACCEPTED, loadData);
    socket.on(SocketEvents.ORDER_REJECTED, loadData);
    socket.on(SocketEvents.COMANDA_STATUS_CHANGED, loadData);
    socket.on(SocketEvents.PRODUCT_AVAILABILITY_CHANGED, loadData);
    socket.on(SocketEvents.ATTENTION_REQUESTED, loadData);
    socket.on(SocketEvents.ATTENTION_UPDATED, loadData);
    socket.on(SocketEvents.BILL_REQUESTED, loadData);
    socket.on(SocketEvents.BILL_UPDATED, loadData);
    socket.on(SocketEvents.TABLE_CLOSED, loadData);
    socket.on(SocketEvents.ITEM_OUT_OF_STOCK, (notice: OutOfStockNotice) => {
      setOutOfStock(notice);
      loadData();
    });

    return () => {
      socket.disconnect();
    };
  }, [data?.session?.id, loadData]);

  const cartTotalCents = useMemo(
    () => cart.reduce((sum, entry) => sum + entry.product.priceCents * entry.quantity, 0),
    [cart],
  );

  const addToCart = (product: ProductDto) => {
    if (!product.isAvailable) return;
    setCart((prev) => {
      const existing = prev.find((e) => e.product.id === product.id);
      if (existing) {
        return prev.map((e) =>
          e.product.id === product.id ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [...prev, { product, quantity: 1, notes: '' }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((e) =>
          e.product.id === productId
            ? { ...e, quantity: e.quantity + delta }
            : e,
        )
        .filter((e) => e.quantity > 0),
    );
  };

  const updateNotes = (productId: string, notes: string) => {
    setCart((prev) =>
      prev.map((e) => (e.product.id === productId ? { ...e, notes } : e)),
    );
  };

  const submitOrder = async (replacement?: {
    productId: string;
    replacesOrderItemId: string;
  }) => {
    if (!data?.session) return;
    setSubmitting(true);
    setFeedback(null);
    setError(null);

    try {
      const items = replacement
        ? [
            {
              productId: replacement.productId,
              quantity: 1,
              replacesOrderItemId: replacement.replacesOrderItemId,
            },
          ]
        : cart.map((entry) => ({
            productId: entry.product.id,
            quantity: entry.quantity,
            notes: entry.notes.trim() || undefined,
          }));

      await apiFetch(`/public/qr/${qrCode}/orders`, {
        method: 'POST',
        sessionToken: data.session.sessionToken,
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          items,
        }),
      });

      if (replacement) {
        setOutOfStock(null);
        setFeedback('Reemplazo enviado al mozo para su confirmación.');
      } else {
        setCart([]);
        setFeedback('Pedido enviado correctamente. Pendiente de confirmación del mozo.');
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

  const callWaiter = async (reason = 'Atención general') => {
    if (!data?.session) return;
    setCallingWaiter(true);
    setError(null);
    try {
      await apiFetch(`/public/qr/${qrCode}/attention`, {
        method: 'POST',
        sessionToken: data.session.sessionToken,
        body: JSON.stringify({ reason }),
      });
      setFeedback('Solicitud enviada correctamente.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo llamar al mozo');
    } finally {
      setCallingWaiter(false);
    }
  };

  const requestBill = async (acknowledgePendingOrders = false) => {
    if (!data?.session) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        requiresConfirmation: boolean;
        pendingOrders: Array<{ orderNumber: number; status: string }>;
      }>(`/public/qr/${qrCode}/request-bill`, {
        method: 'POST',
        sessionToken: data.session.sessionToken,
        body: JSON.stringify({ acknowledgePendingOrders }),
      });
      if (res.requiresConfirmation) {
        setPendingBillWarning(res.pendingOrders);
      } else {
        setPendingBillWarning(null);
        setFeedback('Cuenta solicitada correctamente. Tu mozo se acercará en breve.');
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo pedir la cuenta');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center justify-center px-4">
        <p className="text-sm text-neutral-400">Cargando mesa...</p>
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center justify-center px-4">
        <div className="rounded-2xl border border-red-900/60 bg-[#141414] p-6 text-center">
          <p className="text-sm font-medium text-red-400">{error}</p>
        </div>
      </main>
    );
  }

  if (!data) return null;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-6 pb-28">
      <header className="mb-6 rounded-2xl border border-neutral-800 bg-[#141414] p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
          {data.organization.name}
        </p>
        <div className="mt-2 flex items-baseline justify-between">
          <h1 className="text-2xl font-bold text-white">
            Mesa {data.table.number}
          </h1>
          <span className="text-xs text-neutral-400">
            {data.table.sector.name}
          </span>
        </div>
        {data.session && (
          <p className="mt-1 text-xs text-neutral-400">
            Comensales: {data.session.guestCount} · Mozo:{' '}
            <span className="text-neutral-200">
              {data.session.assignedWaiter?.fullName ?? 'Asignado'}
            </span>
          </p>
        )}
      </header>

      {!data.session ? (
        <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-6 text-center">
          <h2 className="text-base font-semibold text-white">
            Mesa aún no habilitada
          </h2>
          <p className="mt-2 text-sm text-neutral-400">
            Avisale a tu mozo para realizar la apertura de la Mesa{' '}
            {data.table.number} y habilitar los pedidos desde tu celular.
          </p>
          <button
            onClick={loadData}
            className="mt-4 rounded-xl bg-[#D8B36A] px-4 py-2 text-sm font-semibold text-black"
          >
            Actualizar estado
          </button>
        </section>
      ) : (
        <>
          {/* Quick Service Actions: Llamar al mozo & Pedir la cuenta */}
          <section className="mb-5 grid grid-cols-2 gap-3">
            <button
              disabled={callingWaiter}
              onClick={() => callWaiter('Atención general')}
              className="rounded-2xl border border-neutral-800 bg-[#141414] px-4 py-3.5 text-center transition-colors hover:border-[#D8B36A]/60 disabled:opacity-50"
            >
              <span className="block text-sm font-semibold text-white">
                Llamar al mozo
              </span>
              <span className="mt-0.5 block text-[11px] text-neutral-400">
                {data.session.attentionRequests?.[0]
                  ? data.session.attentionRequests[0].status === 'ACKNOWLEDGED'
                    ? 'Tu mozo va en camino'
                    : 'Solicitud activa'
                  : 'Cubiertos, consulta...'}
              </span>
            </button>
            <button
              disabled={
                submitting ||
                data.session.bill?.status === 'BILL_REQUESTED' ||
                data.session.bill?.status === 'BILL_PRESENTED' ||
                data.session.bill?.status === 'PAID'
              }
              onClick={() => requestBill(false)}
              className="rounded-2xl border border-[#D8B36A]/40 bg-[#141414] px-4 py-3.5 text-center transition-colors hover:bg-[#D8B36A]/10 disabled:opacity-60"
            >
              <span className="block text-sm font-semibold text-[#D8B36A]">
                {data.session.bill && data.session.bill.status !== 'OPEN'
                  ? BILL_STATUS_LABEL[data.session.bill.status] ?? 'Cuenta solicitada'
                  : 'Pedir la cuenta'}
              </span>
              <span className="mt-0.5 block text-[11px] text-neutral-400">
                Total: {formatArs(data.session.bill?.totalCents ?? 0)}
              </span>
            </button>
          </section>

          {pendingBillWarning && (
            <section className="mb-5 rounded-2xl border border-amber-600/50 bg-[#141414] p-4">
              <p className="text-sm font-semibold text-amber-400">
                Tenés pedidos aún en curso
              </p>
              <p className="mt-1 text-xs text-neutral-300">
                Hay {pendingBillWarning.length} pedido(s) todavía sin entregar.
                ¿Querés pedir la cuenta de todos modos?
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  disabled={submitting}
                  onClick={() => requestBill(true)}
                  className="rounded-xl bg-[#D8B36A] px-3.5 py-2 text-xs font-bold text-black"
                >
                  Sí, pedir la cuenta
                </button>
                <button
                  onClick={() => setPendingBillWarning(null)}
                  className="rounded-xl border border-neutral-700 px-3.5 py-2 text-xs text-neutral-300"
                >
                  Esperar
                </button>
              </div>
            </section>
          )}

          {outOfStock && (
            <section className="mb-5 rounded-2xl border border-orange-500/40 bg-[#141414] p-5">
              <p className="text-sm font-semibold text-orange-400">
                Tenemos una novedad sobre tu pedido
              </p>
              <p className="mt-1 text-sm text-neutral-200">
                {outOfStock.productName} se encuentra agotado y fue descontado de
                tu cuenta.
              </p>
              {outOfStock.alternatives.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-neutral-800 pt-3">
                  <p className="text-xs text-neutral-400">
                    Podés seleccionar otra de nuestras especialidades:
                  </p>
                  {outOfStock.alternatives.map((alt) => (
                    <div
                      key={alt.id}
                      className="flex items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/60 px-3 py-2.5"
                    >
                      <div>
                        <p className="text-sm font-medium text-white">
                          {alt.name}
                        </p>
                        <p className="text-xs text-[#D8B36A]">
                          {formatArs(alt.priceCents)}
                        </p>
                      </div>
                      <button
                        disabled={submitting}
                        onClick={() =>
                          submitOrder({
                            productId: alt.id,
                            replacesOrderItemId: outOfStock.orderItemId,
                          })
                        }
                        className="rounded-lg bg-[#D8B36A] px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
                      >
                        Elegir
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                onClick={() => setOutOfStock(null)}
                className="mt-3 text-xs text-neutral-400 underline"
              >
                Cerrar aviso
              </button>
            </section>
          )}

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

          {/* Menu */}
          <section className="space-y-6">
            {data.menu.map((cat) => (
              <div key={cat.id}>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#D8B36A]">
                  {cat.name}
                </h2>
                <div className="space-y-2.5">
                  {cat.products.map((product) => (
                    <div
                      key={product.id}
                      className={`flex items-center justify-between gap-4 rounded-2xl border border-neutral-800 bg-[#141414] p-4 ${
                        !product.isAvailable ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">
                          {product.name}
                        </p>
                        {product.description && (
                          <p className="mt-0.5 text-xs text-neutral-400">
                            {product.description}
                          </p>
                        )}
                        <p className="mt-1.5 text-sm font-semibold text-[#D8B36A]">
                          {formatArs(product.priceCents)}
                        </p>
                      </div>
                      {product.isAvailable ? (
                        <button
                          onClick={() => addToCart(product)}
                          className="shrink-0 rounded-xl border border-[#D8B36A]/50 bg-[#D8B36A]/10 px-3.5 py-2 text-xs font-semibold text-[#D8B36A] hover:bg-[#D8B36A] hover:text-black"
                        >
                          Agregar
                        </button>
                      ) : (
                        <span className="shrink-0 rounded-full border border-neutral-700 px-2.5 py-1 text-[11px] text-neutral-400">
                          Agotado
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>

          {/* Active Cart */}
          {cart.length > 0 && (
            <section className="mt-8 rounded-2xl border border-[#D8B36A]/40 bg-[#141414] p-5">
              <h2 className="text-sm font-semibold text-[#D8B36A]">
                Mesa {data.table.number} · Tu pedido
              </h2>
              <div className="mt-3 space-y-3">
                {cart.map((entry) => (
                  <div
                    key={entry.product.id}
                    className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">
                        {entry.quantity} × {entry.product.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#D8B36A]">
                          {formatArs(entry.product.priceCents * entry.quantity)}
                        </span>
                        <button
                          onClick={() => updateQty(entry.product.id, -1)}
                          className="h-6 w-6 rounded-md border border-neutral-700 text-xs text-white"
                        >
                          -
                        </button>
                        <button
                          onClick={() => updateQty(entry.product.id, 1)}
                          className="h-6 w-6 rounded-md border border-neutral-700 text-xs text-white"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={entry.notes}
                      onChange={(e) =>
                        updateNotes(entry.product.id, e.target.value)
                      }
                      placeholder="Observaciones (ej. sin sal, con hielo...)"
                      className="mt-2 w-full rounded-lg border border-neutral-800 bg-[#0A0A0A] px-2.5 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-500"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-neutral-800 pt-3">
                <span className="text-sm font-semibold text-white">
                  Total del pedido
                </span>
                <span className="text-lg font-bold text-[#D8B36A]">
                  {formatArs(cartTotalCents)}
                </span>
              </div>
              <button
                disabled={submitting}
                onClick={() => submitOrder()}
                className="mt-4 w-full rounded-xl bg-[#D8B36A] py-3 text-sm font-bold text-black transition-opacity disabled:opacity-50"
              >
                {submitting ? 'Enviando...' : 'Confirmar pedido'}
              </button>
            </section>
          )}

          {/* Consumption History */}
          <section className="mt-8 rounded-2xl border border-neutral-800 bg-[#141414] p-5">
            <h2 className="text-sm font-semibold text-white">
              Mesa {data.table.number} · Historial de consumos
            </h2>
            {data.session.orders.length === 0 ? (
              <p className="mt-3 text-xs text-neutral-400">
                Todavía no realizaste pedidos en esta sesión.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-neutral-800">
                {data.session.orders.map((ord) => (
                  <div key={ord.id} className="py-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-white">
                        Pedido #{String(ord.orderNumber).padStart(3, '0')}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          ord.status === 'DELIVERED'
                            ? 'text-emerald-400'
                            : ord.status === 'REJECTED' ||
                                ord.status === 'CANCELED'
                              ? 'text-red-400'
                              : 'text-orange-400'
                        }`}
                      >
                        {ORDER_STATUS_LABEL[ord.status] ?? ord.status}
                      </span>
                      <span className="font-semibold text-white">
                        {formatArs(ord.subtotalCents)}
                      </span>
                    </div>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-neutral-400">
                      {ord.items.map((item) => (
                        <li
                          key={item.id}
                          className={
                            item.status === 'CANCELED'
                              ? 'line-through text-neutral-500'
                              : ''
                          }
                        >
                          {item.quantity} × {item.productNameSnapshot}
                          {item.notes ? ` (${item.notes})` : ''}
                          {item.status === 'CANCELED'
                            ? ` · Cancelado`
                            : ''}
                        </li>
                      ))}
                    </ul>
                    {ord.rejectionReason && (
                      <p className="mt-1 text-xs text-red-400">
                        Motivo: {ord.rejectionReason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center justify-between border-t border-neutral-800 pt-3">
              <span className="text-sm font-semibold text-white">
                Total acumulado confirmado
              </span>
              <span className="text-lg font-bold text-white">
                {formatArs(data.session.bill?.totalCents ?? 0)}
              </span>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
