import { z } from 'zod';
import { ComandaStatus } from './enums';

export const orderItemInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50),
  notes: z.string().trim().max(300).optional(),
  replacesOrderItemId: z.string().uuid().optional(),
});
export type OrderItemInput = z.infer<typeof orderItemInputSchema>;

export const createClientOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(120),
  sessionPin: z.string().regex(/^\d{4}$/).optional(),
  items: z.array(orderItemInputSchema).min(1).max(50),
});
export type CreateClientOrderInput = z.infer<typeof createClientOrderSchema>;

export const createManualOrderSchema = z.object({
  tableSessionId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(120),
  items: z.array(orderItemInputSchema).min(1).max(50),
});
export type CreateManualOrderInput = z.infer<typeof createManualOrderSchema>;

export const rejectOrderSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
export type RejectOrderInput = z.infer<typeof rejectOrderSchema>;

export const updateComandaStatusSchema = z.object({
  status: z.enum([
    ComandaStatus.IN_PREPARATION,
    ComandaStatus.READY,
    ComandaStatus.PICKED_UP,
    ComandaStatus.DELIVERED,
    ComandaStatus.CANCELED,
  ]),
  reason: z.string().trim().max(300).optional(),
});
export type UpdateComandaStatusInput = z.infer<typeof updateComandaStatusSchema>;

export const markItemOutOfStockSchema = z.object({
  reason: z.string().trim().min(2).max(300).default('Producto agotado en cocina/barra'),
  markProductUnavailable: z.boolean().default(true),
});
export type MarkItemOutOfStockInput = z.infer<typeof markItemOutOfStockSchema>;

export const toggleProductAvailabilitySchema = z.object({
  isAvailable: z.boolean(),
});
export type ToggleProductAvailabilityInput = z.infer<
  typeof toggleProductAvailabilitySchema
>;
