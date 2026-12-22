import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  createClientOrderSchema,
  createManualOrderSchema,
  rejectOrderSchema,
  StaffRole,
} from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { OrdersService } from './orders.service';

@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('public/qr/:qrCode/orders')
  submitClientOrder(
    @Param('qrCode') qrCode: string,
    @Headers('x-session-token') sessionToken: string | undefined,
    @Body() body: unknown,
  ) {
    if (!sessionToken) {
      throw new BadRequestException('Missing x-session-token header');
    }
    const parsed = createClientOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.ordersService.submitClientOrder(qrCode, sessionToken, parsed.data);
  }

  @Get('orders')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.CASHIER,
    StaffRole.ADMIN,
  )
  listOrders(@CurrentUser() user: AuthUser) {
    return this.ordersService.listBranchOrders(user);
  }

  @Post('orders/manual')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  createManualOrder(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = createManualOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.ordersService.createManualOrder(user, parsed.data);
  }

  @Post('orders/:orderId/accept')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  acceptOrder(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string) {
    return this.ordersService.acceptOrder(user, orderId);
  }

  @Post('orders/:orderId/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  rejectOrder(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ) {
    const parsed = rejectOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.ordersService.rejectOrder(user, orderId, parsed.data.reason);
  }
}
