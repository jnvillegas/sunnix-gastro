import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  createProductSchema,
  createStaffUserSchema,
  createTableSchema,
  StaffRole,
  updateProductPriceSchema,
  updateSlaConfigSchema,
} from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(StaffRole.ADMIN, StaffRole.SUPERVISOR)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('bootstrap')
  getBootstrap(@CurrentUser() user: AuthUser) {
    return this.adminService.getBootstrap(user);
  }

  @Post('products')
  @Roles(StaffRole.ADMIN)
  createProduct(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = createProductSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.adminService.createProduct(user, parsed.data);
  }

  @Patch('products/:productId')
  @Roles(StaffRole.ADMIN)
  updateProduct(
    @CurrentUser() user: AuthUser,
    @Param('productId') productId: string,
    @Body() body: unknown,
  ) {
    const parsed = updateProductPriceSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.adminService.updateProduct(user, productId, parsed.data);
  }

  @Post('tables')
  @Roles(StaffRole.ADMIN)
  createTable(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = createTableSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.adminService.createTable(user, parsed.data);
  }

  @Post('staff')
  @Roles(StaffRole.ADMIN)
  createStaff(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = createStaffUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.adminService.createStaffUser(user, parsed.data);
  }

  @Patch('sla-config')
  @Roles(StaffRole.ADMIN, StaffRole.SUPERVISOR)
  updateSlaConfig(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = updateSlaConfigSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.adminService.updateSlaConfig(user, parsed.data);
  }
}
