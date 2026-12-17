import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common'
import type { Response } from 'express'
import { CurrentUser } from '../auth/current-user.decorator'
import {
  Roles,
  STOCK_HISTORY,
  STOCK_MANAGE,
  STOCK_VIEW,
  SUPPLY_CREATE,
  SUPPLY_DECIDE,
  SUPPLY_VIEW,
  type AuthUser,
} from '../auth/roles'
import {
  AdjustmentDto,
  CheckDto,
  CreateIngredientDto,
  CreateSupplyRequestDto,
  IngredientQuery,
  OperationsQuery,
  ReceiptDto,
  SupplyListQuery,
  SupplyStatusDto,
  UpdateIngredientDto,
  WriteoffDto,
} from './dto'
import { StockService } from './stock.service'
import { SupplyService } from './supply.service'

@Controller()
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly supply: SupplyService,
  ) {}

  @Get('ingredients')
  @Roles(...STOCK_VIEW)
  list(@Query() q: IngredientQuery) {
    return this.stock.list(q)
  }

  @Get('ingredients/:id')
  @Roles(...STOCK_VIEW)
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.one(id)
  }

  @Post('ingredients')
  @Roles(...STOCK_MANAGE)
  create(@Body() dto: CreateIngredientDto) {
    return this.stock.create(dto)
  }

  @Patch('ingredients/:id')
  @Roles(...STOCK_MANAGE)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIngredientDto) {
    return this.stock.update(id, dto)
  }

  @Get('stock/operations')
  @Roles(...STOCK_HISTORY)
  operations(@Query() q: OperationsQuery) {
    return this.stock.operations(q)
  }

  @Get('stock/operations/:id')
  @Roles(...STOCK_HISTORY)
  operation(@Param('id', ParseUUIDPipe) id: string) {
    return this.stock.operation(id)
  }

  @Post('stock/receipts')
  @Roles(...STOCK_MANAGE)
  receipt(@Body() dto: ReceiptDto, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: AuthUser) {
    return this.stock.receipt(dto, key, user)
  }

  @Post('stock/adjustments')
  @Roles(...STOCK_MANAGE)
  adjust(@Body() dto: AdjustmentDto, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: AuthUser) {
    return this.stock.adjust(dto, key, user)
  }

  @Post('stock/writeoffs')
  @Roles(...STOCK_MANAGE)
  writeoff(@Body() dto: WriteoffDto, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: AuthUser) {
    return this.stock.writeoff(dto, key, user)
  }

  @Post('stock/check')
  @HttpCode(200)
  @Roles(...STOCK_VIEW)
  check(@Body() dto: CheckDto) {
    return this.stock.check(dto)
  }

  @Get('supply-requests')
  @Roles(...SUPPLY_VIEW)
  requests(@Query() q: SupplyListQuery, @CurrentUser() user: AuthUser) {
    return this.supply.list(q, user)
  }

  @Get('supply-requests/:id')
  @Roles(...SUPPLY_VIEW)
  request(@Param('id', ParseUUIDPipe) id: string) {
    return this.supply.detail(id)
  }

  @Post('supply-requests')
  @Roles(...SUPPLY_CREATE)
  async createRequest(
    @Body() dto: CreateSupplyRequestDto,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { request, created } = await this.supply.create(dto, key, user)
    res.status(created ? 201 : 200)
    return request
  }

  @Patch('supply-requests/:id/status')
  @Roles(...SUPPLY_DECIDE)
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplyStatusDto, @CurrentUser() user: AuthUser) {
    return this.supply.setStatus(id, dto, user)
  }
}
