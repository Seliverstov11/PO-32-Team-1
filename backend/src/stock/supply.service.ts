import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import type { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type { CreateSupplyRequestDto, RequestStatus, SupplyListQuery, SupplyStatusDto } from './dto'
import { qty3, UNIT_TITLE, type Unit } from './quantity'
import { StockService } from './stock.service'

export const STATUS_TITLE: Record<RequestStatus, string> = {
  new: 'Новая',
  review: 'На рассмотрении',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  partial: 'Частично выполнена',
  done: 'Выполнена',
}

const TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  new: ['review', 'approved', 'rejected'],
  review: ['approved', 'rejected'],
  approved: [],
  rejected: [],
  partial: ['done'],
  done: [],
}

const INCLUDE = {
  items: { include: { ingredient: { select: { stock: true, isActive: true } } }, orderBy: { sortOrder: 'asc' } },
  createdBy: { select: { fullName: true } },
  decidedBy: { select: { fullName: true } },
} satisfies Prisma.SupplyRequestInclude

type Row = Prisma.SupplyRequestGetPayload<{ include: typeof INCLUDE }>

export interface SupplyItemView {
  id: string
  ingredientId: string | null
  name: string
  unit: Unit
  unitTitle: string
  quantity: number
  received: number
  remaining: number
  stock: number | null
}

export interface SupplyRequestView {
  id: string
  number: number
  status: RequestStatus
  statusTitle: string
  comment: string | null
  decisionComment: string | null
  createdBy: string | null
  createdById: string | null
  decidedBy: string | null
  decidedAt: string | null
  createdAt: string
  updatedAt: string
  progress: number
  items: SupplyItemView[]
}

@Injectable()
export class SupplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly stock: StockService,
  ) {}

  private view(r: Row): SupplyRequestView {
    const items = r.items.map((i) => {
      const remaining = i.quantity.sub(i.received)
      return {
        id: i.id,
        ingredientId: i.ingredientId,
        name: i.name,
        unit: i.unit as Unit,
        unitTitle: UNIT_TITLE[i.unit as Unit],
        quantity: i.quantity.toNumber(),
        received: i.received.toNumber(),
        remaining: remaining.gt(0) ? remaining.toNumber() : 0,
        stock: i.ingredient ? i.ingredient.stock.toNumber() : null,
      }
    })
    const ratio = r.items.length
      ? r.items.reduce((n, i) => n + Math.min(1, i.received.div(i.quantity).toNumber()), 0) / r.items.length
      : 0
    return {
      id: r.id,
      number: r.number,
      status: r.status as RequestStatus,
      statusTitle: STATUS_TITLE[r.status as RequestStatus],
      comment: r.comment,
      decisionComment: r.decisionComment,
      createdBy: r.createdBy?.fullName ?? null,
      createdById: r.createdById,
      decidedBy: r.decidedBy?.fullName ?? null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      progress: Math.round(ratio * 100),
      items,
    }
  }

  private changed(v: SupplyRequestView): SupplyRequestView {
    this.realtime.emit('supply:changed', { id: v.id, number: v.number, status: v.status })
    return v
  }

  async list(q: SupplyListQuery, user: AuthUser): Promise<SupplyRequestView[]> {
    const rows = await this.prisma.supplyRequest.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.mine && user.id ? { createdById: user.id } : {}) },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: q.limit ?? 50,
    })
    return rows.map((r) => this.view(r))
  }

  async detail(id: string): Promise<SupplyRequestView> {
    const r = await this.prisma.supplyRequest.findUnique({ where: { id }, include: INCLUDE })
    if (!r) throw new NotFoundException('Заявка не найдена')
    return this.view(r)
  }

  async create(
    dto: CreateSupplyRequestDto,
    header: string | undefined,
    user: AuthUser,
  ): Promise<{ request: SupplyRequestView; created: boolean }> {
    const idempotencyKey = this.stock.key(header)
    const prior = await this.prisma.supplyRequest.findUnique({ where: { idempotencyKey }, include: INCLUDE })
    if (prior) {
      if (prior.createdById !== user.id) throw new ConflictException('Idempotency-Key уже использован')
      return { request: this.view(prior), created: false }
    }
    const ids = dto.items.map((i) => i.ingredientId).filter((id): id is string => Boolean(id))
    const found = await this.prisma.ingredient.findMany({ where: { id: { in: ids } } })
    const seen = new Set<string>()
    const items = dto.items.map((i, sortOrder) => {
      let name: string
      let unit: Unit
      if (i.ingredientId) {
        const ing = found.find((f) => f.id === i.ingredientId)
        if (!ing || !ing.isActive) throw new NotFoundException('Ингредиент для заявки не найден')
        name = ing.name
        unit = ing.unit as Unit
      } else {
        name = i.name!.trim().replace(/\s+/g, ' ')
        unit = i.unit!
      }
      const k = i.ingredientId ?? name.toLowerCase()
      if (seen.has(k) || seen.has(name.toLowerCase())) throw new BadRequestException(`«${name}» указан в заявке дважды`)
      seen.add(k)
      seen.add(name.toLowerCase())
      return { ingredientId: i.ingredientId ?? null, name, unit, quantity: qty3(i.quantity), sortOrder }
    })
    try {
      const r = await this.prisma.supplyRequest.create({
        data: {
          idempotencyKey,
          comment: dto.comment?.trim() || null,
          createdById: user.id,
          items: { create: items },
        },
        include: INCLUDE,
      })
      return { request: this.changed(this.view(r)), created: true }
    } catch (e) {
      if (!hasPrismaCode(e, 'P2002')) throw e
      const again = await this.prisma.supplyRequest.findUnique({ where: { idempotencyKey }, include: INCLUDE })
      if (!again) throw e
      return { request: this.view(again), created: false }
    }
  }

  async setStatus(id: string, dto: SupplyStatusDto, user: AuthUser): Promise<SupplyRequestView> {
    if (user.role !== 'manager') throw new ForbiddenException('Статус заявки меняет заведующая')
    const r = await this.prisma.supplyRequest.findUnique({ where: { id } })
    if (!r) throw new NotFoundException('Заявка не найдена')
    const from = r.status as RequestStatus
    if (from === dto.status) return this.detail(id)
    if (!TRANSITIONS[from].includes(dto.status)) {
      throw new ConflictException(`Нельзя перевести заявку из «${STATUS_TITLE[from]}» в «${STATUS_TITLE[dto.status]}»`)
    }
    const comment = dto.comment?.trim() || null
    if (dto.status === 'rejected' && !comment) throw new BadRequestException('Укажите причину отказа')
    const { count } = await this.prisma.supplyRequest.updateMany({
      where: { id, status: from },
      data: {
        status: dto.status,
        ...(comment ? { decisionComment: comment } : {}),
        ...(dto.status === 'review' ? {} : { decidedById: user.id, decidedAt: new Date() }),
      },
    })
    if (!count) throw new ConflictException('Заявку одновременно изменили. Обновите данные')
    return this.changed(await this.detail(id))
  }
}
