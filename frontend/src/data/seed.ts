import type { CatalogDish, Category, Dish, KitchenOverview, Session } from '../types'

export const CATEGORY_COLORS: Record<Category, string> = {
  Первые: '#DC2626',
  Горячее: '#EA580C',
  Гарниры: '#CA8A04',
  Салаты: '#16A34A',
  Выпечка: '#A78BFA',
  Напитки: '#9333EA',
  Комбо: '#2563EB',
}

export const COMBO_ID = 9

export const DEMO_DISHES: Dish[] = [
  { id: 1, category: 'Первые', name: 'Борщ домашний', description: 'со сметаной · 300 мл', price: 750, stock: 18, sold: 32, available: true },
  { id: 2, category: 'Горячее', name: 'Плов узбекский', description: 'с говядиной · 320 г', price: 1350, stock: 22, sold: 41, available: true },
  { id: 3, category: 'Горячее', name: 'Котлета домашняя', description: 'говядина/курица · 120 г', price: 850, stock: 4, sold: 36, available: true },
  { id: 4, category: 'Горячее', name: 'Гуляш с подливой', description: 'говядина · 180 г', price: 1250, stock: 11, sold: 19, available: true },
  { id: 5, category: 'Гарниры', name: 'Пюре картофельное', description: 'сливочное · 200 г', price: 450, stock: 25, sold: 27, available: true },
  { id: 6, category: 'Салаты', name: 'Салат «Цезарь»', description: 'с курицей · 180 г', price: 900, stock: 3, sold: 15, available: true },
  { id: 7, category: 'Выпечка', name: 'Самса с мясом', description: 'тандырная · 140 г', price: 450, stock: 0, sold: 30, available: false },
  { id: 8, category: 'Напитки', name: 'Компот сухофрукты', description: 'охлаждённый · 250 мл', price: 250, stock: 40, sold: 38, available: true },
  { id: COMBO_ID, category: 'Комбо', name: 'Комбо «Перемена»', description: 'Суп + Плов + Компот', price: 1650, stock: 14, sold: 22, available: true, combo: true },
]

export const DEMO_CATALOG: CatalogDish[] = [
  { id: 10, category: 'Первые', name: 'Лагман', description: 'с говядиной · 350 мл', price: 1100 },
  { id: 11, category: 'Горячее', name: 'Манты', description: '4 шт. · со сметаной', price: 1200 },
  { id: 12, category: 'Салаты', name: 'Салат овощной', description: 'огурцы, помидоры · 150 г', price: 550 },
  { id: 13, category: 'Напитки', name: 'Чай чёрный', description: 'с лимоном · 250 мл', price: 150 },
]

export const DEMO_KITCHEN: KitchenOverview = {
  dailyPlan: 280,
  nextBreak: { title: 'Большая перемена', time: '13:10', visitors: 65 },
  recommendations: [
    { id: 'r1', title: 'Доготовить котлеты', portions: 20, reason: 'Разбирают быстрее всего: осталось 4 порции до очереди.', urgent: true },
    { id: 'r2', title: 'Дорезать салат «Цезарь»', portions: 15, reason: 'Осталось 3 порции. Вчера в 13:10 продали 18 шт.', urgent: true },
    { id: 'r3', title: 'Новая партия самсы к 13:00', reason: 'После выпечки нажмите «+10 порц.» и «Вернуть» — кнопка в кассе станет активной.', urgent: false },
  ],
}

export const DEMO_SESSION: Session = { user: 'Айгерим', shift: 14 }

export const CASH_PRESETS = [1000, 2000, 5000, 10000]
