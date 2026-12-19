import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { attachVoiceMediaStreamServer } from './voice/voice-realtime.bridge';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');

  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim());

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  attachVoiceMediaStreamServer(app);

  const port = Number(process.env.API_PORT || '3000');
  await app.listen(port, '0.0.0.0');
  console.log(`Destraba API corriendo en http://0.0.0.0:${port}/api/v1`);
}

bootstrap();
