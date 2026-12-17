import type { ReactElement } from 'react'
import type { Role } from '../lib/auth'
import { Checks } from './Checks'
import { Kitchen } from './Kitchen'
import { Manager } from './Manager'
import { Phone } from './Phone'
import { Pos } from './Pos'
import { Recipes } from './Recipes'
import { Settings } from './Settings'
import { Stock } from './Stock'

export interface ScreenDef {
  id: string
  title: string
  view: () => ReactElement
  roles: Role[]
}

export const SCREENS: ScreenDef[] = [
  { id: 'pos', title: 'Касса', view: Pos, roles: ['cashier', 'manager'] },
  { id: 'checks', title: 'Чеки', view: Checks, roles: ['cashier', 'manager'] },
  { id: 'kitchen', title: 'Кухня', view: Kitchen, roles: ['cook', 'manager'] },
  {
    id: 'recipes',
    title: 'Рецепты',
    view: Recipes,
    roles: ['cook', 'manager'],
  },
  { id: 'stock', title: 'Склад', view: Stock, roles: ['cook', 'manager'] },
  { id: 'manager', title: 'Заведующая', view: Manager, roles: ['manager'] },
  {
    id: 'settings',
    title: 'Настройки',
    view: Settings,
    roles: ['cashier', 'cook', 'manager'],
  },
  { id: 'phone', title: 'Телефон', view: Phone, roles: ['manager'] },
]

export function screensFor(role: Role): ScreenDef[] {
  return SCREENS.filter((s) => s.roles.includes(role))
}

export function screenFromHash(role: Role): string {
  const allowed = screensFor(role)
  const id = location.hash.slice(1)
  return allowed.find((s) => s.id === id)?.id ?? allowed[0].id
}
