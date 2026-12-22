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
  createAttentionRequestSchema,
  StaffRole,
  updateAttentionRequestSchema,
} from '@sunnix/shared';
import { AuthUser, CurrentUser } from '../../shared/auth/current-user.decorator';
import { JwtAuthGuard } from '../../shared/auth/jwt-auth.guard';
import { Roles } from '../../shared/auth/roles.decorator';
import { RolesGuard } from '../../shared/auth/roles.guard';
import { AttentionService } from './attention.service';

@Controller()
export class AttentionController {
  constructor(private readonly attentionService: AttentionService) {}

  @Post('public/qr/:qrCode/attention')
  createFromClient(
    @Param('qrCode') qrCode: string,
    @Headers('x-session-token') sessionToken: string | undefined,
    @Body() body: unknown,
  ) {
    if (!sessionToken) {
      throw new BadRequestException('Missing x-session-token header');
    }
    const parsed = createAttentionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.attentionService.createFromClient(
      qrCode,
      sessionToken,
      parsed.data,
    );
  }

  @Get('attention')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  listActive(@CurrentUser() user: AuthUser) {
    return this.attentionService.listActive(user);
  }

  @Patch('attention/:requestId/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(StaffRole.WAITER, StaffRole.SUPERVISOR, StaffRole.ADMIN)
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
  ) {
    const parsed = updateAttentionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.attentionService.updateStatus(user, requestId, parsed.data);
  }
}
