import { SetMetadata } from '@nestjs/common';
import { StaffRole } from '@sunnix/shared';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);
