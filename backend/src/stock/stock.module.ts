import { Module } from '@nestjs/common'
import { StockController } from './stock.controller'
import { StockService } from './stock.service'
import { SupplyService } from './supply.service'

@Module({ controllers: [StockController], providers: [StockService, SupplyService], exports: [StockService] })
export class StockModule {}
