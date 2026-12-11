import { Injectable } from '@nestjs/common'
import { addDays, businessDate, dateColumn, dayRange, formatTime } from '../common/time'
import { KitchenService, type StockState } from '../kitchen/kitchen.service'
import { PrismaService } from '../prisma/prisma.service'
import { SettingsService } from '../settings/settings.service'
import { ShiftsService, type ShiftView } from '../shifts/shifts.service'

const WEEK_DAYS = 7
const TOP_SIZE = 5
const BREAK_WINDOW_MS = 30 * 60_000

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

export interface BreakLoad {
  title: string
  time: string
  expected: number | null
  checks: number
  revenue: number
  status: 'past' | 'now' | 'next'
}

export interface MobileReport {
  generatedAt: string
  date: string
  shift: Pick<PeriodStats, 'revenue' | 'checks' | 'avgCheck' | 'payments' | 'cancelled'>
  week: Pick<PeriodStats, 'revenue' | 'checks' | 'avgCheck' | 'from' | 'to'>
  cashShift: Pick<ShiftView, 'number' | 'openedAt' | 'expectedCash' | 'cashSales' | 'kaspiSales'> | null
  breaks: BreakLoad[]
  kitchen: {
    dailyPlan: number
    sold: number
    left: number
    lowStock: { id: string; name: string; stock: number }[]
    stopList: { id: string; name: string; stock: number; available: boolean }[]
    nextBreak: { title: string; time: string; visitors?: number } | null
    urgent: number
  }
}

type SaleRow = { createdAt: Date; status: string; totalAmount: unknown; paymentMethod: string }

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly settings: SettingsService,
    private readonly shifts: ShiftsService,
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

  private async breaks(date: string): Promise<BreakLoad[]> {
    const day = await this.prisma.menuDay.findUnique({
      where: { date: dateColumn(date) },
      include: { breaks: { orderBy: { startsAt: 'asc' } } },
    })
    const plans = day?.breaks ?? []
    if (!plans.length) return []
    const windows = plans.map((b) => ({ b, start: b.startsAt, end: new Date(b.startsAt.getTime() + BREAK_WINDOW_MS) }))
    const sales = await this.prisma.sale.findMany({
      where: { status: 'completed', createdAt: { gte: windows[0].start, lt: windows[windows.length - 1].end } },
      select: { createdAt: true, totalAmount: true },
    })
    const now = Date.now()
    const nextIndex = windows.findIndex((w) => w.start.getTime() > now)
    return windows.map((w, i) => {
      const inside = sales.filter((s) => s.createdAt >= w.start && s.createdAt < w.end)
      let status: BreakLoad['status'] = 'past'
      if (now >= w.start.getTime() && now < w.end.getTime()) status = 'now'
      else if (i === nextIndex) status = 'next'
      return {
        title: w.b.title,
        time: formatTime(w.start),
        expected: w.b.expectedVisitors,
        checks: inside.length,
        revenue: inside.reduce((n, s) => n + Number(s.totalAmount), 0),
        status,
      }
    })
  }

  async mobile(): Promise<MobileReport> {
    const [report, overview, current] = await Promise.all([this.manager(), this.kitchen.overview(), this.shifts.current()])
    const breaks = await this.breaks(report.date)
    const { revenue, checks, avgCheck, payments, cancelled } = report.shift
    const shift = current.shift
    return {
      generatedAt: report.generatedAt,
      date: report.date,
      shift: { revenue, checks, avgCheck, payments, cancelled },
      week: {
        revenue: report.week.revenue,
        checks: report.week.checks,
        avgCheck: report.week.avgCheck,
        from: report.week.from,
        to: report.week.to,
      },
      cashShift: shift
        ? {
            number: shift.number,
            openedAt: shift.openedAt,
            expectedCash: shift.expectedCash,
            cashSales: shift.cashSales,
            kaspiSales: shift.kaspiSales,
          }
        : null,
      breaks,
      kitchen: {
        dailyPlan: overview.dailyPlan,
        sold: overview.totals.sold,
        left: overview.totals.left,
        lowStock: overview.lowStock,
        stopList: overview.stopList,
        nextBreak: overview.nextBreak,
        urgent: overview.recommendations.filter((r) => r.urgent).length,
      },
    }
  }
}
