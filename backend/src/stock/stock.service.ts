import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { isUUID } from 'class-validator'
import { randomUUID } from 'node:crypto'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type {
  AdjustmentDto,
  CheckDto,
  CreateIngredientDto,
  IngredientQuery,
  OperationsQuery,
  OperationType,
  ReceiptDto,
  UpdateIngredientDto,
  WriteoffDto,
} from './dto'
import {
  averageCost,
  BASE_UNIT,
  dec,
  money2,
  num,
  qty3,
  requiredStock,
  UNIT_TITLE,
  ZERO,
  type Dec,
  type Unit,
} from './quantity'

type Tx = Prisma.TransactionClient
type IngredientRow = Prisma.IngredientGetPayload<object>

export interface IngredientView {
  id: string
  name: string
  unit: Unit
  unitTitle: string
  baseUnit: string
  unitCost: number
  stock: number
  minStock: number | null
  low: boolean
  out: boolean
  active: boolean
  usedInCards: number
  updatedAt: string
}

export interface MovementView {
  id: string
  ingredientId: string
  name: string
  unit: Unit
  quantity: number
  balanceAfter: number
  unitCost: number | null
  requestItemId: string | null
}

export interface OperationView {
  id: string
  idempotencyKey: string
  type: OperationType
  reason: string | null
  by: string | null
  requestId: string | null
  requestNumber: number | null
  kitchenOperationId: string | null
  dishId: string | null
  dishName: string | null
  portions: number | null
  createdAt: string
  movements: MovementView[]
}

export interface Shortage {
  ingredientId: string
  name: string
  unit: Unit
  need: number
  stock: number
  missing: number
}

export interface CheckView {
  dishId: string
  name: string
  portions: number
  ok: boolean
  hasCard: boolean
  stockLines: number
  manualLines: string[]
  lines: (Omit<Shortage, 'missing'> & { missing: number })[]
  shortages: Shortage[]
}

