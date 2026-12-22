export const StaffRole = {
  ADMIN: 'ADMIN',
  SUPERVISOR: 'SUPERVISOR',
  WAITER: 'WAITER',
  KITCHEN: 'KITCHEN',
  BAR: 'BAR',
  CASHIER: 'CASHIER',
} as const;
export type StaffRole = (typeof StaffRole)[keyof typeof StaffRole];

export const StationType = {
  KITCHEN: 'KITCHEN',
  BAR: 'BAR',
  GRILL: 'GRILL',
  PASTRY: 'PASTRY',
  OTHER: 'OTHER',
} as const;
export type StationType = (typeof StationType)[keyof typeof StationType];

/** 8.1 Table occupancy states */
export const TableOccupancyStatus = {
  FREE: 'FREE',
  OCCUPIED: 'OCCUPIED',
  NEEDS_CLEANING: 'NEEDS_CLEANING',
} as const;
export type TableOccupancyStatus =
  (typeof TableOccupancyStatus)[keyof typeof TableOccupancyStatus];

export const TableSessionStatus = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
} as const;
export type TableSessionStatus =
  (typeof TableSessionStatus)[keyof typeof TableSessionStatus];

/** 8.2 Order states */
export const OrderStatus = {
  PENDING_ACCEPTANCE: 'PENDING_ACCEPTANCE',
  CONFIRMED: 'CONFIRMED',
  REJECTED: 'REJECTED',
  IN_PREPARATION: 'IN_PREPARATION',
  READY: 'READY',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELED: 'CANCELED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const OrderSource = {
  CLIENT_QR: 'CLIENT_QR',
  WAITER_MANUAL: 'WAITER_MANUAL',
  REPLACEMENT: 'REPLACEMENT',
} as const;
export type OrderSource = (typeof OrderSource)[keyof typeof OrderSource];

/** 5.9 Comanda / item preparation states */
export const ComandaStatus = {
  NEW: 'NEW',
  IN_PREPARATION: 'IN_PREPARATION',
  READY: 'READY',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELED: 'CANCELED',
} as const;
export type ComandaStatus = (typeof ComandaStatus)[keyof typeof ComandaStatus];

/** 8.3 Attention request states */
export const AttentionRequestStatus = {
  PENDING: 'PENDING',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  CANCELED: 'CANCELED',
} as const;
export type AttentionRequestStatus =
  (typeof AttentionRequestStatus)[keyof typeof AttentionRequestStatus];

/** 8.4 Bill states */
export const BillStatus = {
  OPEN: 'OPEN',
  BILL_REQUESTED: 'BILL_REQUESTED',
  BILL_PRESENTED: 'BILL_PRESENTED',
  PARTIAL_PAYMENT: 'PARTIAL_PAYMENT',
  PAID: 'PAID',
  CLOSED: 'CLOSED',
} as const;
export type BillStatus = (typeof BillStatus)[keyof typeof BillStatus];

export const PaymentMethod = {
  CASH: 'CASH',
  DEBIT_CARD: 'DEBIT_CARD',
  CREDIT_CARD: 'CREDIT_CARD',
  BANK_TRANSFER: 'BANK_TRANSFER',
  DIGITAL_WALLET: 'DIGITAL_WALLET',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];
