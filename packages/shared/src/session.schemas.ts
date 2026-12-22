import { z } from 'zod';

export const openTableSessionSchema = z.object({
  diningTableId: z.string().uuid(),
  guestCount: z.number().int().min(1).max(30).default(2),
});
export type OpenTableSessionInput = z.infer<typeof openTableSessionSchema>;

export const verifySessionPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN must be 4 digits'),
});
export type VerifySessionPinInput = z.infer<typeof verifySessionPinSchema>;
