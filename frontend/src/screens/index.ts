import type { ReactElement } from 'react'
import { Checks } from './Checks'
import { Kitchen } from './Kitchen'
import { Pos } from './Pos'

export interface ScreenDef {
  id: string
  title: string
  view?: () => ReactElement
}

export const SCREENS: ScreenDef[] = [
  { id: 'pos', title: 'Касса', view: Pos },
  { id: 'checks', title: 'Чеки', view: Checks },
  { id: 'kitchen', title: 'Кухня', view: Kitchen },
  { id: 'manager', title: 'Заведующая' },
  { id: 'settings', title: 'Настройки' },
  { id: 'phone', title: 'Телефон' },
]

export const DEFAULT_SCREEN = 'pos'

export function screenFromHash(): string {
  const id = location.hash.slice(1)
  return SCREENS.find((s) => s.id === id && s.view)?.id ?? DEFAULT_SCREEN
}
