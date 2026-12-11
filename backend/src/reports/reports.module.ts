import { Module } from '@nestjs/common'
import { KitchenModule } from '../kitchen/kitchen.module'
import { ShiftsModule } from '../shifts/shifts.module'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'

@Module({ imports: [KitchenModule, ShiftsModule], controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
