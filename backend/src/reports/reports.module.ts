import { Module } from '@nestjs/common'
import { KitchenModule } from '../kitchen/kitchen.module'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'

@Module({ imports: [KitchenModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
