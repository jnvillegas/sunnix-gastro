import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const kdsPinLoginSchema = z.object({
  branchId: z.string().uuid(),
  stationId: z.string().uuid(),
  pin: z.string().regex(/^\d{4}$/, 'PIN must be 4 digits'),
});
export type KdsPinLoginInput = z.infer<typeof kdsPinLoginSchema>;
