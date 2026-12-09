import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common'
import type { Response } from 'express'
import { CurrentUser } from '../auth/current-user.decorator'
import { Roles, SALES_CANCEL, SALES_CREATE, SALES_VIEW, type AuthUser } from '../auth/roles'
import { CancelSaleDto, CreateSaleDto, ListSalesQuery } from './dto'
import { SalesService } from './sales.service'

@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  @Roles(...SALES_VIEW)
  list(@Query() query: ListSalesQuery) {
    return this.sales.list(query)
  }

  @Get(':id')
  @Roles(...SALES_VIEW)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.sales.detail(id)
  }

  @Post()
  @Roles(...SALES_CREATE)
  async create(
    @Body() dto: CreateSaleDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { sale, created } = await this.sales.create(dto, key, user)
    res.status(created ? 201 : 200)
    return sale
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(...SALES_CANCEL)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSaleDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sales.cancel(id, dto, key, user)
  }
}
