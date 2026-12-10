import { IsBoolean, IsDateString, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator'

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

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  stock?: number

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string
}

export class MenuDateQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string
}
