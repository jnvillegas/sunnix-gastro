import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  applyDiscountSchema,
  recordPaymentsSchema,
  releaseTableSchema,
  requestBillSchema,
  StaffRole,
} from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { BillingService } from './billing.service';

@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Post('public/qr/:qrCode/request-bill')
  requestBillFromClient(
    @Param('qrCode') qrCode: string,
    @Headers('x-session-token') sessionToken: string | undefined,
    @Body() body: unknown,
  ) {
    if (!sessionToken) {
      throw new BadRequestException('Missing x-session-token header');
    }
    const parsed = requestBillSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.billingService.requestBillFromClient(
      qrCode,
      sessionToken,
      parsed.data,
    );
  }

  @Get('bills')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.CASHIER,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  listBills(@CurrentUser() user: AuthUser) {
    return this.billingService.listActiveBills(user);
  }

  @Post('bills/:billId/present')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.CASHIER,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  presentBill(@CurrentUser() user: AuthUser, @Param('billId') billId: string) {
    return this.billingService.presentBill(user, billId);
  }

  @Patch('bills/:billId/discount')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.CASHIER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  applyDiscount(
    @CurrentUser() user: AuthUser,
    @Param('billId') billId: string,
    @Body() body: unknown,
  ) {
    const parsed = applyDiscountSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.billingService.applyDiscount(user, billId, parsed.data);
  }

  @Post('bills/:billId/payments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.CASHIER,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  recordPayments(
    @CurrentUser() user: AuthUser,
    @Param('billId') billId: string,
    @Body() body: unknown,
  ) {
    const parsed = recordPaymentsSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.billingService.recordPayments(user, billId, parsed.data);
  }

  @Post('bills/:billId/close-table')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.CASHIER,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  closeTable(
    @CurrentUser() user: AuthUser,
    @Param('billId') billId: string,
    @Body() body: unknown,
  ) {
    const parsed = releaseTableSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.billingService.closeAndReleaseTable(user, billId, parsed.data);
  }

  @Post('sessions/tables/:tableId/mark-free')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.WAITER,
    StaffRole.CASHIER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  markTableFree(
    @CurrentUser() user: AuthUser,
    @Param('tableId') tableId: string,
  ) {
    return this.billingService.markTableFree(user, tableId);
  }
}
