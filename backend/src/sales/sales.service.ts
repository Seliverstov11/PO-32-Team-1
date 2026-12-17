import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { isUUID } from 'class-validator'
import { randomUUID } from 'node:crypto'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { businessDate, dayRange, formatTime } from '../common/time'
import type { Prisma } from '../generated/prisma/client'
import { KitchenService } from '../kitchen/kitchen.service'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type { CancelSaleDto, CreateSaleDto, ListSalesQuery, PaymentMethod } from './dto'

const PAGE_SIZE = 30
const OFFLINE_GAP_MS = 60_000
const PRICE_LOOKBACK_MS = 7 * 24 * 3_600_000
const PRICE_SLACK_MS = 60_000
const SHIFT_SLACK_MS = 60_000

export type SaleStatus = 'completed' | 'cancelled'

export interface SaleLineView {
  dishId: string | null
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface SaleView {
  id: string
  number: number
  idempotencyKey: string | null
  createdAt: string
  date: string
  time: string
  summary: string
  positions: number
  portions: number
  paymentMethod: PaymentMethod
  total: number
  status: SaleStatus
  sync: 'synced'
  offline: boolean
  cashier: string | null
}

export interface SaleDetailView extends SaleView {
  lines: SaleLineView[]
  subtotal: number
  receivedAmount: number | null
  changeAmount: number
  syncedAt: string
  cancellation: { at: string; by: string | null; reason: string | null } | null
}

export interface SalesPage {
  date: string
  method: 'all' | PaymentMethod
  items: SaleView[]
  counts: { all: number; cash: number; kaspi: number }
  nextCursor: number | null
}

const SALE_INCLUDE = {
  items: { orderBy: { createdAt: 'asc' } },
  cashier: { select: { fullName: true } },
  cancelledBy: { select: { fullName: true } },
} satisfies Prisma.SaleInclude

type SaleRow = Prisma.SaleGetPayload<{ include: typeof SALE_INCLUDE }>

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private lineTotal(i: SaleRow['items'][number]): number {
    return i.lineTotal !== null ? Number(i.lineTotal) : Number(i.unitPrice) * i.quantity
  }

  private toView(s: SaleRow): SaleView {
    return {
      id: s.id,
      number: s.number,
      idempotencyKey: s.idempotencyKey,
      createdAt: s.createdAt.toISOString(),
      date: businessDate(s.createdAt),
      time: formatTime(s.createdAt),
      summary: s.items.map((i) => (i.quantity > 1 ? `${i.dishName} ×${i.quantity}` : i.dishName)).join(', '),
      positions: s.items.length,
      portions: s.items.reduce((n, i) => n + i.quantity, 0),
      paymentMethod: s.paymentMethod as PaymentMethod,
      total: Number(s.totalAmount),
      status: s.status as SaleStatus,
      sync: 'synced',
      offline: s.syncedAt.getTime() - s.createdAt.getTime() > OFFLINE_GAP_MS,
      cashier: s.cashier?.fullName ?? null,
    }
  }

  private toDetail(s: SaleRow): SaleDetailView {
    const lines = s.items.map((i) => ({
      dishId: i.dishId,
      name: i.dishName,
      quantity: i.quantity,
      unitPrice: Number(i.unitPrice),
      lineTotal: this.lineTotal(i),
    }))
    return {
      ...this.toView(s),
      lines,
      subtotal: lines.reduce((n, l) => n + l.lineTotal, 0),
      receivedAmount: s.receivedAmount === null ? null : Number(s.receivedAmount),
      changeAmount: Number(s.changeAmount),
      syncedAt: s.syncedAt.toISOString(),
      cancellation: s.cancelledAt
        ? { at: s.cancelledAt.toISOString(), by: s.cancelledBy?.fullName ?? null, reason: s.cancelReason }
        : null,
    }
  }

