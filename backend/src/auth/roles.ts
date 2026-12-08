import { SetMetadata } from '@nestjs/common'

export type RoleName = 'manager' | 'cashier' | 'cook'

export interface AuthUser {
  id: string
  fullName: string
  role: RoleName
}

export const ROLES_KEY = 'roles'
export const PUBLIC_KEY = 'public'

export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles)
export const Public = () => SetMetadata(PUBLIC_KEY, true)

export const DEV_PROFILE_ID = '00000000-0000-4000-8000-000000000001'

export const KITCHEN_VIEW: RoleName[] = ['cook', 'manager']
export const KITCHEN_EDIT: RoleName[] = ['cook', 'manager']
export const MENU_READ: RoleName[] = ['cashier', 'cook', 'manager']
