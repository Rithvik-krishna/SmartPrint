import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const jwtSecret = process.env.JWT_SECRET;
  const docSecret = process.env.DOCUMENT_SIGNING_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET env variable is required and must be at least 32 characters long.');
  }
  if (!docSecret || docSecret.length < 32) {
    throw new Error('DOCUMENT_SIGNING_SECRET env variable is required and must be at least 32 characters long.');
  }

  const app = await NestFactory.create(AppModule, { rawBody: true });

  const allowedOrigins = Array.from(
    new Set(
      [
        process.env.APP_BASE_URL,
        process.env.WEB_URL,
        ...(process.env.CORS_ORIGINS?.split(',') ?? []),
        'http://localhost:3000',
      ]
        .filter((v): v is string => Boolean(v?.trim()))
        .map((v) => v.trim().replace(/\/+$/, '')),
    ),
  );

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const port = process.env.PORT || process.env.API_PORT || 4000;
  await app.listen(port);
  console.log(`SmartPrint API listening on http://localhost:${port}`);
}

bootstrap();
