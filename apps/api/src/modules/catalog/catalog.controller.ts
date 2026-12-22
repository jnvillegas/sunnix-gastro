import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { StaffRole, toggleProductAvailabilitySchema } from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { CatalogService } from './catalog.service';

@Controller('catalog')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('menu')
  getMenu(@CurrentUser() user: AuthUser) {
    return this.catalogService.getBranchMenu(user);
  }

  @Patch('products/:productId/availability')
  @Roles(
    StaffRole.KITCHEN,
    StaffRole.BAR,
    StaffRole.SUPERVISOR,
    StaffRole.ADMIN,
  )
  setAvailability(
    @CurrentUser() user: AuthUser,
    @Param('productId') productId: string,
    @Body() body: unknown,
  ) {
    const parsed = toggleProductAvailabilitySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.catalogService.setProductAvailability(
      user,
      productId,
      parsed.data.isAvailable,
    );
  }
}
