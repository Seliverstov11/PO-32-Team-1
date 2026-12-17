import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'
import { UNITS, type Unit } from '../stock/quantity'

export { UNITS, type Unit }


export class TechCardItemDto {
  @IsOptional()
  @IsUUID()
  ingredientId?: string

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string

  @IsIn(UNITS)
  unit: Unit

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  unitCost?: number | null

  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0.001)
  @Max(1_000_000)
  quantity: number
}

export class TechCardDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5000)
  outputGrams?: number | null

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  batchPortions?: number

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string

  @ValidateNested({ each: true })
  @Type(() => TechCardItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  items: TechCardItemDto[]
}

export class CreateDishDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string

  @IsUUID()
  categoryId: string

  @IsInt()
  @Min(1)
  @Max(100_000)
  price: number

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  menuDate?: string
}

export class RecipeMenuQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string
}
