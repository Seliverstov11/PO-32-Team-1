import { Injectable } from '@nestjs/common'
import { addDays, businessDate, dayRange } from '../common/time'
import { KitchenService, type StockState } from '../kitchen/kitchen.service'
import { PrismaService } from '../prisma/prisma.service'
import { SettingsService } from '../settings/settings.service'

const WEEK_DAYS = 7
const TOP_SIZE = 5

export interface TopDish {
  dishId: string | null
  name: string
  portions: number
  revenue: number
}

export interface PeriodStats {
  from: string
  to: string
  revenue: number
  checks: number
  avgCheck: number
  cancelled: { count: number; amount: number }
  payments: { cash: number; kaspi: number }
  top: TopDish[]
}

export interface ManagerReport {
  generatedAt: string
  date: string
  shift: PeriodStats
  week: PeriodStats & { days: { date: string; revenue: number; checks: number }[] }
  stock: {
    lowStockThreshold: number
    left: number
    items: { id: string; name: string; stock: number; sold: number; state: StockState }[]
    stopList: { id: string; name: string; stock: number; available: boolean }[]
  }
}

type SaleRow = { createdAt: Date; status: string; totalAmount: unknown; paymentMethod: string }

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly settings: SettingsService,
  ) {}

  private async top(start: Date, end: Date): Promise<TopDish[]> {
    const rows = await this.prisma.orderItem.groupBy({
      by: ['dishId', 'dishName'],
      where: { sale: { status: 'completed', createdAt: { gte: start, lt: end } } },
      _sum: { quantity: true, lineTotal: true },
      orderBy: [{ _sum: { quantity: 'desc' } }, { dishName: 'asc' }],
      take: TOP_SIZE * 2,
    })
    const merged = new Map<string, TopDish>()
    for (const r of rows) {
      const key = r.dishId ?? r.dishName
      const prev = merged.get(key)
      const portions = (prev?.portions ?? 0) + (r._sum.quantity ?? 0)
      const revenue = (prev?.revenue ?? 0) + Number(r._sum.lineTotal ?? 0)
      merged.set(key, { dishId: r.dishId, name: prev?.name ?? r.dishName, portions, revenue })
    }
    return [...merged.values()].sort((a, b) => b.portions - a.portions || b.revenue - a.revenue).slice(0, TOP_SIZE)
  }

  private stats(from: string, to: string, sales: SaleRow[], top: TopDish[]): PeriodStats {
    const done = sales.filter((s) => s.status === 'completed')
    const off = sales.filter((s) => s.status === 'cancelled')
    const sum = (list: SaleRow[]) => list.reduce((n, s) => n + Number(s.totalAmount), 0)
    const revenue = sum(done)
    return {
      from,
      to,
      revenue,
      checks: done.length,
      avgCheck: done.length ? Math.round(revenue / done.length) : 0,
      cancelled: { count: off.length, amount: sum(off) },
      payments: {
        cash: sum(done.filter((s) => s.paymentMethod === 'cash')),
        kaspi: sum(done.filter((s) => s.paymentMethod === 'kaspi')),
      },
      top,
    }
  }

  async manager(): Promise<ManagerReport> {
    const today = businessDate()
    const first = addDays(today, -(WEEK_DAYS - 1))
    const shiftRange = dayRange(today)
    const weekStart = dayRange(first).start
    const [sales, shiftTop, weekTop, menu, threshold] = await Promise.all([
      this.prisma.sale.findMany({
        where: { createdAt: { gte: weekStart, lt: shiftRange.end } },
        select: { createdAt: true, status: true, totalAmount: true, paymentMethod: true },
      }),
      this.top(shiftRange.start, shiftRange.end),
      this.top(weekStart, shiftRange.end),
      this.kitchen.todayMenu(),
      this.settings.number('low_stock_threshold'),
    ])
    const byDay = new Map<string, SaleRow[]>()
    for (const s of sales) {
      const d = businessDate(s.createdAt)
      byDay.set(d, [...(byDay.get(d) ?? []), s])
    }
    const days = Array.from({ length: WEEK_DAYS }, (_, i) => {
      const date = addDays(first, i)
      const done = (byDay.get(date) ?? []).filter((s) => s.status === 'completed')
      return { date, revenue: done.reduce((n, s) => n + Number(s.totalAmount), 0), checks: done.length }
    })
    const portions = menu.filter((d) => !d.combo)
    return {
      generatedAt: new Date().toISOString(),
      date: today,
      shift: this.stats(today, today, byDay.get(today) ?? [], shiftTop),
      week: { ...this.stats(first, today, sales, weekTop), days },
      stock: {
        lowStockThreshold: threshold,
        left: portions.reduce((n, d) => n + (d.available ? d.stock : 0), 0),
        items: portions.map((d) => ({ id: d.id, name: d.name, stock: d.stock, sold: d.sold, state: d.stockState })),
        stopList: portions
          .filter((d) => d.stockState === 'stop')
          .map((d) => ({ id: d.id, name: d.name, stock: d.stock, available: d.available })),
      },
    }
  }
}
