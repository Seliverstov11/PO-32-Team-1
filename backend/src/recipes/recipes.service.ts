import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { businessDate, dateColumn } from '../common/time'
import type { Prisma } from '../generated/prisma/client'
import { KitchenService } from '../kitchen/kitchen.service'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import { dec, isUnit, lineCost, money2, num, perPortion, portionCost, type Unit } from '../stock/quantity'
import type { CreateDishDto, TechCardDto } from './dto'

const CARD_INCLUDE = {
  items: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } },
  updatedBy: { select: { fullName: true } },
} satisfies Prisma.TechCardInclude

type CardRow = Prisma.TechCardGetPayload<{ include: typeof CARD_INCLUDE }>
type DishRow = Prisma.DishGetPayload<{ include: { category: true; techCard: { include: typeof CARD_INCLUDE } } }>

export interface TechCardLineView {
  ingredientId: string | null
  stocked: boolean
  name: string
  unit: Unit
  unitCost: number | null
  quantity: number
  perPortion: number
  cost: number | null
  stock: number | null
}

export interface Economics {
  cost: number | null
  margin: number | null
  marginPct: number | null
  unpriced: number
}

export interface RecipeDishView extends Economics {
  id: string
  name: string
  category: string
  categoryId: string
  description: string
  price: number
  combo: boolean
  hasCard: boolean
  ingredients: number
}

export interface TechCardView extends Economics {
  dish: Pick<RecipeDishView, 'id' | 'name' | 'category' | 'price' | 'description'>
  exists: boolean
  outputGrams: number | null
  batchPortions: number
  notes: string
  items: TechCardLineView[]
  updatedAt: string | null
  updatedBy: string | null
}

type CardLine = CardRow['items'][number]

function source(i: CardLine): { name: string; unit: Unit; unitCost: Prisma.Decimal | null } {
  if (i.ingredient) return { name: i.ingredient.name, unit: i.ingredient.unit as Unit, unitCost: i.ingredient.unitCost }
  return { name: i.name ?? '', unit: (i.unit ?? 'kg') as Unit, unitCost: i.unitCost }
}

function economics(price: number, card: CardRow | null): Economics {
  if (!card?.items.length) return { cost: null, margin: null, marginPct: null, unpriced: 0 }
  const lines = card.items.map((i) => ({ quantity: i.quantity, ...source(i) }))
  const priced = lines.flatMap((l) => (l.unitCost === null ? [] : [{ ...l, unitCost: l.unitCost }]))
  const cost = portionCost(priced, card.batchPortions)
  const margin = money2(dec(price).sub(cost))
  return {
    cost: cost.toNumber(),
    margin: margin.toNumber(),
    marginPct: price > 0 ? margin.div(price).mul(100).toDecimalPlaces(1).toNumber() : null,
    unpriced: lines.length - priced.length,
  }
}

