import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common'
import { CurrentUser } from '../auth/current-user.decorator'
import { KITCHEN_EDIT, KITCHEN_VIEW, MENU_READ, Roles, type AuthUser } from '../auth/roles'
import { AddToMenuDto, AvailabilityDto, RestockDto } from './dto'
import { KitchenService } from './kitchen.service'

@Controller()
export class KitchenController {
  constructor(private readonly kitchen: KitchenService) {}

  @Get('dishes')
  @Roles(...MENU_READ)
  dishes() {
    return this.kitchen.todayMenu()
  }

  @Get('dishes/catalog')
  @Roles(...KITCHEN_EDIT)
  catalog() {
    return this.kitchen.catalog()
  }

  @Get('kitchen/overview')
  @Roles(...KITCHEN_VIEW)
  overview() {
    return this.kitchen.overview()
  }

  @Post('dishes/:id/restock')
  @Roles(...KITCHEN_EDIT)
  restock(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RestockDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.kitchen.restock(id, dto, key, user)
  }

  @Patch('dishes/:id/availability')
  @Roles(...KITCHEN_EDIT)
  availability(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AvailabilityDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.kitchen.setAvailability(id, dto, key, user)
  }

  @Post('menu/today')
  @Roles(...KITCHEN_EDIT)
  addToMenu(@Body() dto: AddToMenuDto, @CurrentUser() user: AuthUser) {
    return this.kitchen.addToMenu(dto, user)
  }
}
