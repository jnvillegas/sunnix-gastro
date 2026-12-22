import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { join } from 'path';
import { PrismaModule } from './shared/prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { SessionsModule } from './modules/sessions/sessions.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { OrdersModule } from './modules/orders/orders.module';
import { KitchenModule } from './modules/kitchen/kitchen.module';
import { AttentionModule } from './modules/service/attention.module';
import { BillingModule } from './modules/billing/billing.module';
import { SupervisorModule } from './modules/supervisor/supervisor.module';
import { AdminModule } from './modules/admin/admin.module';
import { ReportsModule } from './modules/reports/reports.module';
import { HealthController } from './modules/health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [join(process.cwd(), '../../.env'), '.env'],
    }),
    PrismaModule,
    AuthModule,
    RealtimeModule,
    SessionsModule,
    CatalogModule,
    OrdersModule,
    KitchenModule,
    AttentionModule,
    BillingModule,
    SupervisorModule,
    AdminModule,
    ReportsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
