import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common'
import { CurrentUser } from '../auth/current-user.decorator'
import { Roles, STAFF_MANAGE, type AuthUser } from '../auth/roles'
import { UpdateStaffDto } from './dto'
import { StaffService } from './staff.service'

@Controller('staff')
@Roles(...STAFF_MANAGE)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list() {
    return this.staff.list()
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.detail(id)
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStaffDto, @CurrentUser() user: AuthUser) {
    return this.staff.update(id, dto, user)
  }
}
