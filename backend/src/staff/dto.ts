import { IsBoolean, IsIn, IsOptional } from 'class-validator'
import { ROLE_NAMES, type RoleName } from '../auth/roles'

export class UpdateStaffDto {
  @IsOptional()
  @IsIn(ROLE_NAMES)
  role?: RoleName

  @IsOptional()
  @IsBoolean()
  isActive?: boolean
}
