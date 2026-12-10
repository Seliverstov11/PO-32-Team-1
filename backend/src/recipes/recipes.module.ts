import { Module } from '@nestjs/common'
import { KitchenModule } from '../kitchen/kitchen.module'
import { RecipesController } from './recipes.controller'
import { RecipesService } from './recipes.service'

@Module({ imports: [KitchenModule], controllers: [RecipesController], providers: [RecipesService] })
export class RecipesModule {}