  private where(idOrKey: string): Prisma.SaleWhereInput {
    return { OR: [{ id: idOrKey }, { idempotencyKey: idOrKey }] }
  }

  private async find(idOrKey: string): Promise<SaleRow> {
    const sale = await this.prisma.sale.findFirst({ where: this.where(idOrKey), include: SALE_INCLUDE })
    if (!sale) throw new NotFoundException('Чек не найден')
    return sale
  }

  private key(header: string | undefined, body?: string): string {
    if (header && body && header !== body) throw new BadRequestException('Idempotency-Key не совпадает с телом запроса')
    const key = header ?? body ?? randomUUID()
    if (!isUUID(key)) throw new BadRequestException('Idempotency-Key должен быть UUID')
    return key
  }

  private clientTime(createdAt: string | undefined, notBefore?: Date): Date {
    const now = new Date()
    let at = createdAt ? new Date(createdAt) : now
    if (at > now) at = now
    if (notBefore && at < notBefore) at = notBefore
    return at
  }

  async list(q: ListSalesQuery): Promise<SalesPage> {
    const date = q.date ?? businessDate()
    const method = q.method ?? 'all'
    const take = q.limit ?? PAGE_SIZE
    const { start, end } = dayRange(date)
    const day: Prisma.SaleWhereInput = { createdAt: { gte: start, lt: end } }
    const after = q.cursor
      ? await this.prisma.sale.findUnique({ where: { number: q.cursor }, select: { createdAt: true } })
      : null
    if (q.cursor && !after) throw new BadRequestException('Неверный cursor')
    const [rows, groups] = await Promise.all([
      this.prisma.sale.findMany({
        where: {
          ...day,
          ...(method === 'all' ? {} : { paymentMethod: method }),
          ...(after
            ? {
                OR: [
                  { createdAt: { lt: after.createdAt } },
                  { createdAt: after.createdAt, number: { lt: q.cursor } },
                ],
              }
            : {}),
        },
        include: SALE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        take: take + 1,
      }),
      this.prisma.sale.groupBy({ by: ['paymentMethod'], where: day, _count: { _all: true } }),
    ])
    const count = (m: string) => groups.find((g) => g.paymentMethod === m)?._count._all ?? 0
    const page = rows.slice(0, take)
    return {
      date,
      method,
      items: page.map((s) => this.toView(s)),
      counts: { all: groups.reduce((n, g) => n + g._count._all, 0), cash: count('cash'), kaspi: count('kaspi') },
      nextCursor: rows.length > take ? page[page.length - 1].number : null,
    }
  }

  async detail(idOrKey: string): Promise<SaleDetailView> {
    return this.toDetail(await this.find(idOrKey))
  }

