import type { ReactElement } from 'react'
import { Checks } from './Checks'
import { Kitchen } from './Kitchen'
import { Manager } from './Manager'
import { Pos } from './Pos'
import { Recipes } from './Recipes'

export interface ScreenDef {
  id: string
  title: string
  view?: () => ReactElement
}

export const SCREENS: ScreenDef[] = [
  { id: 'pos', title: 'Касса', view: Pos },
  { id: 'checks', title: 'Чеки', view: Checks },
  { id: 'kitchen', title: 'Кухня', view: Kitchen },
  { id: 'recipes', title: 'Рецепты', view: Recipes },
  { id: 'manager', title: 'Заведующая', view: Manager },
  { id: 'settings', title: 'Настройки' },
  { id: 'phone', title: 'Телефон' },
]

export const DEFAULT_SCREEN = 'pos'

export function screenFromHash(): string {
  const id = location.hash.slice(1)
  return SCREENS.find((s) => s.id === id && s.view)?.id ?? DEFAULT_SCREEN
}
