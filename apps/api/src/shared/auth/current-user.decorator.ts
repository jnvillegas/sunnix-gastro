import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { StaffRole } from '@sunnix/shared';

export interface AuthUser {
  sub: string;
  email: string;
  fullName: string;
  role: StaffRole;
  organizationId: string;
  branchId: string | null;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
    return request.user;
  },
);