  async create(
    dto: CreateSaleDto,
    header: string | undefined,
    user: AuthUser,
  ): Promise<{ sale: SaleDetailView; created: boolean }> {
    const idempotencyKey = this.key(header, dto.idempotencyKey)
    const quantities = new Map<string, number>()
    for (const i of dto.items) quantities.set(i.dishId, (quantities.get(i.dishId) ?? 0) + i.quantity)
    const prior = await this.prisma.sale.findUnique({ where: { idempotencyKey }, include: SALE_INCLUDE })
    if (prior) return { sale: this.toDetail(this.sameSale(prior, dto.paymentMethod, quantities)), created: false }

    const dishes = await this.prisma.dish.findMany({ where: { id: { in: [...quantities.keys()] } } })
    const missing = [...quantities.keys()].filter((id) => !dishes.some((d) => d.id === id))
    if (missing.length) throw new BadRequestException(`Блюдо не найдено: ${missing.join(', ')}`)

    const seen = this.seenPrices(dto)
    let createdAt = this.clientTime(dto.createdAt)
    const allowed = await this.allowedPrices(dishes, dto.menuAt ? new Date(dto.menuAt) : createdAt, createdAt)
    const lines = dishes.map((d) => {
      const quantity = quantities.get(d.id)!
      const current = Math.round(Number(d.price))
      const shown = seen.get(d.id)
      let unitPrice = current
      if (shown !== undefined && shown !== current) {
        if (!allowed.get(d.id)?.has(shown)) {
          throw new BadRequestException(`Цена «${d.name}» в чеке ${shown} ₸ не действовала, сейчас ${current} ₸. Обновите меню`)
        }
        unitPrice = shown
        this.logger.warn(`Продажа ${idempotencyKey}: «${d.name}» по цене кассы ${shown} ₸ (сейчас ${current} ₸)`)
      }
      return { dishId: d.id, dishName: d.name, quantity, unitPrice, lineTotal: unitPrice * quantity }
    })
    const total = lines.reduce((n, l) => n + l.lineTotal, 0)
    let receivedAmount: number | null = null
    let changeAmount = 0
    if (dto.paymentMethod === 'cash') {
      receivedAmount = dto.receivedAmount ?? total
      if (receivedAmount < total) throw new BadRequestException(`Получено меньше итога: ${receivedAmount} < ${total}`)
      changeAmount = receivedAmount - total
    }

    lines.sort((a, b) => a.dishId.localeCompare(b.dishId))
    let created = true
    try {
      await this.prisma.$transaction(async (tx) => {
        const shift = await tx.$queryRaw<{ number: number; opened_at: Date }[]>`
          SELECT "number", "opened_at" FROM "shifts" WHERE "status" = 'open' LIMIT 1 FOR SHARE`
        if (!shift.length) throw new ConflictException('Смена не открыта — продажа невозможна. Откройте смену в «Настройках»')
        const openedAt = shift[0].opened_at
        if (createdAt.getTime() < openedAt.getTime() - SHIFT_SLACK_MS) {
          throw new ConflictException(`Чек пробит до открытия смены #${shift[0].number} — продажа не принята`)
        }
        if (createdAt < openedAt) createdAt = openedAt
        for (const l of lines) {
          const updated = await tx.$executeRaw`UPDATE "dishes" SET "available_quantity" = "available_quantity" - ${l.quantity}
            WHERE "id" = ${l.dishId}::uuid AND "is_available" AND "available_quantity" >= ${l.quantity}`
          if (updated) continue
          const left = await tx.dish.findUnique({ where: { id: l.dishId }, select: { availableQuantity: true, isAvailable: true } })
          const stock = Math.max(0, left?.availableQuantity ?? 0)
          throw new ConflictException(
            !left?.isAvailable || stock === 0
              ? `«${l.dishName}» закончилось — уберите из чека`
              : `«${l.dishName}» осталось ${stock} порц., в чеке ${l.quantity} — уменьшите количество`,
          )
        }
        await tx.sale.create({
          data: {
            idempotencyKey,
            cashierId: user.id,
            paymentMethod: dto.paymentMethod,
            totalAmount: total,
            receivedAmount,
            changeAmount,
            createdAt,
            items: { create: lines.map(({ lineTotal: _, ...item }) => item) },
          },
        })
      })
    } catch (e) {
      if (e instanceof ConflictException) {
        const prior = await this.prisma.sale.findUnique({ where: { idempotencyKey }, include: SALE_INCLUDE })
        if (!prior) throw e
        return { sale: this.toDetail(this.sameSale(prior, dto.paymentMethod, quantities)), created: false }
      }
      if (!hasPrismaCode(e, 'P2002')) {
        this.logger.error(`Продажа ${idempotencyKey} не сохранена: ${e instanceof Error ? e.message : String(e)}`)
        throw e
      }
      created = false
    }

    let sale = await this.find(idempotencyKey)
    if (!created) sale = this.sameSale(sale, dto.paymentMethod, quantities)
    if (created) {
      this.logger.log(`Продажа №${sale.number} сохранена: ${total} ₸, ${lines.length} поз.`)
      this.realtime.emit('sales:new', this.toView(sale))
      this.syncKitchen(lines.map((l) => l.dishId))
    }
    return { sale: this.toDetail(sale), created }
  }

