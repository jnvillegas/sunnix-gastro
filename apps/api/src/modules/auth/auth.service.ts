import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { KdsPinLoginInput, LoginInput, StaffRole } from '@sunnix/shared';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { AuthUser } from '../../shared/auth/current-user.decorator';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async login(input: LoginInput) {
    const user = await this.prisma.withAuthLookup((tx) =>
      tx.staffUser.findUnique({
        where: { email: input.email.toLowerCase() },
      }),
    );

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.issueTokenPair({
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role as StaffRole,
      organizationId: user.organizationId,
      branchId: user.branchId,
    });
  }

  async kdsPinLogin(input: KdsPinLoginInput) {
    const candidates = await this.prisma.withAuthLookup((tx) =>
      tx.staffUser.findMany({
        where: {
          branchId: input.branchId,
          isActive: true,
          kdsPinHash: { not: null },
        },
      }),
    );

    for (const candidate of candidates) {
      if (candidate.kdsPinHash && (await bcrypt.compare(input.pin, candidate.kdsPinHash))) {
        return this.issueTokenPair({
          sub: candidate.id,
          email: candidate.email,
          fullName: candidate.fullName,
          role: candidate.role as StaffRole,
          organizationId: candidate.organizationId,
          branchId: candidate.branchId,
        });
      }
    }

    throw new UnauthorizedException('Invalid KDS PIN');
  }

  async refresh(refreshToken: string) {
    const tokenHash = this.hashToken(refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { staffUser: true },
    });

    if (
      !existing ||
      existing.revokedAt !== null ||
      existing.expiresAt < new Date() ||
      !existing.staffUser.isActive
    ) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Rotate refresh token
    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    const user = existing.staffUser;
    return this.issueTokenPair({
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role as StaffRole,
      organizationId: user.organizationId,
      branchId: user.branchId,
    });
  }

  private async issueTokenPair(payload: AuthUser) {
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: this.configService.get<string>(
        'JWT_ACCESS_EXPIRES_IN',
        '15m',
      ) as JwtSignOptions['expiresIn'],
    });

    const rawRefreshToken = randomBytes(48).toString('hex');
    const tokenHash = this.hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        staffUserId: payload.sub,
        tokenHash,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: payload,
    };
  }

  private hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
