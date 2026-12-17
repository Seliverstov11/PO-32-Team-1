import { Module } from '@nestjs/common'
import { StockModule } from '../stock/stock.module'
import { KitchenController } from './kitchen.controller'
import { KitchenService } from './kitchen.service'

@Module({ imports: [StockModule], controllers: [KitchenController], providers: [KitchenService], exports: [KitchenService] })
export class KitchenModule {}
