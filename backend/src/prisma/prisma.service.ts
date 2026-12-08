import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const max = Number(process.env.DB_POOL_MAX) || undefined
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max }),
      transactionOptions: { maxWait: 15_000, timeout: 20_000 },
    })
  }

  async onModuleInit() {
    await this.$connect()
  }

  async onModuleDestroy() {
    await this.$disconnect()
  }
}
