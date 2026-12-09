import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { DecimalComaPipe } from './common/decimal-coma.pipe';
import { MayusculasPipe } from './common/mayusculas.pipe';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);
  // Cargas de archivos (Excel/PDF en base64) de los módulos administrativos.
  app.useBodyParser('json', { limit: '20mb' });

  app.setGlobalPrefix('api');

  // Validación estricta en todos los endpoints (capa 1 de 3: DTO).
  // Antes de validar, los decimales con coma ("12,5") pasan a punto ("12.5").
  // Después de validar, el texto libre pasa a MAYÚSCULA.
  app.useGlobalPipes(
    new DecimalComaPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
    new MayusculasPipe(),
  );

  // CORS_ORIGIN: lista separada por comas de orígenes permitidos. Si no se define, se acepta
  // cualquier origen (útil en desarrollo; en producción conviene fijarlo al dominio de la web).
  const corsOrigin = config
    .get<string>('CORS_ORIGIN')
    ?.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({
    origin: corsOrigin?.length ? corsOrigin : true,
    credentials: true,
  });

  // 3002 por defecto (PLANTA usa 3000 y SIGPRO Operativo 3001) para poder correr los tres a la vez.
  const port = config.get<number>('API_PORT') ?? 3002;
  await app.listen(port);
  console.log(`API escuchando en http://localhost:${port}/api`);
}

void bootstrap();
