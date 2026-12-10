import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client'
import { businessDate, dateColumn, localDateTime } from '../src/common/time'

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
})

const ROLES = [
  { name: 'manager', description: 'Заведующая: отчёты, меню, сотрудники' },
  { name: 'cashier', description: 'Кассир: продажи' },
  { name: 'cook', description: 'Повар: остатки и стоп-лист' },
]

const CATEGORIES = ['Первые', 'Горячее', 'Гарниры', 'Салаты', 'Выпечка', 'Напитки', 'Комбо']

const DISHES: [string, string, string, number, number, boolean, boolean][] = [
  ['Первые', 'Борщ домашний', 'со сметаной · 300 мл', 750, 18, true, false],
  ['Горячее', 'Плов узбекский', 'с говядиной · 320 г', 1350, 22, true, false],
  ['Горячее', 'Котлета домашняя', 'говядина/курица · 120 г', 850, 4, true, false],
  ['Горячее', 'Гуляш с подливой', 'говядина · 180 г', 1250, 11, true, false],
  ['Гарниры', 'Пюре картофельное', 'сливочное · 200 г', 450, 25, true, false],
  ['Салаты', 'Салат «Цезарь»', 'с курицей · 180 г', 900, 3, true, false],
  ['Выпечка', 'Самса с мясом', 'тандырная · 140 г', 450, 0, false, false],
  ['Напитки', 'Компот сухофрукты', 'охлаждённый · 250 мл', 250, 40, true, false],
  ['Комбо', 'Комбо «Перемена»', 'Суп + Плов + Компот', 1650, 14, true, true],
]

const CATALOG_ONLY: [string, string, string, number][] = [
  ['Первые', 'Лагман', 'с говядиной · 350 мл', 1100],
  ['Горячее', 'Манты', '4 шт. · со сметаной', 1200],
  ['Салаты', 'Салат овощной', 'огурцы, помидоры · 150 г', 550],
  ['Напитки', 'Чай чёрный', 'с лимоном · 250 мл', 150],
]

const INGREDIENTS: [string, string, number][] = [
  ['Говядина', 'kg', 3600],
  ['Курица (филе)', 'kg', 2200],
  ['Рис девзира', 'kg', 1100],
  ['Морковь', 'kg', 250],
  ['Лук репчатый', 'kg', 180],
  ['Картофель', 'kg', 200],
  ['Свёкла', 'kg', 220],
  ['Капуста', 'kg', 160],
  ['Масло подсолнечное', 'l', 900],
  ['Сметана 20%', 'kg', 1800],
  ['Молоко', 'l', 520],
  ['Сливочное масло', 'kg', 4800],
  ['Хлеб пшеничный', 'kg', 450],
  ['Яйцо куриное', 'pcs', 60],
  ['Сухофрукты', 'kg', 1600],
  ['Сахар', 'kg', 420],
]

const TECH_CARDS: [string, number, [string, number][]][] = [
  ['Борщ домашний', 300, [['Говядина', 40], ['Свёкла', 50], ['Капуста', 50], ['Картофель', 60], ['Морковь', 20], ['Лук репчатый', 15], ['Сметана 20%', 15]]],
  ['Плов узбекский', 320, [['Рис девзира', 110], ['Говядина', 90], ['Морковь', 70], ['Лук репчатый', 25], ['Масло подсолнечное', 25]]],
  ['Котлета домашняя', 120, [['Говядина', 60], ['Курица (филе)', 40], ['Хлеб пшеничный', 15], ['Лук репчатый', 10], ['Яйцо куриное', 0.2]]],
  ['Пюре картофельное', 200, [['Картофель', 220], ['Молоко', 40], ['Сливочное масло', 10]]],
  ['Компот сухофрукты', 250, [['Сухофрукты', 25], ['Сахар', 15]]],
]

async function main() {
  for (const r of ROLES) {
    await prisma.role.upsert({ where: { name: r.name }, create: r, update: { description: r.description } })
  }

  const categories = new Map<string, string>()
  for (const [i, name] of CATEGORIES.entries()) {
    const c = await prisma.category.upsert({ where: { name }, create: { name, sortOrder: i }, update: {} })
    categories.set(name, c.id)
  }

  const dishId = async (category: string, name: string, description: string, price: number) => {
    const found = await prisma.dish.findFirst({ where: { name } })
    if (found) return found.id
    const d = await prisma.dish.create({ data: { categoryId: categories.get(category)!, name, description, price } })
    return d.id
  }

  const date = businessDate()
  const day = await prisma.menuDay.upsert({
    where: { date: dateColumn(date) },
    create: { date: dateColumn(date), dailyPlan: 280 },
    update: {},
  })

  const ids = new Map<string, string>()
  for (const [i, [category, name, description, price, stock, available, combo]] of DISHES.entries()) {
    const id = await dishId(category, name, description, price)
    ids.set(name, id)
    await prisma.dish.update({ where: { id }, data: { availableQuantity: stock, isAvailable: available, isCombo: combo } })
    await prisma.menuItem.upsert({
      where: { menuDayId_dishId: { menuDayId: day.id, dishId: id } },
      create: { menuDayId: day.id, dishId: id, sortOrder: i },
      update: {},
    })
  }
  for (const [category, name, description, price] of CATALOG_ONLY) await dishId(category, name, description, price)

  if (!(await prisma.breakPlan.count({ where: { menuDayId: day.id } }))) {
    await prisma.breakPlan.create({
      data: {
        menuDayId: day.id,
        title: 'Большая перемена',
        startsAt: localDateTime(date, '13:10'),
        expectedVisitors: 65,
        recommendations: {
          create: [
            { dishId: ids.get('Котлета домашняя'), title: 'Доготовить котлеты', portions: 20, reason: 'Разбирают быстрее всего: осталось 4 порции до очереди.', isUrgent: true, sortOrder: 0 },
            { dishId: ids.get('Салат «Цезарь»'), title: 'Дорезать салат «Цезарь»', portions: 15, reason: 'Осталось 3 порции. Вчера на этой перемене продали 18 шт.', isUrgent: true, sortOrder: 1 },
            { dishId: ids.get('Самса с мясом'), title: 'Новая партия самсы', reason: 'После выпечки нажмите «+10 порц.» и «Вернуть».', isUrgent: false, sortOrder: 2 },
          ],
        },
      },
    })
  }

  const ingredients = new Map<string, string>()
  for (const [name, unit, unitCost] of INGREDIENTS) {
    const row = await prisma.ingredient.upsert({ where: { name }, create: { name, unit, unitCost }, update: {} })
    ingredients.set(name, row.id)
  }
  for (const [dish, outputGrams, lines] of TECH_CARDS) {
    const id = ids.get(dish)
    if (!id || (await prisma.techCard.findUnique({ where: { dishId: id } }))) continue
    await prisma.techCard.create({
      data: {
        dishId: id,
        outputGrams,
        items: {
          create: lines.map(([name, quantity], i) => ({ ingredientId: ingredients.get(name)!, quantity, sortOrder: i })),
        },
      },
    })
  }

  await prisma.setting.upsert({ where: { key: 'low_stock_threshold' }, create: { key: 'low_stock_threshold', value: 5 }, update: {} })
  await prisma.setting.upsert({ where: { key: 'restock_default' }, create: { key: 'restock_default', value: 10 }, update: {} })
}

main()
  .then(() => console.log('Seed: готово'))
  .catch((e: unknown) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => void prisma.$disconnect())
