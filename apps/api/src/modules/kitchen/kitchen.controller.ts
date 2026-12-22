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
  markItemOutOfStockSchema,
  StaffRole,
  updateComandaStatusSchema,
} from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { KitchenService } from './kitchen.service';

@Controller('kitchen')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KitchenController {
  constructor(private readonly kitchenService: KitchenService) {}

  @Get('stations')
  listStations(@CurrentUser() user: AuthUser) {
    return this.kitchenService.listStations(user);
  }

  @Get('stations/:stationId/comandas')
  @Roles(
    StaffRole.KITCHEN,
    StaffRole.BAR,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  listStationComandas(
    @CurrentUser() user: AuthUser,
    @Param('stationId') stationId: string,
  ) {
    return this.kitchenService.listStationComandas(user, stationId);
  }

  @Patch('comandas/:comandaId/status')
  @Roles(
    StaffRole.KITCHEN,
    StaffRole.BAR,
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  updateComandaStatus(
    @CurrentUser() user: AuthUser,
    @Param('comandaId') comandaId: string,
    @Body() body: unknown,
  ) {
    const parsed = updateComandaStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.kitchenService.updateComandaStatus(user, comandaId, parsed.data);
  }

  @Post('order-items/:orderItemId/out-of-stock')
  @Roles(
    StaffRole.KITCHEN,
    StaffRole.BAR,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  markItemOutOfStock(
    @CurrentUser() user: AuthUser,
    @Param('orderItemId') orderItemId: string,
    @Body() body: unknown,
  ) {
    const parsed = markItemOutOfStockSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.kitchenService.markOrderItemOutOfStock(
      user,
      orderItemId,
      parsed.data,
    );
  }
}
