import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );

  const corsOrigins = (
    process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`Sunnix Gastro API listening on http://localhost:${port}/api/v1`, 'Bootstrap');
}

bootstrap();
