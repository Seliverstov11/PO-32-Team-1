import { IsBoolean, IsDateString, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator'

export class RestockDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  amount?: number

  @IsOptional()
  @IsDateString()
  createdAt?: string
}

export class AvailabilityDto {
  @IsBoolean()
  available: boolean

  @IsOptional()
  @IsDateString()
  createdAt?: string
}

export class AddToMenuDto {
  @IsUUID()
  dishId: string

  @IsInt()
  @Min(0)
  @Max(1000)
  stock: number
}
