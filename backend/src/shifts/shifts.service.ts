import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { isUUID } from 'class-validator'
import { randomUUID } from 'node:crypto'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type { CashMovementDto, CloseShiftDto, MovementType, OpenShiftDto } from './dto'

const HISTORY_SIZE = 20

export interface MovementView {
  id: string
  type: MovementType
  amount: number
  reason: string
  by: string | null
  createdAt: string
}

export interface ShiftView {
  id: string
  number: number
  status: 'open' | 'closed'
  openedAt: string
  openedBy: string | null
  closedAt: string | null
  closedBy: string | null
  openingCash: number
  cashSales: number
  kaspiSales: number
  checks: number
  deposits: number
  withdrawals: number
  expectedCash: number
  countedCash: number | null
  difference: number | null
  closeNote: string | null
  movements: MovementView[]
}

const INCLUDE = {
  openedBy: { select: { fullName: true } },
  closedBy: { select: { fullName: true } },
  movements: { orderBy: { createdAt: 'asc' }, include: { profile: { select: { fullName: true } } } },
} satisfies Prisma.ShiftInclude

type Row = Prisma.ShiftGetPayload<{ include: typeof INCLUDE }>
type Db = Prisma.TransactionClient | PrismaService

interface Totals {
  cash: Prisma.Decimal
  kaspi: Prisma.Decimal
  checks: number
  deposits: Prisma.Decimal
  withdrawals: Prisma.Decimal
  expected: Prisma.Decimal
}

const ZERO = new Prisma.Decimal(0)
const num = (d: Prisma.Decimal | null) => (d === null ? null : d.toNumber())

