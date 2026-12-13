import { create } from 'zustand'
import { api, API_URL, ApiError, errorMessage, hasApi } from '../lib/api'
import {
  AuthError,
  authEnabled,
  cachedUser,
  cacheUser,
  currentSession,
  onSessionLost,
  signIn,
  signOut,
  type AuthUser,
} from '../lib/auth'

export type AuthStatus = 'checking' | 'signedOut' | 'ready'

interface AuthState {
  status: AuthStatus
  user: AuthUser | null
  error: string | null
  offline: boolean
  init: () => Promise<void>
  login: (email: string, password: string) => Promise<boolean>
  logout: () => Promise<void>
}

const DEMO_USER: AuthUser = {
  id: null,
  fullName: 'Демо-режим',
  role: 'manager',
}

export const ROLE_TITLE: Record<AuthUser['role'], string> = {
  manager: 'Заведующая',
  cashier: 'Кассир',
  cook: 'Повар',
}

function meError(e: unknown, network: boolean): string {
  if (network) return `Сервер кассы не отвечает (${API_URL}). Запустите backend и проверьте VITE_API_URL`
  if (e instanceof ApiError && e.status === 401) return 'Сервер кассы не принял вход: причина — в окне backend'
  return errorMessage(e)
}

export const useAuth = create<AuthState>()((set, get) => ({
  status: 'checking',
  user: null,
  error: null,
  offline: false,

  init: async () => {
    if (!hasApi) {
      set({ status: 'ready', user: DEMO_USER, error: null, offline: false })
      return
    }
    if (authEnabled && !currentSession()) {
      set({ status: 'signedOut', user: null })
      return
    }
    try {
      const user = await api.me()
      cacheUser(user)
      set({ status: 'ready', user, error: null, offline: false })
    } catch (e) {
      const network = e instanceof ApiError && e.status === undefined
      const cached = cachedUser()
      if (network && (cached || !authEnabled)) {
        set({
          status: 'ready',
          user: cached ?? DEMO_USER,
          error: null,
          offline: true,
        })
        return
      }
      if (authEnabled && !network) await signOut()
      set({ status: 'signedOut', user: null, error: meError(e, network) })
    }
  },

  login: async (email, password) => {
    set({ error: null })
    try {
      await signIn(email.trim(), password)
    } catch (e) {
      set({ error: e instanceof AuthError ? e.message : errorMessage(e) })
      return false
    }
    await get().init()
    return get().status === 'ready'
  },

  logout: async () => {
    await signOut()
    set({
      status: authEnabled ? 'signedOut' : 'checking',
      user: null,
      error: null,
    })
    if (!authEnabled) await get().init()
  },
}))

onSessionLost(() => {
  if (useAuth.getState().status === 'ready') {
    useAuth.setState({
      status: 'signedOut',
      user: null,
      error: 'Сессия истекла, войдите заново',
    })
  }
})
