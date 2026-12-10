import { Controller, Get, Module } from '@nestjs/common'
import { AuthModule } from './auth/auth.module'
import { Public } from './auth/roles'
import { KitchenModule } from './kitchen/kitchen.module'
import { PrismaModule } from './prisma/prisma.module'
import { RealtimeModule } from './realtime/realtime.module'
import { RecipesModule } from './recipes/recipes.module'
import { ReportsModule } from './reports/reports.module'
import { SalesModule } from './sales/sales.module'
import { SettingsModule } from './settings/settings.module'

@Controller('health')
class HealthController {
  @Get()
  @Public()
  health() {
    return { status: 'ok' }
  }
}

@Module({
  imports: [PrismaModule, AuthModule, SettingsModule, RealtimeModule, KitchenModule, SalesModule, RecipesModule, ReportsModule],
  controllers: [HealthController],
})
export class AppModule {}
