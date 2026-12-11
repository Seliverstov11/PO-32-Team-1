import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common'
import type { Response } from 'express'
import { CurrentUser } from '../auth/current-user.decorator'
import { Roles, SHIFT_HISTORY, SHIFT_OPERATE, SHIFT_VIEW, type AuthUser } from '../auth/roles'
import { CashMovementDto, CloseShiftDto, OpenShiftDto, ShiftHistoryQuery } from './dto'
import { ShiftsService } from './shifts.service'

@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get('current')
  @Roles(...SHIFT_VIEW)
  current() {
    return this.shifts.current()
  }

  @Get()
  @Roles(...SHIFT_HISTORY)
  history(@Query() q: ShiftHistoryQuery) {
    return this.shifts.history(q.limit)
  }

  @Get(':id')
  @Roles(...SHIFT_HISTORY)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.shifts.detail(id)
  }

  @Post('open')
  @Roles(...SHIFT_OPERATE)
  async open(
    @Body() dto: OpenShiftDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { shift, created } = await this.shifts.open(dto, key, user)
    res.status(created ? 201 : 200)
    return shift
  }

  @Post('current/movements')
  @HttpCode(200)
  @Roles(...SHIFT_OPERATE)
  move(@Body() dto: CashMovementDto, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: AuthUser) {
    return this.shifts.move(dto, key, user)
  }

  @Post('current/close')
  @HttpCode(200)
  @Roles(...SHIFT_OPERATE)
  close(@Body() dto: CloseShiftDto, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: AuthUser) {
    return this.shifts.close(dto, key, user)
  }
}