@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private key(header: string | undefined): string {
    const key = header ?? randomUUID()
    if (!isUUID(key)) throw new BadRequestException('Idempotency-Key должен быть UUID')
    return key
  }

  private async totals(db: Db, s: Row, until: Date): Promise<Totals> {
    const groups = await db.sale.groupBy({
      by: ['paymentMethod'],
      where: { status: 'completed', createdAt: { gte: s.openedAt, lt: until } },
      _sum: { totalAmount: true },
      _count: { _all: true },
    })
    const sum = (m: string) => groups.find((g) => g.paymentMethod === m)?._sum.totalAmount ?? ZERO
    const moved = (t: MovementType) =>
      s.movements.filter((m) => m.type === t).reduce((n, m) => n.add(m.amount), ZERO)
    const cash = new Prisma.Decimal(sum('cash'))
    const deposits = moved('deposit')
    const withdrawals = moved('withdrawal')
    return {
      cash,
      kaspi: new Prisma.Decimal(sum('kaspi')),
      checks: groups.reduce((n, g) => n + g._count._all, 0),
      deposits,
      withdrawals,
      expected: s.openingCash.add(cash).add(deposits).sub(withdrawals),
    }
  }

  private async toView(s: Row, db: Db = this.prisma): Promise<ShiftView> {
    const t = await this.totals(db, s, s.closedAt ?? new Date())
    const closed = s.status === 'closed'
    return {
      id: s.id,
      number: s.number,
      status: closed ? 'closed' : 'open',
      openedAt: s.openedAt.toISOString(),
      openedBy: s.openedBy?.fullName ?? null,
      closedAt: s.closedAt?.toISOString() ?? null,
      closedBy: s.closedBy?.fullName ?? null,
      openingCash: s.openingCash.toNumber(),
      cashSales: (closed && s.cashSales ? s.cashSales : t.cash).toNumber(),
      kaspiSales: (closed && s.kaspiSales ? s.kaspiSales : t.kaspi).toNumber(),
      checks: t.checks,
      deposits: t.deposits.toNumber(),
      withdrawals: t.withdrawals.toNumber(),
      expectedCash: (closed && s.expectedCash ? s.expectedCash : t.expected).toNumber(),
      countedCash: num(s.countedCash),
      difference: num(s.difference),
      closeNote: s.closeNote,
      movements: s.movements.map((m) => ({
        id: m.id,
        type: m.type as MovementType,
        amount: m.amount.toNumber(),
        reason: m.reason,
        by: m.profile?.fullName ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
    }
  }

  private openRow(db: Db = this.prisma): Promise<Row | null> {
    return db.shift.findFirst({ where: { status: 'open' }, include: INCLUDE })
  }

  private async requireOpen(): Promise<Row> {
    const s = await this.openRow()
    if (!s) throw new ConflictException('Смена не открыта')
    return s
  }

  private changed(view: ShiftView): ShiftView {
    this.realtime.emit('shift:changed', { id: view.id, number: view.number, status: view.status })
    return view
  }

  async current(): Promise<{ shift: ShiftView | null }> {
    const s = await this.openRow()
    return { shift: s ? await this.toView(s) : null }
  }

  async history(limit = HISTORY_SIZE): Promise<ShiftView[]> {
    const rows = await this.prisma.shift.findMany({ include: INCLUDE, orderBy: { number: 'desc' }, take: limit })
    return Promise.all(rows.map((s) => this.toView(s)))
  }

  async detail(id: string): Promise<ShiftView> {
    const s = await this.prisma.shift.findUnique({ where: { id }, include: INCLUDE })
    if (!s) throw new NotFoundException('Смена не найдена')
    return this.toView(s)
  }

  async open(dto: OpenShiftDto, header: string | undefined, user: AuthUser): Promise<{ shift: ShiftView; created: boolean }> {
    const openKey = this.key(header)
    const prior = await this.prisma.shift.findUnique({ where: { openKey }, include: INCLUDE })
    if (prior) return { shift: await this.toView(prior), created: false }
    const active = await this.openRow()
    if (active) throw new ConflictException(`Смена #${active.number} уже открыта`)
    try {
      const s = await this.prisma.shift.create({
        data: { openKey, openingCash: new Prisma.Decimal(dto.openingCash), openedById: user.id },
        include: INCLUDE,
      })
      return { shift: this.changed(await this.toView(s)), created: true }
    } catch (e) {
      if (!hasPrismaCode(e, 'P2002')) throw e
      const again = await this.prisma.shift.findUnique({ where: { openKey }, include: INCLUDE })
      if (again) return { shift: await this.toView(again), created: false }
      throw new ConflictException('Смена уже открыта')
    }
  }

  async move(dto: CashMovementDto, header: string | undefined, user: AuthUser): Promise<ShiftView> {
    const idempotencyKey = this.key(header)
    const prior = await this.prisma.cashMovement.findUnique({ where: { idempotencyKey } })
    if (prior) return this.detail(prior.shiftId)
    const amount = new Prisma.Decimal(dto.amount)
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const s = await this.openRow(tx)
          if (!s) throw new ConflictException('Смена не открыта')
          if (dto.type === 'withdrawal') {
            const t = await this.totals(tx, s, new Date())
            if (amount.gt(t.expected)) {
              throw new ConflictException(`Инкассация больше ожидаемой наличности (${t.expected.toNumber()} ₸)`)
            }
          }
          await tx.cashMovement.create({
            data: { idempotencyKey, shiftId: s.id, type: dto.type, amount, reason: dto.reason.trim(), profileId: user.id },
          })
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
    } catch (e) {
      if (!hasPrismaCode(e, 'P2002') && !hasPrismaCode(e, 'P2034')) throw e
      const again = await this.prisma.cashMovement.findUnique({ where: { idempotencyKey } })
      if (!again) throw new ConflictException('Касса изменилась, повторите операцию')
    }
    const view = await this.detail((await this.prisma.cashMovement.findUniqueOrThrow({ where: { idempotencyKey } })).shiftId)
    return this.changed(view)
  }

  async close(dto: CloseShiftDto, header: string | undefined, user: AuthUser): Promise<ShiftView> {
    const closeKey = this.key(header)
    const prior = await this.prisma.shift.findUnique({ where: { closeKey }, include: INCLUDE })
    if (prior) return this.toView(prior)
    const s = await this.requireOpen()
    const counted = new Prisma.Decimal(dto.countedCash)
    let count = 0
    try {
      count = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "shifts" WHERE "id" = ${s.id}::uuid AND "status" = 'open' FOR UPDATE`
        if (!locked.length) return 0
        const closedAt = new Date()
        const t = await this.totals(tx, s, closedAt)
        const res = await tx.shift.updateMany({
          where: { id: s.id, status: 'open' },
          data: {
            status: 'closed',
            closedAt,
            closedById: user.id,
            closeKey,
            cashSales: t.cash,
            kaspiSales: t.kaspi,
            expectedCash: t.expected,
            countedCash: counted,
            difference: counted.sub(t.expected),
            closeNote: dto.note?.trim() || null,
          },
        })
        return res.count
      })
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException('Idempotency-Key уже использован')
      throw e
    }
    const fresh = await this.prisma.shift.findUniqueOrThrow({ where: { id: s.id }, include: INCLUDE })
    if (!count && fresh.closeKey !== closeKey) throw new ConflictException('Смена уже закрыта')
    const view = await this.toView(fresh)
    return count ? this.changed(view) : view
  }
}
