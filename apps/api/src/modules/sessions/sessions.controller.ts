import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { openTableSessionSchema, StaffRole } from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { SessionsService } from './sessions.service';

@Controller()
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get('public/qr/:qrCode')
  resolveQr(@Param('qrCode') qrCode: string) {
    return this.sessionsService.resolveByQrCode(qrCode);
  }

  @Get('sessions/tables')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    StaffRole.WAITER,
    StaffRole.SUPERVISOR,
    StaffRole.CASHIER,
    StaffRole.ADMIN,
  )
  listTables(@CurrentUser() user: AuthUser) {
    return this.sessionsService.listBranchTables(user);
  }

  @Post('sessions/open')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  openSession(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const parsed = openTableSessionSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.sessionsService.openSession(user, parsed.data);
  }
}
