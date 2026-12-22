import { z } from 'zod';
import { AttentionRequestStatus, PaymentMethod } from './enums';

export const createAttentionRequestSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});
export type CreateAttentionRequestInput = z.infer<
  typeof createAttentionRequestSchema
>;

export const updateAttentionRequestSchema = z.object({
  status: z.enum([
    AttentionRequestStatus.ACKNOWLEDGED,
    AttentionRequestStatus.IN_PROGRESS,
    AttentionRequestStatus.RESOLVED,
    AttentionRequestStatus.CANCELED,
  ]),
});
export type UpdateAttentionRequestInput = z.infer<
  typeof updateAttentionRequestSchema
>;

export const requestBillSchema = z.object({
  acknowledgePendingOrders: z.boolean().default(false),
});
export type RequestBillInput = z.infer<typeof requestBillSchema>;

export const applyDiscountSchema = z.object({
  discountCents: z.number().int().min(0),
  reason: z.string().trim().min(3).max(200),
});
export type ApplyDiscountInput = z.infer<typeof applyDiscountSchema>;

export const paymentEntrySchema = z.object({
  method: z.enum([
    PaymentMethod.CASH,
    PaymentMethod.DEBIT_CARD,
    PaymentMethod.CREDIT_CARD,
    PaymentMethod.BANK_TRANSFER,
    PaymentMethod.DIGITAL_WALLET,
  ]),
  amountCents: z.number().int().positive(),
  reference: z.string().trim().max(120).optional(),
});
export type PaymentEntryInput = z.infer<typeof paymentEntrySchema>;

export const recordPaymentsSchema = z.object({
  payments: z.array(paymentEntrySchema).min(1).max(10),
});
export type RecordPaymentsInput = z.infer<typeof recordPaymentsSchema>;

export const releaseTableSchema = z.object({
  markNeedsCleaning: z.boolean().default(false),
});
export type ReleaseTableInput = z.infer<typeof releaseTableSchema>;
