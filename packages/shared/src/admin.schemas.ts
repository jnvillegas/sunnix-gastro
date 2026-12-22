import { z } from 'zod';
import { StaffRole } from './enums';

export const reassignTableWaiterSchema = z.object({
  waiterId: z.string().uuid(),
});
export type ReassignTableWaiterInput = z.infer<typeof reassignTableWaiterSchema>;

export const updateSlaConfigSchema = z.object({
  orderAcceptMaxSec: z.number().int().min(30).max(3600).optional(),
  kitchenPrepMaxSec: z.number().int().min(60).max(7200).optional(),
  barPrepMaxSec: z.number().int().min(30).max(3600).optional(),
  pickupMaxSec: z.number().int().min(30).max(1800).optional(),
  attentionCallMaxSec: z.number().int().min(30).max(1800).optional(),
  billDeliveryMaxSec: z.number().int().min(30).max(1800).optional(),
  billPaymentMaxSec: z.number().int().min(60).max(3600).optional(),
});
export type UpdateSlaConfigInput = z.infer<typeof updateSlaConfigSchema>;

export const createProductSchema = z.object({
  categoryId: z.string().uuid(),
  prepStationId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional(),
  priceCents: z.number().int().positive(),
  isAvailable: z.boolean().default(true),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductPriceSchema = z.object({
  priceCents: z.number().int().positive(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  isAvailable: z.boolean().optional(),
});
export type UpdateProductPriceInput = z.infer<typeof updateProductPriceSchema>;

export const createTableSchema = z.object({
  sectorId: z.string().uuid(),
  number: z.string().trim().min(1).max(12),
  capacity: z.number().int().min(1).max(30).default(4),
});
export type CreateTableInput = z.infer<typeof createTableSchema>;

export const createStaffUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum([
    StaffRole.ADMIN,
    StaffRole.SUPERVISOR,
    StaffRole.WAITER,
    StaffRole.KITCHEN,
    StaffRole.BAR,
    StaffRole.CASHIER,
  ]),
  kdsPin: z.string().regex(/^\d{4}$/).optional(),
});
export type CreateStaffUserInput = z.infer<typeof createStaffUserSchema>;
