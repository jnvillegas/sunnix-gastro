import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { reassignTableWaiterSchema, StaffRole } from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { SupervisorService } from './supervisor.service';

@Controller('supervisor')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(StaffRole.SUPERVISOR, StaffRole.ADMIN)
export class SupervisorController {
  constructor(private readonly supervisorService: SupervisorService) {}

  @Get('overview')
  getOverview(@CurrentUser() user: AuthUser) {
    return this.supervisorService.getOverview(user);
  }

  @Post('tables/:tableId/reassign')
  reassignTable(
    @CurrentUser() user: AuthUser,
    @Param('tableId') tableId: string,
    @Body() body: unknown,
  ) {
    const parsed = reassignTableWaiterSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.supervisorService.reassignTableWaiter(
      user,
      tableId,
      parsed.data.waiterId,
    );
  }
}
