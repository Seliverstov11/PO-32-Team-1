export type Role = 'manager' | 'cashier' | 'cook'

export interface AuthUser {
  id: string | null
  fullName: string
  role: Role
}

export interface Session {
  accessToken: string
  refreshToken: string
  expiresAt: number
  email: string
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/$/, '')
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''
const SESSION_KEY = 'peremena-session'
const USER_KEY = 'peremena-user'
const REFRESH_MARGIN_MS = 60_000

export const authEnabled = SUPABASE_URL !== '' && ANON_KEY !== ''

export class AuthError extends Error {
  readonly network: boolean

  constructor(message: string, network = false) {
    super(message)
    this.name = 'AuthError'
    this.network = network
  }
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    return
  }
}

let session: Session | null = authEnabled ? read<Session>(SESSION_KEY) : null
let refreshing: Promise<Session | null> | null = null
const listeners = new Set<() => void>()

export function onSessionLost(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const currentSession = () => session
export const cachedUser = () => read<AuthUser>(USER_KEY)
export const cacheUser = (user: AuthUser | null) => write(USER_KEY, user)

function save(next: Session | null): void {
  session = next
  write(SESSION_KEY, next)
}

interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  user?: { email?: string }
}

async function tokenRequest(grant: 'password' | 'refresh_token', body: object): Promise<Session> {
  let res: Response
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AuthError('Нет связи с сервером авторизации', true)
  }
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      throw new AuthError(grant === 'password' ? 'Неверный email или пароль' : 'Сессия истекла, войдите заново')
    }
    if (res.status === 429) throw new AuthError('Слишком много попыток, подождите минуту')
    throw new AuthError(`Сервер авторизации недоступен (${res.status})`, res.status >= 500)
  }
  const t = (await res.json()) as TokenResponse
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: Date.now() + t.expires_in * 1000,
    email: t.user?.email ?? session?.email ?? '',
  }
}

export async function signIn(email: string, password: string): Promise<Session> {
  const next = await tokenRequest('password', { email, password })
  save(next)
  return next
}

export async function refreshSession(): Promise<Session | null> {
  if (!session) return null
  refreshing ??= tokenRequest('refresh_token', {
    refresh_token: session.refreshToken,
  })
    .then(
      (next) => {
        save(next)
        return next
      },
      (e: unknown) => {
        if (e instanceof AuthError && e.network) return session
        dropSession()
        return null
      },
    )
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function accessToken(): Promise<string | null> {
  if (!session) return null
  if (Date.now() > session.expiresAt - REFRESH_MARGIN_MS) await refreshSession()
  return session?.accessToken ?? null
}

export function dropSession(): void {
  save(null)
  cacheUser(null)
  for (const l of listeners) l()
}

export async function signOut(): Promise<void> {
  const token = session?.accessToken
  save(null)
  cacheUser(null)
  if (!token) return
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` },
    })
  } catch {
    return
  }
}
