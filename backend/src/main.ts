import 'dotenv/config'
import 'reflect-metadata'
import { Logger, ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { corsOrigins } from './common/cors'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.enableCors({ origin: corsOrigins(), allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'] })
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  app.enableShutdownHooks()
  const port = Number(process.env.PORT ?? 3000)
  await app.listen(port)
  Logger.log(`API: http://localhost:${port}`, 'Bootstrap')
  if (process.env.AUTH_DISABLED === 'true' && process.env.NODE_ENV !== 'production') {
    Logger.warn('AUTH_DISABLED: запросы без токена выполняются от тестового менеджера', 'Bootstrap')
  }
}

void bootstrap()
