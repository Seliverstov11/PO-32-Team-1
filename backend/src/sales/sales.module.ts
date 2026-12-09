import { Module } from '@nestjs/common'
import { KitchenModule } from '../kitchen/kitchen.module'
import { SalesController } from './sales.controller'
import { SalesService } from './sales.service'

@Module({ imports: [KitchenModule], controllers: [SalesController], providers: [SalesService] })
export class SalesModule {}
