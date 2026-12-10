import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { AuthUser } from '../auth/roles'
import { hasPrismaCode } from '../common/prisma-errors'
import { businessDate, dateColumn } from '../common/time'
import type { Prisma } from '../generated/prisma/client'
import { KitchenService } from '../kitchen/kitchen.service'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type { CreateDishDto, TechCardDto, Unit } from './dto'

const UNIT_SCALE: Record<Unit, number> = { kg: 1000, l: 1000, pcs: 1 }

const CARD_INCLUDE = {
  items: { include: { ingredient: true }, orderBy: { sortOrder: 'asc' } },
  updatedBy: { select: { fullName: true } },
} satisfies Prisma.TechCardInclude

type CardRow = Prisma.TechCardGetPayload<{ include: typeof CARD_INCLUDE }>
type DishRow = Prisma.DishGetPayload<{ include: { category: true; techCard: { include: typeof CARD_INCLUDE } } }>

export interface TechCardLineView {
  ingredientId: string
  name: string
  unit: Unit
  unitCost: number
  quantity: number
  cost: number
}

export interface Economics {
  cost: number | null
  margin: number | null
  marginPct: number | null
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
  notes: string
  items: TechCardLineView[]
  updatedAt: string | null
  updatedBy: string | null
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function lineCost(quantity: number, unit: Unit, unitCost: number): number {
  return (quantity / UNIT_SCALE[unit]) * unitCost
}

function economics(price: number, card: CardRow | null): Economics {
  if (!card?.items.length) return { cost: null, margin: null, marginPct: null }
  const raw = card.items.reduce(
    (sum, i) => sum + lineCost(Number(i.quantity), i.ingredient.unit as Unit, Number(i.ingredient.unitCost)),
    0,
  )
  const cost = round2(raw)
  const margin = round2(price - cost)
  return { cost, margin, marginPct: price > 0 ? Math.round((margin / price) * 1000) / 10 : null }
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

  async ingredients() {
    const rows = await this.prisma.ingredient.findMany({ orderBy: { name: 'asc' } })
    return rows.map((r) => ({ id: r.id, name: r.name, unit: r.unit as Unit, unitCost: Number(r.unitCost) }))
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
      notes: card?.notes ?? '',
      items: (card?.items ?? []).map((i) => {
        const unit = i.ingredient.unit as Unit
        const quantity = Number(i.quantity)
        const unitCost = Number(i.ingredient.unitCost)
        return {
          ingredientId: i.ingredientId,
          name: i.ingredient.name,
          unit,
          unitCost,
          quantity,
          cost: round2(lineCost(quantity, unit, unitCost)),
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

  private async resolveIngredient(tx: Prisma.TransactionClient, item: TechCardDto['items'][number]): Promise<string> {
    const name = item.name.trim().replace(/\s+/g, ' ')
    const found = item.ingredientId
      ? await tx.ingredient.findUnique({ where: { id: item.ingredientId } })
      : await tx.ingredient.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })
    if (item.ingredientId && !found) throw new NotFoundException(`Ингредиент «${name}» не найден`)
    if (!found) {
      const created = await tx.ingredient.create({ data: { name, unit: item.unit, unitCost: item.unitCost } })
      return created.id
    }
    if (found.unit !== item.unit) {
      throw new BadRequestException(`Ингредиент «${found.name}» учитывается в другой единице`)
    }
    if (Number(found.unitCost) !== item.unitCost) {
      await tx.ingredient.update({ where: { id: found.id }, data: { unitCost: item.unitCost } })
    }
    return found.id
  }

  async save(dishId: string, dto: TechCardDto, user: AuthUser): Promise<TechCardView> {
    this.assertUnique(dto)
    const dish = await this.prisma.dish.findFirst({ where: { id: dishId, isActive: true } })
    if (!dish) throw new NotFoundException('Блюдо не найдено')
    try {
      await this.prisma.$transaction(async (tx) => {
        const ids: string[] = []
        for (const item of dto.items) ids.push(await this.resolveIngredient(tx, item))
        if (new Set(ids).size !== ids.length) throw new BadRequestException('Один ингредиент указан дважды')
        const data = { outputGrams: dto.outputGrams ?? null, notes: dto.notes?.trim() || null, updatedById: user.id }
        const card = await tx.techCard.upsert({ where: { dishId }, create: { dishId, ...data }, update: data })
        await tx.techCardItem.deleteMany({ where: { techCardId: card.id } })
        await tx.techCardItem.createMany({
          data: dto.items.map((item, i) => ({
            techCardId: card.id,
            ingredientId: ids[i],
            quantity: item.quantity,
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
