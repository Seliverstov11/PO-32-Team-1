import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { businessDate, dateColumn, dayRange, formatTime, isMenuDate } from '../common/time'
import type { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import { SettingsService } from '../settings/settings.service'
import { StockService } from '../stock/stock.service'
import type { AddToMenuDto, AvailabilityDto, RestockDto } from './dto'

export type StockState = 'ok' | 'low' | 'stop'

export interface DishView {
  id: string
  category: string
  name: string
  description: string
  price: number
  stock: number
  sold: number
  available: boolean
  combo: boolean
  stockState: StockState
  level: number
}

type DishWithCategory = Prisma.DishGetPayload<{ include: { category: true } }>

@Injectable()
export class KitchenService {
  private readonly logger = new Logger(KitchenService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeGateway,
    private readonly stock: StockService,
  ) {}

  private toView(d: DishWithCategory, sold: number, threshold: number): DishView {
    const stock = Math.max(0, d.availableQuantity)
    const stockState: StockState = !d.isAvailable || stock === 0 ? 'stop' : stock < threshold ? 'low' : 'ok'
    return {
      id: d.id,
      category: d.category.name,
      name: d.name,
      description: d.description ?? '',
      price: Number(d.price),
      stock,
      sold,
      available: d.isAvailable,
      combo: d.isCombo,
      stockState,
      level: stock + sold ? Math.round((stock / (stock + sold)) * 100) / 100 : 0,
    }
  }

  private async soldToday(dishIds: string[]): Promise<Map<string, number>> {
    if (!dishIds.length) return new Map()
    const { start, end } = dayRange(businessDate())
    const rows = await this.prisma.orderItem.groupBy({
      by: ['dishId'],
      where: { dishId: { in: dishIds }, sale: { status: 'completed', createdAt: { gte: start, lt: end } } },
      _sum: { quantity: true },
    })
    return new Map(rows.map((r) => [r.dishId ?? '', r._sum.quantity ?? 0]))
  }

  async todayMenu(): Promise<DishView[]> {
    const day = await this.prisma.menuDay.findUnique({
      where: { date: dateColumn(businessDate()) },
      include: {
        items: {
          where: { dish: { isActive: true } },
          include: { dish: { include: { category: true } } },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
      },
    })
    if (!day) return []
    const [sold, threshold] = await Promise.all([
      this.soldToday(day.items.map((i) => i.dishId)),
      this.settings.number('low_stock_threshold'),
    ])
    return day.items.map((i) => this.toView(i.dish, sold.get(i.dishId) ?? 0, threshold))
  }

  menuDate(date: string | undefined): string {
    const value = date ?? businessDate()
    if (!isMenuDate(value)) throw new BadRequestException('Меню можно менять только на сегодня и ближайшую неделю')
    return value
  }

  async catalog(date?: string) {
    const day = this.menuDate(date)
    const dishes = await this.prisma.dish.findMany({
      where: {
        isActive: true,
        category: { isActive: true },
        menuItems: { none: { menuDay: { date: dateColumn(day) } } },
      },
      include: { category: true },
      orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
    })
    return dishes.map((d) => ({
      id: d.id,
      category: d.category.name,
      name: d.name,
      description: d.description ?? '',
      price: Number(d.price),
    }))
  }

  async overview() {
    const date = businessDate()
    const [menu, threshold, restockDefault, day] = await Promise.all([
      this.todayMenu(),
      this.settings.number('low_stock_threshold'),
      this.settings.number('restock_default'),
      this.prisma.menuDay.findUnique({
        where: { date: dateColumn(date) },
        include: {
          breaks: {
            where: { startsAt: { gt: new Date() } },
            orderBy: { startsAt: 'asc' },
            take: 1,
            include: { recommendations: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      }),
    ])
    const portions = menu.filter((d) => !d.combo)
    const low = portions.filter((d) => d.stockState === 'low')
    const stop = portions.filter((d) => d.stockState === 'stop')
    const next = day?.breaks[0]
    return {
      date,
      dailyPlan: day?.dailyPlan ?? 0,
      lowStockThreshold: threshold,
      restockDefault,
      totals: {
        sold: menu.reduce((n, d) => n + d.sold, 0),
        left: portions.reduce((n, d) => n + (d.available ? d.stock : 0), 0),
        lowStock: low.length,
        stopList: stop.length,
      },
      lowStock: low.map((d) => ({ id: d.id, name: d.name, stock: d.stock })),
      stopList: stop.map((d) => ({ id: d.id, name: d.name, stock: d.stock, available: d.available })),
      nextBreak: next
        ? { title: next.title, time: formatTime(next.startsAt), visitors: next.expectedVisitors ?? undefined }
        : null,
      recommendations: (next?.recommendations ?? []).map((r) => ({
        id: r.id,
        dishId: r.dishId,
        title: r.title,
        portions: r.portions ?? undefined,
        reason: r.reason,
        urgent: r.isUrgent,
      })),
    }
  }

  private async view(dishId: string): Promise<DishView> {
    const view = (await this.todayMenu()).find((d) => d.id === dishId)
    if (!view) throw new NotFoundException('Блюда нет в меню дня')
    return view
  }

  private async assertPriorOp(key: string, type: 'restock' | 'availability', dishId: string): Promise<boolean> {
    const prior = await this.prisma.kitchenOperation.findUnique({ where: { idempotencyKey: key } })
    if (!prior) return false
    if (prior.type !== type || prior.dishId !== dishId) {
      throw new ConflictException('Idempotency-Key уже использован для другой операции')
    }
    return true
  }

  private clientTime(createdAt: string | undefined): Date {
    const now = new Date()
    const at = createdAt ? new Date(createdAt) : now
    return at > now ? now : at
  }

  async restock(dishId: string, dto: RestockDto, key: string | undefined, user: AuthUser): Promise<DishView> {
    const idempotencyKey = key ?? randomUUID()
    let touched: string[] = []
    if (!(await this.assertPriorOp(idempotencyKey, 'restock', dishId))) {
      await this.view(dishId)
      const amount = dto.amount ?? (await this.settings.number('restock_default'))
      try {
        touched = await this.prisma.$transaction(async (tx) => {
          const dish = await tx.dish.update({
            where: { id: dishId },
            data: { availableQuantity: { increment: amount } },
          })
          const op = await tx.kitchenOperation.create({
            data: {
              idempotencyKey,
              type: 'restock',
              dishId,
              profileId: user.id,
              amount,
              applied: true,
              resultQuantity: dish.availableQuantity,
              resultAvailable: dish.isAvailable,
              clientCreatedAt: this.clientTime(dto.createdAt),
            },
          })
          return this.stock.cook(tx, dishId, amount, op.id, user)
        })
      } catch (e) {
        if (!hasPrismaCode(e, 'P2002')) throw e
      }
    }
    const view = await this.view(dishId)
    this.broadcast([view])
    await this.stock.broadcast(touched)
    return view
  }

  async setAvailability(
    dishId: string,
    dto: AvailabilityDto,
    key: string | undefined,
    user: AuthUser,
  ): Promise<DishView & { applied: boolean }> {
    const idempotencyKey = key ?? randomUUID()
    let applied = true
    const prior = await this.assertPriorOp(idempotencyKey, 'availability', dishId)
    if (prior) {
      applied = (await this.prisma.kitchenOperation.findUnique({ where: { idempotencyKey } }))?.applied ?? true
    } else {
      await this.view(dishId)
      const at = this.clientTime(dto.createdAt)
      try {
        applied = await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.dish.updateMany({
            where: { id: dishId, OR: [{ availabilityChangedAt: null }, { availabilityChangedAt: { lte: at } }] },
            data: { isAvailable: dto.available, availabilityChangedAt: at },
          })
          const dish = await tx.dish.findUniqueOrThrow({ where: { id: dishId } })
          await tx.kitchenOperation.create({
            data: {
              idempotencyKey,
              type: 'availability',
              dishId,
              profileId: user.id,
              available: dto.available,
              applied: count > 0,
              resultQuantity: dish.availableQuantity,
              resultAvailable: dish.isAvailable,
              clientCreatedAt: at,
            },
          })
          return count > 0
        })
      } catch (e) {
        if (!hasPrismaCode(e, 'P2002')) throw e
      }
    }
    const view = await this.view(dishId)
    this.broadcast([view], true)
    return { ...view, applied }
  }

  async addToMenu(dto: AddToMenuDto, user: AuthUser): Promise<DishView | { id: string; date: string }> {
    const day = this.menuDate(dto.date)
    const today = day === businessDate()
    const dish = await this.prisma.dish.findFirst({ where: { id: dto.dishId, isActive: true } })
    if (!dish) throw new NotFoundException('Блюдо не найдено в каталоге')
    let touched: string[] = []
    try {
      touched = await this.prisma.$transaction(async (tx) => {
        await this.placeInMenu(tx, day, dish.id, user)
        if (!today || !dto.stock) return []
        const updated = await tx.dish.update({
          where: { id: dish.id },
          data: { availableQuantity: { increment: dto.stock } },
        })
        const op = await tx.kitchenOperation.create({
          data: {
            idempotencyKey: randomUUID(),
            type: 'restock',
            dishId: dish.id,
            profileId: user.id,
            amount: dto.stock,
            applied: true,
            resultQuantity: updated.availableQuantity,
            resultAvailable: updated.isAvailable,
            clientCreatedAt: new Date(),
          },
        })
        return this.stock.cook(tx, dish.id, dto.stock, op.id, user)
      })
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException('Блюдо уже есть в меню на эту дату')
      throw e
    }
    if (!today) return { id: dish.id, date: day }
    const view = await this.view(dish.id)
    await this.menuChanged([view])
    await this.stock.broadcast(touched)
    return view
  }

  async placeInMenu(tx: Prisma.TransactionClient, date: string, dishId: string, user: AuthUser): Promise<void> {
    const menuDay = await tx.menuDay.upsert({ where: { date: dateColumn(date) }, create: { date: dateColumn(date) }, update: {} })
    const last = await tx.menuItem.aggregate({ where: { menuDayId: menuDay.id }, _max: { sortOrder: true } })
    await tx.menuItem.create({
      data: { menuDayId: menuDay.id, dishId, addedById: user.id, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    })
  }

  async menuChanged(views: DishView[]): Promise<void> {
    this.broadcast(views, true)
    this.realtime.emit('menu:changed', await this.todayMenu())
  }

  broadcast(views: DishView[], full = false): void {
    this.realtime.emit(
      'menu:stock',
      views.map((v) => ({ id: v.id, stock: v.stock, sold: v.sold, available: v.available })),
    )
    if (full) for (const v of views) this.realtime.emit('menu:dish', v)
    this.overview()
      .then((o) => this.realtime.emit('kitchen:overview', o))
      .catch((e: unknown) => this.logger.warn(`kitchen:overview: ${String(e)}`))
  }
}
