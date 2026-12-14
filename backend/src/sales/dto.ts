import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

export const PAYMENT_METHODS = ['cash', 'kaspi'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const SALE_FILTERS = ['all', 'cash', 'kaspi'] as const
export type SaleFilter = (typeof SALE_FILTERS)[number]

export class SaleItemDto {
  @IsUUID()
  dishId: string

  @IsInt()
  @Min(1)
  @Max(100)
  quantity: number

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  unitPrice?: number
}

export class CreateSaleDto {
  @IsOptional()
  @IsUUID()
  idempotencyKey?: string

  @IsIn(PAYMENT_METHODS)
  paymentMethod: PaymentMethod

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  receivedAmount?: number

  @ValidateNested({ each: true })
  @Type(() => SaleItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items: SaleItemDto[]

  @IsOptional()
  @IsDateString()
  createdAt?: string

  @IsOptional()
  @IsDateString()
  menuAt?: string
}

export class ListSalesQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string

  @IsOptional()
  @IsIn(SALE_FILTERS)
  method?: SaleFilter

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cursor?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number
}

export class CancelSaleDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string

  @IsOptional()
  @IsDateString()
  createdAt?: string
}
