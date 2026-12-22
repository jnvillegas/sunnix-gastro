export const SocketRooms = {
  branchSupervisor: (branchId: string) => `branch:${branchId}:supervisor`,
  branchWaiter: (branchId: string, userId: string) =>
    `branch:${branchId}:waiter:${userId}`,
  branchStation: (branchId: string, stationId: string) =>
    `branch:${branchId}:station:${stationId}`,
  branchCashier: (branchId: string) => `branch:${branchId}:cashier`,
  tableSession: (sessionId: string) => `session:${sessionId}`,
} as const;

export const SocketEvents = {
  TABLE_OPENED: 'table.opened',
  TABLE_CLOSED: 'table.closed',
  TABLE_REASSIGNED: 'table.reassigned',
  ORDER_SUBMITTED: 'order.submitted',
  ORDER_ACCEPTED: 'order.accepted',
  ORDER_REJECTED: 'order.rejected',
  COMANDA_CREATED: 'comanda.created',
  COMANDA_STATUS_CHANGED: 'comanda.status_changed',
  PRODUCT_AVAILABILITY_CHANGED: 'product.availability_changed',
  ITEM_OUT_OF_STOCK: 'item.out_of_stock',
  ATTENTION_REQUESTED: 'attention.requested',
  ATTENTION_UPDATED: 'attention.updated',
  BILL_REQUESTED: 'bill.requested',
  BILL_UPDATED: 'bill.updated',
  SLA_ALERT_TRIGGERED: 'sla.alert_triggered',
} as const;
export type SocketEventName = (typeof SocketEvents)[keyof typeof SocketEvents];
