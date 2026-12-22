'use client';

import { useCallback, useEffect, useState } from 'react';
import { PaymentMethod, SocketEvents } from '@sunnix/shared';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';
import {
  apiFetch,
  BILL_STATUS_LABEL,
  createRealtimeSocket,
  formatArs,
  PAYMENT_METHOD_LABEL,
} from '@/lib/api';

interface BillDetail {
  id: string;
  status: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  payments: Array<{
    id: string;
    method: string;
    amountCents: number;
    paidAt: string;
  }>;
  tableSession: {
    id: string;
    guestCount: number;
    diningTable: { id: string; number: string; occupancyStatus: string };
    assignedWaiter: { fullName: string } | null;
  };
}

const STORAGE_KEY = 'sunnix_cashier_session';

export default function CashierPortalPage() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [bills, setBills] = useState<BillDetail[]>([]);
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cardAmount, setCardAmount] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [walletAmount, setWalletAmount] = useState('');
  const [splitCount, setSplitCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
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

  const loadBills = useCallback(async () => {
    if (!session) return;
    try {
      const list = await apiFetch<BillDetail[]>('/bills', {
        token: session.accessToken,
      });
      setBills(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar cuentas');
    }
  }, [session]);

  useEffect(() => {
    loadBills();
  }, [loadBills]);

  useEffect(() => {
    if (!session?.user.branchId) return;
    const socket = createRealtimeSocket();
    const joinAndSync = () => {
      socket.emit('join.cashier', { branchId: session.user.branchId });
      loadBills();
    };
    socket.on('connect', joinAndSync);
    socket.on(SocketEvents.BILL_REQUESTED, loadBills);
    socket.on(SocketEvents.BILL_UPDATED, loadBills);
    socket.on(SocketEvents.TABLE_CLOSED, loadBills);
    socket.on(SocketEvents.ORDER_ACCEPTED, loadBills);
    return () => {
      socket.disconnect();
    };
  }, [session, loadBills]);

  const selectedBill =
    bills.find((b) => b.id === selectedBillId) ?? bills[0] ?? null;

  useEffect(() => {
    if (selectedBill) {
      setSplitCount(Math.max(1, selectedBill.tableSession.guestCount));
    }
  }, [selectedBill?.id, selectedBill?.tableSession.guestCount]);

  const parseArsToCents = (raw: string) => {
    const num = Number(raw.replace(/[^\d.]/g, ''));
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) : 0;
  };

  const incomingCents =
    parseArsToCents(cashAmount) +
    parseArsToCents(cardAmount) +
    parseArsToCents(transferAmount) +
    parseArsToCents(walletAmount);

  const remainingCents = selectedBill
    ? Math.max(0, selectedBill.totalCents - selectedBill.paidCents)
    : 0;
  const projectedRemaining = Math.max(0, remainingCents - incomingCents);

  const submitPayments = async () => {
    if (!session || !selectedBill) return;
    const entries: Array<{ method: PaymentMethod; amountCents: number }> = [];
    if (parseArsToCents(cashAmount) > 0) {
      entries.push({ method: PaymentMethod.CASH, amountCents: parseArsToCents(cashAmount) });
    }
    if (parseArsToCents(cardAmount) > 0) {
      entries.push({
        method: PaymentMethod.CREDIT_CARD,
        amountCents: parseArsToCents(cardAmount),
      });
    }
    if (parseArsToCents(transferAmount) > 0) {
      entries.push({
        method: PaymentMethod.BANK_TRANSFER,
        amountCents: parseArsToCents(transferAmount),
      });
    }
    if (parseArsToCents(walletAmount) > 0) {
      entries.push({
        method: PaymentMethod.DIGITAL_WALLET,
        amountCents: parseArsToCents(walletAmount),
      });
    }
    if (entries.length === 0) return;

    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/bills/${selectedBill.id}/payments`, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({ payments: entries }),
      });
      setCashAmount('');
      setCardAmount('');
      setTransferAmount('');
      setWalletAmount('');
      setFeedback('Pago registrado correctamente.');
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar cobro');
    } finally {
      setBusy(false);
    }
  };

  const closeAndRelease = async (markNeedsCleaning: boolean) => {
    if (!session || !selectedBill) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/bills/${selectedBill.id}/close-table`, {
        method: 'POST',
        token: session.accessToken,
        body: JSON.stringify({ markNeedsCleaning }),
      });
      setFeedback(
        `Mesa ${selectedBill.tableSession.diningTable.number} cerrada y liberada. Sesiones QR anteriores invalidadas.`,
      );
      setSelectedBillId(null);
      await loadBills();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cerrar mesa');
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <StaffLoginCard
        title="05 · Caja y cobros"
        defaultEmail="caja@argento.com"
        onAuthenticated={handleAuth}
      />
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-5 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B36A]">
            05 · Caja y cobros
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

      {bills.length === 0 ? (
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-6 text-sm text-neutral-400">
          No hay cuentas abiertas en este momento.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Bills List */}
          <section className="space-y-2.5 lg:col-span-5">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-400">
              Cuentas activas ({bills.length})
            </h2>
            {bills.map((b) => {
              const active = selectedBill?.id === b.id;
              return (
                <button
                  key={b.id}
                  onClick={() => setSelectedBillId(b.id)}
                  className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                    active
                      ? 'border-[#D8B36A] bg-[#141414]'
                      : 'border-neutral-800 bg-[#111111] hover:border-neutral-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold text-white">
                      Mesa {b.tableSession.diningTable.number}
                    </span>
                    <span className="rounded-full bg-[#D8B36A]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#D8B36A]">
                      {BILL_STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-neutral-400">
                    <span>Total: {formatArs(b.totalCents)}</span>
                    <span>
                      Saldo:{' '}
                      <strong className="text-white">
                        {formatArs(Math.max(0, b.totalCents - b.paidCents))}
                      </strong>
                    </span>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Payment Registration Panel */}
          {selectedBill && (
            <section className="rounded-2xl border border-neutral-800 bg-[#141414] p-6 lg:col-span-7">
              <div className="flex items-start justify-between border-b border-neutral-800 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Registro de cobro
                  </h2>
                  <p className="mt-1 text-xs text-neutral-400">
                    Total de la cuenta
                  </p>
                  <p className="text-3xl font-bold text-white">
                    {formatArs(selectedBill.totalCents)}
                  </p>
                </div>
                <span className="text-sm font-semibold text-neutral-300">
                  Mesa {selectedBill.tableSession.diningTable.number}
                </span>
              </div>

              {/* Equal Split Helper */}
              <div className="mt-4 flex items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/50 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-neutral-300">
                  <span>Dividir en partes iguales:</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={splitCount}
                    onChange={(e) =>
                      setSplitCount(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-14 rounded-lg border border-neutral-700 bg-[#0A0A0A] px-2 py-1 text-center text-xs text-white"
                  />
                  <span>comensales</span>
                </div>
                <span className="text-sm font-bold text-[#D8B36A]">
                  {formatArs(Math.ceil(selectedBill.totalCents / splitCount))} c/u
                </span>
              </div>

              {/* Combined Payment Inputs */}
              {remainingCents > 0 && (
                <div className="mt-5 space-y-3">
                  {[
                    { label: 'Efectivo', val: cashAmount, set: setCashAmount },
                    { label: 'Tarjeta / Posnet', val: cardAmount, set: setCardAmount },
                    { label: 'Transferencia', val: transferAmount, set: setTransferAmount },
                    { label: 'Billetera virtual', val: walletAmount, set: setWalletAmount },
                  ].map((field) => (
                    <div
                      key={field.label}
                      className="flex items-center justify-between gap-4"
                    >
                      <label className="text-sm text-neutral-200">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={field.val}
                        onChange={(e) => field.set(e.target.value)}
                        className="w-40 rounded-full border border-neutral-700 bg-[#0A0A0A] px-4 py-2 text-right text-sm text-white"
                      />
                    </div>
                  ))}

                  <div className="mt-4 space-y-1 border-t border-neutral-800 pt-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Ya cobrado</span>
                      <span className="font-semibold text-white">
                        {formatArs(selectedBill.paidCents)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">A registrar ahora</span>
                      <span className="font-semibold text-white">
                        {formatArs(incomingCents)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Saldo pendiente</span>
                      <span
                        className={`font-bold ${
                          projectedRemaining === 0
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {formatArs(projectedRemaining)}
                      </span>
                    </div>
                  </div>

                  <button
                    disabled={busy || incomingCents <= 0}
                    onClick={submitPayments}
                    className="mt-3 w-full rounded-xl bg-[#D8B36A] py-3 text-sm font-bold text-black disabled:opacity-50"
                  >
                    Registrar cobro
                  </button>
                </div>
              )}

              {/* Recorded Payments List */}
              {selectedBill.payments.length > 0 && (
                <div className="mt-5 border-t border-neutral-800 pt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
                    Pagos registrados
                  </p>
                  <ul className="space-y-1 text-xs text-neutral-300">
                    {selectedBill.payments.map((p) => (
                      <li key={p.id} className="flex justify-between">
                        <span>{PAYMENT_METHOD_LABEL[p.method] ?? p.method}</span>
                        <span className="font-semibold text-white">
                          {formatArs(p.amountCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Close & Release Table (RN-016, RN-017, RN-018) */}
              {remainingCents === 0 && (
                <div className="mt-6 space-y-2 border-t border-neutral-800 pt-4">
                  <p className="text-xs font-medium text-emerald-400">
                    Cuenta cobrada en su totalidad. Confirmá la liberación cuando
                    los comensales se retiren.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      disabled={busy}
                      onClick={() => closeAndRelease(false)}
                      className="rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-black disabled:opacity-50"
                    >
                      Cerrar y liberar mesa
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => closeAndRelease(true)}
                      className="rounded-xl border border-neutral-700 py-2.5 text-xs font-semibold text-neutral-200 disabled:opacity-50"
                    >
                      Cerrar (Pend. limpieza)
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </main>
  );
}
