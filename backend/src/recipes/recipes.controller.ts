import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { CurrentUser } from '../auth/current-user.decorator'
import { RECIPES_EDIT, RECIPES_VIEW, Roles, type AuthUser } from '../auth/roles'
import { CreateDishDto, RecipeMenuQuery, TechCardDto } from './dto'
import { RecipesService } from './recipes.service'

@Controller()
export class RecipesController {
  constructor(private readonly recipes: RecipesService) {}

  @Get('recipes/menu')
  @Roles(...RECIPES_VIEW)
  menu(@Query() query: RecipeMenuQuery) {
    return this.recipes.menu(query.date)
  }

  @Get('ingredients')
  @Roles(...RECIPES_VIEW)
  ingredients() {
    return this.recipes.ingredients()
  }

  @Get('categories')
  @Roles(...RECIPES_VIEW)
  categories() {
    return this.recipes.categories()
  }

  @Get('recipes/:dishId')
  @Roles(...RECIPES_VIEW)
  card(@Param('dishId', ParseUUIDPipe) dishId: string) {
    return this.recipes.card(dishId)
  }

  @Put('recipes/:dishId')
  @Roles(...RECIPES_EDIT)
  save(@Param('dishId', ParseUUIDPipe) dishId: string, @Body() dto: TechCardDto, @CurrentUser() user: AuthUser) {
    return this.recipes.save(dishId, dto, user)
  }

  @Post('dishes')
  @Roles(...RECIPES_EDIT)
  createDish(@Body() dto: CreateDishDto, @CurrentUser() user: AuthUser) {
    return this.recipes.createDish(dto, user)
  }
}