@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private dishView(d: DishRow): RecipeDishView {
    const price = Number(d.price)
    return {
      id: d.id,
      name: d.name,
      category: d.category.name,
      categoryId: d.categoryId,
      description: d.description ?? '',
      price,
      combo: d.isCombo,
      hasCard: Boolean(d.techCard?.items.length),
      ingredients: d.techCard?.items.length ?? 0,
      ...economics(price, d.techCard),
    }
  }

  async menu(date?: string): Promise<{ date: string; today: boolean; dishes: RecipeDishView[] }> {
    const day = date ?? businessDate()
    const menuDay = await this.prisma.menuDay.findUnique({
      where: { date: dateColumn(day) },
      include: {
        items: {
          where: { dish: { isActive: true } },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: { dish: { include: { category: true, techCard: { include: CARD_INCLUDE } } } },
        },
      },
    })
    return {
      date: day,
      today: day === businessDate(),
      dishes: (menuDay?.items ?? []).map((i) => this.dishView(i.dish)),
    }
  }

  async categories() {
    const rows = await this.prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } })
    return rows.map((c) => ({ id: c.id, name: c.name }))
  }

  async card(dishId: string): Promise<TechCardView> {
    const dish = await this.prisma.dish.findFirst({
      where: { id: dishId, isActive: true },
      include: { category: true, techCard: { include: CARD_INCLUDE } },
    })
    if (!dish) throw new NotFoundException('Блюдо не найдено')
    const card = dish.techCard
    const price = Number(dish.price)
    return {
      dish: { id: dish.id, name: dish.name, category: dish.category.name, price, description: dish.description ?? '' },
      exists: card !== null,
      outputGrams: card?.outputGrams ?? null,
      batchPortions: card?.batchPortions ?? 1,
      notes: card?.notes ?? '',
      items: (card?.items ?? []).map((i) => {
        const src = source(i)
        return {
          ingredientId: i.ingredientId,
          stocked: i.ingredient !== null,
          name: src.name,
          unit: src.unit,
          unitCost: num(src.unitCost),
          quantity: i.quantity.toNumber(),
          perPortion: perPortion(i.quantity, card!.batchPortions).toNumber(),
          cost: src.unitCost === null ? null : money2(lineCost(i.quantity, src.unit, src.unitCost)).toNumber(),
          stock: num(i.ingredient?.stock),
        }
      }),
      updatedAt: card?.updatedAt.toISOString() ?? null,
      updatedBy: card?.updatedBy?.fullName ?? null,
      ...economics(price, card),
    }
  }

  private assertUnique(dto: TechCardDto): void {
    const seen = new Set<string>()
    for (const item of dto.items) {
      const key = item.ingredientId ?? item.name.trim().toLowerCase()
      const name = item.name.trim().toLowerCase()
      if (seen.has(key) || seen.has(name)) throw new BadRequestException(`Ингредиент «${item.name.trim()}» указан дважды`)
      seen.add(key)
      seen.add(name)
    }
  }

  private async lineData(
    tx: Prisma.TransactionClient,
    item: TechCardDto['items'][number],
    previous: Map<string, Prisma.Decimal | null>,
  ) {
    const name = item.name.trim().replace(/\s+/g, ' ')
    if (!item.ingredientId) {
      if (!isUnit(item.unit)) throw new BadRequestException(`Неизвестная единица «${item.unit}»`)
      return { ingredientId: null, name, unit: item.unit, unitCost: previous.get(`${name.toLowerCase()}|${item.unit}`) ?? null }
    }
    const found = await tx.ingredient.findUnique({ where: { id: item.ingredientId } })
    if (!found || !found.isActive) throw new NotFoundException(`Складской ингредиент «${name}» не найден`)
    if (found.unit !== item.unit) {
      throw new BadRequestException(`«${found.name}» на складе учитывается в ${found.unit}, а не в ${item.unit}`)
    }
    return { ingredientId: found.id, name: null, unit: null, unitCost: null }
  }

  async save(dishId: string, dto: TechCardDto, user: AuthUser): Promise<TechCardView> {
    this.assertUnique(dto)
    const dish = await this.prisma.dish.findFirst({ where: { id: dishId, isActive: true } })
    if (!dish) throw new NotFoundException('Блюдо не найдено')
    try {
      await this.prisma.$transaction(async (tx) => {
        const old = await tx.techCardItem.findMany({ where: { techCard: { dishId }, ingredientId: null } })
        const previous = new Map(old.map((o) => [`${(o.name ?? '').toLowerCase()}|${o.unit}`, o.unitCost]))
        const lines: Awaited<ReturnType<RecipesService['lineData']>>[] = []
        for (const item of dto.items) lines.push(await this.lineData(tx, item, previous))
        const ids = lines.map((l) => l.ingredientId).filter((id): id is string => id !== null)
        if (new Set(ids).size !== ids.length) throw new BadRequestException('Один ингредиент указан дважды')
        const data = {
          outputGrams: dto.outputGrams ?? null,
          notes: dto.notes?.trim() || null,
          updatedById: user.id,
          ...(dto.batchPortions ? { batchPortions: dto.batchPortions } : {}),
        }
        const card = await tx.techCard.upsert({ where: { dishId }, create: { dishId, ...data }, update: data })
        await tx.techCardItem.deleteMany({ where: { techCardId: card.id } })
        await tx.techCardItem.createMany({
          data: dto.items.map((item, i) => ({
            techCardId: card.id,
            ...lines[i],
            quantity: dec(item.quantity),
            sortOrder: i,
          })),
        })
      })
    } catch (e) {
      if (hasPrismaCode(e, 'P2002')) throw new ConflictException('Техкарту одновременно изменили. Обновите данные')
      throw e
    }
    this.realtime.emit('recipes:changed', { dishId })
    return this.card(dishId)
  }

  async createDish(dto: CreateDishDto, user: AuthUser): Promise<RecipeDishView & { menuDate: string | null }> {
    const name = dto.name.trim().replace(/\s+/g, ' ')
    const menuDate = dto.menuDate ? this.kitchen.menuDate(dto.menuDate) : null
    const category = await this.prisma.category.findFirst({ where: { id: dto.categoryId, isActive: true } })
    if (!category) throw new NotFoundException('Категория не найдена')
    const duplicate = await this.prisma.dish.findFirst({
      where: { isActive: true, name: { equals: name, mode: 'insensitive' } },
    })
    if (duplicate) throw new ConflictException('Блюдо с таким названием уже есть в каталоге')
    const dish = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dish.create({
        data: {
          name,
          categoryId: category.id,
          price: dto.price,
          description: dto.description?.trim() || null,
          isCombo: category.name === 'Комбо',
        },
        include: { category: true, techCard: { include: CARD_INCLUDE } },
      })
      if (menuDate) await this.kitchen.placeInMenu(tx, menuDate, created.id, user)
      return created
    })
    if (menuDate === businessDate()) {
      const view = (await this.kitchen.todayMenu()).find((d) => d.id === dish.id)
      if (view) await this.kitchen.menuChanged([view])
    }
    this.realtime.emit('recipes:changed', { dishId: dish.id })
    return { ...this.dishView(dish), menuDate }
  }
}
