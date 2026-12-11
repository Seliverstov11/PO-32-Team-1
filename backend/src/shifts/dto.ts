import { Type } from 'class-transformer'
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator'

export const MOVEMENT_TYPES = ['deposit', 'withdrawal'] as const
export type MovementType = (typeof MOVEMENT_TYPES)[number]

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }
const MONEY_MAX = 100_000_000

export class OpenShiftDto {
  @IsNumber(MONEY)
  @Min(0)
  @Max(MONEY_MAX)
  openingCash: number
}

export class CashMovementDto {
  @IsIn(MOVEMENT_TYPES)
  type: MovementType

  @IsNumber(MONEY)
  @Min(0.01)
  @Max(MONEY_MAX)
  amount: number

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  reason: string
}

export class CloseShiftDto {
  @IsNumber(MONEY)
  @Min(0)
  @Max(MONEY_MAX)
  countedCash: number

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string
}

export class ShiftHistoryQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number
}
