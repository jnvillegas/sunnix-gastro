import { io, Socket } from 'socket.io-client';

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const WS_BASE =
  process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';
export const MENU_BASE =
  process.env.NEXT_PUBLIC_MENU_URL || 'http://localhost:3001';

export function formatArs(cents: number): string {
  const amount = Math.round(cents / 100);
  return `$${amount.toLocaleString('es-AR')}`;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string; sessionToken?: string } = {},
): Promise<T> {
  const { token, sessionToken, headers, ...rest } = options;
  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string>),
  };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (sessionToken) reqHeaders['x-session-token'] = sessionToken;

  const res = await fetch(`${API_BASE}/api/v1${path}`, {
    ...rest,
    headers: reqHeaders,
    cache: 'no-store',
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg =
      typeof errBody?.message === 'string'
        ? errBody.message
        : Array.isArray(errBody?.message)
          ? errBody.message.join(', ')
          : `HTTP ${res.status}`;
    throw new Error(msg);
  }

  return res.json() as Promise<T>;
}

export function createRealtimeSocket(): Socket {
  return io(WS_BASE, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
  });
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_ACCEPTANCE: 'Pendiente de aceptación',
  CONFIRMED: 'Confirmado',
  REJECTED: 'Rechazado',
  IN_PREPARATION: 'Preparando',
  READY: 'Listo',
  PICKED_UP: 'Retirado',
  DELIVERED: 'Entregado',
  CANCELED: 'Cancelado',
};

export const COMANDA_STATUS_LABEL: Record<string, string> = {
  NEW: 'Nuevo',
  IN_PREPARATION: 'En preparación',
  READY: 'Listo',
  PICKED_UP: 'Retirado',
  DELIVERED: 'Entregado',
  CANCELED: 'Cancelado',
};

export const BILL_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Abierta',
  BILL_REQUESTED: 'Esperando cuenta',
  BILL_PRESENTED: 'Pendiente de cobro',
  PARTIAL_PAYMENT: 'Pago parcial',
  PAID: 'Cobrada',
  CLOSED: 'Cerrada',
};

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  DEBIT_CARD: 'Tarjeta de débito',
  CREDIT_CARD: 'Tarjeta de crédito / Posnet',
  BANK_TRANSFER: 'Transferencia bancaria',
  DIGITAL_WALLET: 'Billetera virtual',
};
