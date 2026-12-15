import 'dotenv/config'
import 'reflect-metadata'
import { Logger, ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NextFunction, Request, Response } from 'express'
import { AppModule } from './app.module'
import { corsOrigins } from './common/cors'

function checkEnv(): void {
  const log = new Logger('Env')
  for (const key of ['DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL']) {
    const value = process.env[key] ?? ''
    if (!value || /PROJECT|PASSWORD|REGION/.test(value)) log.error(`${key} не заполнен в backend/.env`)
  }
}

async function bootstrap() {
  checkEnv()
  const app = await NestFactory.create(AppModule)
  const http = new Logger('HTTP')
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.on('finish', () => {
      if (res.statusCode >= 400) http.warn(`${req.method} ${req.originalUrl} → ${res.statusCode}`)
    })
    next()
  })
  app.enableCors({ origin: corsOrigins(), allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'] })
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  app.enableShutdownHooks()
  const port = Number(process.env.PORT ?? 3000)
  await app.listen(port)
  Logger.log(`API: http://localhost:${port}`, 'Bootstrap')
  if (process.env.AUTH_DISABLED === 'true' && process.env.NODE_ENV !== 'production') {
    Logger.warn('AUTH_DISABLED: запросы без токена выполняются от имени менеджера', 'Bootstrap')
  }
}

void bootstrap()
