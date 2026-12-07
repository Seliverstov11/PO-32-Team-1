import type { Category, Dish } from '../types'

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
  { id: 1, category: 'Первые', name: 'Борщ домашний', description: 'со сметаной · 300 мл', price: 750, stock: 18 },
  { id: 2, category: 'Горячее', name: 'Плов узбекский', description: 'с говядиной · 320 г', price: 1350, stock: 22 },
  { id: 3, category: 'Горячее', name: 'Котлета домашняя', description: 'говядина/курица · 120 г', price: 850, stock: 4 },
  { id: 4, category: 'Горячее', name: 'Гуляш с подливой', description: 'говядина · 180 г', price: 1250, stock: 11 },
  { id: 5, category: 'Гарниры', name: 'Пюре картофельное', description: 'сливочное · 200 г', price: 450, stock: 25 },
  { id: 6, category: 'Салаты', name: 'Салат «Цезарь»', description: 'с курицей · 180 г', price: 900, stock: 3 },
  { id: 7, category: 'Выпечка', name: 'Самса с мясом', description: 'тандырная · 140 г', price: 450, stock: 0 },
  { id: 8, category: 'Напитки', name: 'Компот сухофрукты', description: 'охлаждённый · 250 мл', price: 250, stock: 40 },
  { id: COMBO_ID, category: 'Комбо', name: 'Комбо «Перемена»', description: 'Суп + Плов + Компот', price: 1650, stock: 14, combo: true },
]

export const CASH_PRESETS = [1000, 2000, 5000, 10000]
