import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import { UNITS, type Unit } from './quantity'

const QTY = { maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false }
const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }
const QTY_MAX = 1_000_000
const MONEY_MAX = 10_000_000

export const OPERATION_TYPES = ['receipt', 'adjustment', 'writeoff', 'cooking'] as const
export type OperationType = (typeof OPERATION_TYPES)[number]

export const REQUEST_STATUSES = ['new', 'review', 'approved', 'rejected', 'partial', 'done'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

export class IngredientQuery {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  all?: boolean
}

export class CreateIngredientDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string

  @IsIn(UNITS)
  unit: Unit

  @IsOptional()
  @IsNumber(MONEY)
  @Min(0)
  @Max(MONEY_MAX)
  unitCost?: number

  @IsOptional()
  @IsNumber(QTY)
  @Min(0)
  @Max(QTY_MAX)
  minStock?: number | null
}

export class UpdateIngredientDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string

  @IsOptional()
  @IsIn(UNITS)
  unit?: Unit

  @IsOptional()
  @IsNumber(MONEY)
  @Min(0)
  @Max(MONEY_MAX)
  unitCost?: number

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber(QTY)
  @Min(0)
  @Max(QTY_MAX)
  minStock?: number | null

  @IsOptional()
  @IsBoolean()
  active?: boolean
}

export class ReceiptItemDto {
  @IsUUID()
  ingredientId: string

  @IsNumber(QTY)
  @Min(0.001)
  @Max(QTY_MAX)
  quantity: number

  @IsNumber(MONEY)
  @Min(0)
  @Max(MONEY_MAX)
  unitCost: number

  @IsOptional()
  @IsUUID()
  requestItemId?: string
}

export class ReceiptDto {
  @IsOptional()
  @IsUUID()
  requestId?: string

  @IsOptional()
  @IsString()
  @MaxLength(300)
  comment?: string

  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  items: ReceiptItemDto[]
}

export class AdjustmentItemDto {
  @IsUUID()
  ingredientId: string

  @IsNumber(QTY)
  @Min(0)
  @Max(QTY_MAX)
  actual: number
}

export class AdjustmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  reason: string

  @ValidateNested({ each: true })
  @Type(() => AdjustmentItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  items: AdjustmentItemDto[]
}

export class WriteoffItemDto {
  @IsUUID()
  ingredientId: string

  @IsNumber(QTY)
  @Min(0.001)
  @Max(QTY_MAX)
  quantity: number
}

export class WriteoffDto {
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  reason: string

  @ValidateNested({ each: true })
  @Type(() => WriteoffItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  items: WriteoffItemDto[]
}

export class OperationsQuery {
  @IsOptional()
  @IsUUID()
  ingredientId?: string

  @IsOptional()
  @IsIn(OPERATION_TYPES)
  type?: OperationType

  @IsOptional()
  @IsUUID()
  requestId?: string

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number

  @IsOptional()
  @IsString()
  @MaxLength(40)
  before?: string
}

export class CheckDto {
  @IsUUID()
  dishId: string

  @IsInt()
  @Min(1)
  @Max(1000)
  portions: number
}

export class SupplyItemDto {
  @IsOptional()
  @IsUUID()
  ingredientId?: string

  @ValidateIf((o: SupplyItemDto) => !o.ingredientId)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string

  @ValidateIf((o: SupplyItemDto) => !o.ingredientId)
  @IsIn(UNITS)
  unit?: Unit

  @IsNumber(QTY)
  @Min(0.001)
  @Max(QTY_MAX)
  quantity: number
}

export class CreateSupplyRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string

  @ValidateNested({ each: true })
  @Type(() => SupplyItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items: SupplyItemDto[]
}

export class SupplyStatusDto {
  @IsIn(['review', 'approved', 'rejected', 'done'])
  status: Extract<RequestStatus, 'review' | 'approved' | 'rejected' | 'done'>

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string
}

export class SupplyListQuery {
  @IsOptional()
  @IsIn(REQUEST_STATUSES)
  status?: RequestStatus

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  mine?: boolean

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number
}
