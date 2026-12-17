import { SetMetadata } from '@nestjs/common'

export type RoleName = 'manager' | 'cashier' | 'cook'

export interface AuthUser {
  id: string | null
  fullName: string
  role: RoleName
}

export const ROLES_KEY = 'roles'
export const PUBLIC_KEY = 'public'

export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles)
export const Public = () => SetMetadata(PUBLIC_KEY, true)

export const KITCHEN_VIEW: RoleName[] = ['cook', 'manager']
export const KITCHEN_EDIT: RoleName[] = ['cook', 'manager']
export const MENU_READ: RoleName[] = ['cashier', 'cook', 'manager']
export const SALES_CREATE: RoleName[] = ['cashier', 'manager']
export const SALES_VIEW: RoleName[] = ['cashier', 'manager']
export const SALES_CANCEL: RoleName[] = ['cashier', 'manager']
export const RECIPES_VIEW: RoleName[] = ['cook', 'manager']
export const RECIPES_EDIT: RoleName[] = ['cook', 'manager']
export const REPORTS_VIEW: RoleName[] = ['manager']
export const STAFF_MANAGE: RoleName[] = ['manager']
export const SHIFT_VIEW: RoleName[] = ['cashier', 'manager']
export const SHIFT_OPERATE: RoleName[] = ['cashier', 'manager']
export const SHIFT_HISTORY: RoleName[] = ['manager']
export const ROLE_NAMES: RoleName[] = ['manager', 'cashier', 'cook']
export const STOCK_VIEW: RoleName[] = ['cashier', 'cook', 'manager']
export const STOCK_HISTORY: RoleName[] = ['cook', 'manager']
export const STOCK_MANAGE: RoleName[] = ['manager']
export const SUPPLY_VIEW: RoleName[] = ['cook', 'manager']
export const SUPPLY_CREATE: RoleName[] = ['cook', 'manager']
export const SUPPLY_DECIDE: RoleName[] = ['manager']