const OP_INCLUDE = {
  profile: { select: { fullName: true } },
  request: { select: { number: true } },
  kitchenOperation: { select: { dishId: true, amount: true, dish: { select: { name: true } } } },
  movements: { include: { ingredient: { select: { name: true, unit: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.StockOperationInclude

type OpRow = Prisma.StockOperationGetPayload<{ include: typeof OP_INCLUDE }>

interface Change {
  ingredientId: string
  delta: Dec
  unitCost?: Dec
  newCost?: Dec
  requestItemId?: string
}

const PAGE = 30

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

function fmt(v: Dec, unit: Unit): string {
  return `${v.toNumber().toLocaleString('ru-RU', { maximumFractionDigits: 3 })} ${UNIT_TITLE[unit]}`
}

@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  key(header: string | undefined): string {
    const key = header ?? randomUUID()
    if (!isUUID(key)) throw new BadRequestException('Idempotency-Key должен быть UUID')
    return key
  }

  view(r: IngredientRow, usedInCards = 0): IngredientView {
    const min = r.minStock
    return {
      id: r.id,
      name: r.name,
      unit: r.unit as Unit,
      unitTitle: UNIT_TITLE[r.unit as Unit],
      baseUnit: BASE_UNIT[r.unit as Unit],
      unitCost: r.unitCost.toNumber(),
      stock: r.stock.toNumber(),
      minStock: num(min),
      low: min !== null ? r.stock.lte(min) : false,
      out: r.stock.lte(0),
      active: r.isActive,
      usedInCards,
      updatedAt: r.updatedAt.toISOString(),
    }
  }

  private async views(ids: string[]): Promise<IngredientView[]> {
    const rows = await this.prisma.ingredient.findMany({
      where: { id: { in: ids } },
      include: { _count: { select: { items: true } } },
      orderBy: { name: 'asc' },
    })
    return rows.map((r) => this.view(r, r._count.items))
  }

  async broadcast(ids: string[]): Promise<void> {
    if (!ids.length) return
    try {
      const items = await this.views([...new Set(ids)])
      this.realtime.emit('stock:changed', { items })
      const low = items.filter((i) => i.active && (i.low || i.out))
      if (low.length) this.realtime.emit('stock:low', { items: low })
    } catch (e) {
      this.logger.warn(`stock:changed: ${String(e)}`)
    }
  }

  async list(q: IngredientQuery): Promise<IngredientView[]> {
    const search = q.q?.trim()
    const rows = await this.prisma.ingredient.findMany({
      where: {
        ...(q.all ? {} : { isActive: true }),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      include: { _count: { select: { items: true } } },
      orderBy: { name: 'asc' },
    })
    return rows.map((r) => this.view(r, r._count.items))
  }

  async one(id: string): Promise<IngredientView> {
    const [view] = await this.views([id])
    if (!view) throw new NotFoundException('Ингредиент не найден')
    return view
  }

  private async assertFreeName(name: string, exceptId?: string): Promise<void> {
    const dup = await this.prisma.ingredient.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    })
    if (dup) throw new ConflictException(`Ингредиент «${dup.name}» уже есть на складе`)
  }

  async create(dto: CreateIngredientDto): Promise<IngredientView> {
    const name = normalizeName(dto.name)
    await this.assertFreeName(name)
    try {
      const row = await this.prisma.ingredient.create({
        data: {
          name,
          unit: dto.unit,
          unitCost: money2(dto.unitCost ?? 0),
          minStock: dto.minStock === undefined || dto.minStock === null ? null : qty3(dto.minStock),
        },
      })
      await this.broadcast([row.id])
      return this.one(row.id)
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException(`Ингредиент «${name}» уже есть на складе`)
      throw e
    }
  }

  async update(id: string, dto: UpdateIngredientDto): Promise<IngredientView> {
    const row = await this.prisma.ingredient.findUnique({
      where: { id },
      include: { _count: { select: { items: true, movements: true } } },
    })
    if (!row) throw new NotFoundException('Ингредиент не найден')
    const data: Prisma.IngredientUpdateInput = {}
    if (dto.name !== undefined) {
      const name = normalizeName(dto.name)
      if (name !== row.name) {
        await this.assertFreeName(name, id)
        data.name = name
      }
    }
    if (dto.unit !== undefined && dto.unit !== row.unit) {
      if (!row.stock.isZero() || row._count.items || row._count.movements) {
        throw new ConflictException('Единицу можно сменить только у ингредиента без остатка, истории и техкарт')
      }
      data.unit = dto.unit
    }
    if (dto.unitCost !== undefined) data.unitCost = money2(dto.unitCost)
    if (dto.minStock !== undefined) data.minStock = dto.minStock === null ? null : qty3(dto.minStock)
    if (dto.active !== undefined) data.isActive = dto.active
    try {
      await this.prisma.ingredient.update({ where: { id }, data })
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException('Ингредиент с таким названием уже есть')
      throw e
    }
    await this.broadcast([id])
    return this.one(id)
  }

  private toOperation(o: OpRow): OperationView {
    return {
      id: o.id,
      idempotencyKey: o.idempotencyKey,
      type: o.type as OperationType,
      reason: o.reason,
      by: o.profile?.fullName ?? null,
      requestId: o.requestId,
      requestNumber: o.request?.number ?? null,
      kitchenOperationId: o.kitchenOperationId,
      dishId: o.kitchenOperation?.dishId ?? null,
      dishName: o.kitchenOperation?.dish.name ?? null,
      portions: o.kitchenOperation?.amount ?? null,
      createdAt: o.createdAt.toISOString(),
      movements: o.movements.map((m) => ({
        id: m.id,
        ingredientId: m.ingredientId,
        name: m.ingredient.name,
        unit: m.ingredient.unit as Unit,
        quantity: m.quantity.toNumber(),
        balanceAfter: m.balanceAfter.toNumber(),
        unitCost: num(m.unitCost),
        requestItemId: m.requestItemId,
      })),
    }
  }

  async operations(q: OperationsQuery): Promise<{ items: OperationView[]; next: string | null }> {
    const take = q.limit ?? PAGE
    let before: Date | undefined
    if (q.before) {
      before = new Date(q.before)
      if (Number.isNaN(before.getTime())) throw new BadRequestException('Неверный параметр before')
    }
    const rows = await this.prisma.stockOperation.findMany({
      where: {
        ...(q.type ? { type: q.type } : {}),
        ...(q.requestId ? { requestId: q.requestId } : {}),
        ...(q.ingredientId ? { movements: { some: { ingredientId: q.ingredientId } } } : {}),
        ...(before ? { createdAt: { lt: before } } : {}),
      },
      include: OP_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: take + 1,
    })
    const page = rows.slice(0, take)
    return {
      items: page.map((o) => this.toOperation(o)),
      next: rows.length > take ? page[page.length - 1].createdAt.toISOString() : null,
    }
  }

  async operation(idOrKey: string): Promise<OperationView> {
    const o = await this.prisma.stockOperation.findFirst({
      where: { OR: [{ id: idOrKey }, { idempotencyKey: idOrKey }] },
      include: OP_INCLUDE,
    })
    if (!o) throw new NotFoundException('Операция не найдена')
    return this.toOperation(o)
  }

  async lock(tx: Tx, ids: string[]): Promise<Map<string, IngredientRow>> {
    const unique = [...new Set(ids)].sort()
    if (!unique.length) return new Map()
    await tx.$queryRaw`SELECT "id" FROM "ingredients" WHERE "id" = ANY(${unique}::uuid[]) ORDER BY "id" FOR UPDATE`
    const rows = await tx.ingredient.findMany({ where: { id: { in: unique } } })
    const map = new Map(rows.map((r) => [r.id, r]))
    const missing = unique.filter((id) => !map.has(id))
    if (missing.length) throw new NotFoundException(`Ингредиент не найден: ${missing.join(', ')}`)
    return map
  }

  private async apply(
    tx: Tx,
    op: { idempotencyKey: string; type: OperationType; reason?: string | null; requestId?: string; kitchenOperationId?: string },
    changes: Change[],
    rows: Map<string, IngredientRow>,
    user: AuthUser,
  ): Promise<string> {
    const created = await tx.stockOperation.create({
      data: {
        idempotencyKey: op.idempotencyKey,
        type: op.type,
        reason: op.reason ?? null,
        profileId: user.id,
        requestId: op.requestId ?? null,
        kitchenOperationId: op.kitchenOperationId ?? null,
      },
    })
    for (const c of changes) {
      const row = rows.get(c.ingredientId)!
      const balance = row.stock.add(c.delta)
      if (balance.lt(0)) {
        throw new ConflictException(`«${row.name}»: на складе ${fmt(row.stock, row.unit as Unit)}, списать ${fmt(c.delta.neg(), row.unit as Unit)} нельзя`)
      }
      await tx.ingredient.update({
        where: { id: row.id },
        data: { stock: balance, ...(c.newCost ? { unitCost: c.newCost } : {}) },
      })
      await tx.stockMovement.create({
        data: {
          operationId: created.id,
          ingredientId: row.id,
          requestItemId: c.requestItemId ?? null,
          quantity: c.delta,
          balanceAfter: balance,
          unitCost: c.unitCost ?? null,
        },
      })
      rows.set(row.id, { ...row, stock: balance, unitCost: c.newCost ?? row.unitCost })
    }
    return created.id
  }

  private async prior(key: string, type: OperationType): Promise<OperationView | null> {
    const o = await this.prisma.stockOperation.findUnique({ where: { idempotencyKey: key }, include: OP_INCLUDE })
    if (!o) return null
    if (o.type !== type) throw new ConflictException('Idempotency-Key уже использован для другой операции')
    return this.toOperation(o)
  }

  private async run(
    key: string,
    type: OperationType,
    body: (tx: Tx) => Promise<{ ids: string[]; requestId?: string }>,
  ): Promise<OperationView> {
    const prior = await this.prior(key, type)
    if (prior) return prior
    let touched: { ids: string[]; requestId?: string } = { ids: [] }
    try {
      touched = await this.prisma.$transaction(body)
    } catch (e) {
      if (!hasPrismaCode(e, 'P2002')) throw e
      const again = await this.prior(key, type)
      if (again) return again
      throw new ConflictException('Операция уже выполняется, повторите запрос')
    }
    await this.broadcast(touched.ids)
    if (touched.requestId) this.realtime.emit('supply:changed', { id: touched.requestId })
    return this.operation(key)
  }

  async receipt(dto: ReceiptDto, header: string | undefined, user: AuthUser): Promise<OperationView> {
    const key = this.key(header)
    const seen = new Set<string>()
    for (const i of dto.items) {
      const k = i.requestItemId ?? i.ingredientId
      if (seen.has(k)) throw new BadRequestException('Одна позиция указана в приходе дважды')
      seen.add(k)
    }
    if (!dto.requestId && dto.items.some((i) => i.requestItemId)) {
      throw new BadRequestException('requestItemId указывается только вместе с requestId')
    }
    return this.run(key, 'receipt', async (tx) => {
      let request: Prisma.SupplyRequestGetPayload<{ include: { items: true } }> | null = null
      if (dto.requestId) {
        await tx.$queryRaw`SELECT "id" FROM "supply_requests" WHERE "id" = ${dto.requestId}::uuid FOR UPDATE`
        request = await tx.supplyRequest.findUnique({ where: { id: dto.requestId }, include: { items: true } })
        if (!request) throw new NotFoundException('Заявка не найдена')
        if (request.status !== 'approved' && request.status !== 'partial') {
          throw new ConflictException(`Заявка №${request.number} не одобрена — приход по ней не регистрируется`)
        }
      }
      const rows = await this.lock(tx, dto.items.map((i) => i.ingredientId))
      const changes: Change[] = []
      const running = new Map([...rows].map(([id, r]) => [id, { stock: r.stock, cost: r.unitCost }]))
      for (const i of dto.items) {
        const row = rows.get(i.ingredientId)!
        if (!row.isActive) throw new ConflictException(`«${row.name}» скрыт в справочнике`)
        const quantity = qty3(i.quantity)
        const price = money2(i.unitCost)
        const now = running.get(row.id)!
        const newCost = averageCost(now.stock, now.cost, quantity, price)
        running.set(row.id, { stock: now.stock.add(quantity), cost: newCost })
        let requestItemId: string | undefined
        if (i.requestItemId) {
          const item = request!.items.find((x) => x.id === i.requestItemId)
          if (!item) throw new BadRequestException('Позиция не относится к этой заявке')
          if (item.ingredientId && item.ingredientId !== row.id) {
            throw new BadRequestException(`Позиция заявки «${item.name}» связана с другим ингредиентом`)
          }
          if (item.unit !== row.unit) throw new BadRequestException(`«${item.name}»: единица заявки не совпадает со складом`)
          await tx.supplyRequestItem.update({
            where: { id: item.id },
            data: { received: item.received.add(quantity), ingredientId: row.id },
          })
          item.received = item.received.add(quantity)
          requestItemId = item.id
        }
        changes.push({
          ingredientId: row.id,
          delta: quantity,
          unitCost: price,
          newCost,
          requestItemId,
        })
      }
      await this.apply(
        tx,
        { idempotencyKey: key, type: 'receipt', reason: dto.comment?.trim() || null, requestId: request?.id },
        changes,
        rows,
        user,
      )
      if (request) {
        const done = request.items.every((x) => x.received.gte(x.quantity))
        await tx.supplyRequest.update({ where: { id: request.id }, data: { status: done ? 'done' : 'partial' } })
      }
      return { ids: [...rows.keys()], requestId: request?.id }
    })
  }

  async adjust(dto: AdjustmentDto, header: string | undefined, user: AuthUser): Promise<OperationView> {
    const key = this.key(header)
    if (new Set(dto.items.map((i) => i.ingredientId)).size !== dto.items.length) {
      throw new BadRequestException('Ингредиент указан в корректировке дважды')
    }
    return this.run(key, 'adjustment', async (tx) => {
      const rows = await this.lock(tx, dto.items.map((i) => i.ingredientId))
      const changes = dto.items
        .map((i) => ({ ingredientId: i.ingredientId, delta: qty3(i.actual).sub(rows.get(i.ingredientId)!.stock) }))
        .filter((c) => !c.delta.isZero())
      if (!changes.length) throw new BadRequestException('Фактические остатки совпадают с учётными — корректировать нечего')
      await this.apply(tx, { idempotencyKey: key, type: 'adjustment', reason: dto.reason.trim() }, changes, rows, user)
      return { ids: changes.map((c) => c.ingredientId) }
    })
  }

  async writeoff(dto: WriteoffDto, header: string | undefined, user: AuthUser): Promise<OperationView> {
    const key = this.key(header)
    if (new Set(dto.items.map((i) => i.ingredientId)).size !== dto.items.length) {
      throw new BadRequestException('Ингредиент указан в списании дважды')
    }
    return this.run(key, 'writeoff', async (tx) => {
      const rows = await this.lock(tx, dto.items.map((i) => i.ingredientId))
      const changes = dto.items.map((i) => ({ ingredientId: i.ingredientId, delta: qty3(i.quantity).neg() }))
      await this.apply(tx, { idempotencyKey: key, type: 'writeoff', reason: dto.reason.trim() }, changes, rows, user)
      return { ids: changes.map((c) => c.ingredientId) }
    })
  }

  private async needs(db: Tx | PrismaService, dishId: string, portions: number) {
    const dish = await db.dish.findUnique({
      where: { id: dishId },
      include: { techCard: { include: { items: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } } } } },
    })
    if (!dish) throw new NotFoundException('Блюдо не найдено')
    const card = dish.techCard
    const need = new Map<string, Dec>()
    const manual: string[] = []
    for (const i of card?.items ?? []) {
      if (!i.ingredient) {
        manual.push(i.name ?? '')
        continue
      }
      const q = requiredStock(i.quantity, card!.batchPortions, portions, i.ingredient.unit as Unit)
      need.set(i.ingredient.id, (need.get(i.ingredient.id) ?? ZERO).add(q))
    }
    return { dish, hasCard: Boolean(card?.items.length), need, manual }
  }

  private shortages(need: Map<string, Dec>, rows: Map<string, IngredientRow>): CheckView['lines'] {
    return [...need].map(([id, q]) => {
      const r = rows.get(id)!
      const missing = q.gt(r.stock) ? q.sub(r.stock) : ZERO
      return {
        ingredientId: id,
        name: r.name,
        unit: r.unit as Unit,
        need: q.toNumber(),
        stock: r.stock.toNumber(),
        missing: missing.toNumber(),
      }
    })
  }

  async check(dto: CheckDto): Promise<CheckView> {
    const { dish, hasCard, need, manual } = await this.needs(this.prisma, dto.dishId, dto.portions)
    const rows = await this.prisma.ingredient.findMany({ where: { id: { in: [...need.keys()] } } })
    const lines = this.shortages(need, new Map(rows.map((r) => [r.id, r])))
    const shortages = lines.filter((l) => l.missing > 0)
    return {
      dishId: dish.id,
      name: dish.name,
      portions: dto.portions,
      ok: shortages.length === 0,
      hasCard,
      stockLines: need.size,
      manualLines: manual,
      lines,
      shortages,
    }
  }

  async cook(
    tx: Tx,
    dishId: string,
    portions: number,
    kitchenOperationId: string,
    user: AuthUser,
  ): Promise<string[]> {
    const { dish, need } = await this.needs(tx, dishId, portions)
    if (![...need.values()].some((q) => q.gt(0))) return []
    const rows = await this.lock(tx, [...need.keys()])
    const shortages = this.shortages(need, rows).filter((l) => l.missing > 0)
    if (shortages.length) {
      const list = shortages.map((s) => `${s.name} — не хватает ${fmt(dec(s.missing), s.unit)}`).join('; ')
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: `Нельзя отметить ${portions} порц. «${dish.name}»: ${list}`,
        shortages,
      })
    }
    await this.apply(
      tx,
      { idempotencyKey: randomUUID(), type: 'cooking', reason: `Приготовлено ${portions} порц. «${dish.name}»`, kitchenOperationId },
      [...need].filter(([, q]) => q.gt(0)).map(([ingredientId, q]) => ({ ingredientId, delta: q.neg() })),
      rows,
      user,
    )
    return [...need.keys()]
  }
}