  async cancel(idOrKey: string, dto: CancelSaleDto, header: string | undefined, user: AuthUser): Promise<SaleDetailView> {
    const cancelKey = this.key(header)
    const sale = await this.find(idOrKey)
    if (sale.cancelKey === cancelKey) return this.toDetail(sale)
    if (sale.status === 'cancelled') throw new ConflictException('Чек уже отменён')
    if (user.role === 'cashier') {
      if (sale.cashierId !== user.id) throw new ForbiddenException('Кассир может отменить только свой чек')
      if (businessDate(sale.createdAt) !== businessDate()) {
        throw new ForbiddenException('Чек прошлой смены отменяет заведующая')
      }
    }

    let count = 0
    try {
      ;({ count } = await this.prisma.sale.updateMany({
        where: { id: sale.id, status: 'completed' },
        data: {
          status: 'cancelled',
          cancelledAt: this.clientTime(dto.createdAt, sale.createdAt),
          cancelledById: user.id,
          cancelReason: dto.reason?.trim() || null,
          cancelKey,
        },
      }))
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException('Idempotency-Key уже использован для другого чека')
      throw e
    }

    const fresh = await this.find(sale.id)
    if (!count && fresh.cancelKey !== cancelKey) throw new ConflictException('Чек уже отменён')
    if (count) {
      this.realtime.emit('sales:updated', this.toView(fresh))
      this.syncKitchen(fresh.items.map((i) => i.dishId).filter((id): id is string => id !== null))
    }
    return this.toDetail(fresh)
  }

  private seenPrices(dto: CreateSaleDto): Map<string, number> {
    const seen = new Map<string, number>()
    for (const i of dto.items) {
      if (i.unitPrice === undefined) continue
      const prior = seen.get(i.dishId)
      if (prior !== undefined && prior !== i.unitPrice) {
        throw new BadRequestException('У одного блюда в чеке разные цены')
      }
      seen.set(i.dishId, i.unitPrice)
    }
    return seen
  }

  private async allowedPrices(
    dishes: { id: string }[],
    menuAt: Date,
    createdAt: Date,
  ): Promise<Map<string, Set<number>>> {
    const earliest = Date.now() - PRICE_LOOKBACK_MS
    const from = new Date(Math.max(earliest, Math.min(menuAt.getTime(), createdAt.getTime()) - PRICE_SLACK_MS))
    const changes = await this.prisma.dishPriceChange.findMany({
      where: { dishId: { in: dishes.map((d) => d.id) }, changedAt: { gte: from } },
    })
    const allowed = new Map<string, Set<number>>()
    for (const c of changes) {
      const set = allowed.get(c.dishId) ?? new Set<number>()
      set.add(Math.round(Number(c.oldPrice)))
      set.add(Math.round(Number(c.newPrice)))
      allowed.set(c.dishId, set)
    }
    return allowed
  }

  private sameSale(sale: SaleRow, method: PaymentMethod, quantities: Map<string, number>): SaleRow {
    const stored = new Map<string, number>()
    for (const i of sale.items) if (i.dishId) stored.set(i.dishId, (stored.get(i.dishId) ?? 0) + i.quantity)
    const same =
      sale.paymentMethod === method &&
      stored.size === quantities.size &&
      [...quantities].every(([id, q]) => stored.get(id) === q)
    if (!same) throw new ConflictException('Idempotency-Key уже использован для другой продажи')
    return sale
  }

  private syncKitchen(dishIds: string[]): void {
    this.kitchen
      .todayMenu()
      .then((menu) => {
        const views = menu.filter((d) => dishIds.includes(d.id))
        if (views.length) this.kitchen.broadcast(views)
      })
      .catch((e: unknown) => this.logger.warn(`menu:stock: ${String(e)}`))
  }
}
