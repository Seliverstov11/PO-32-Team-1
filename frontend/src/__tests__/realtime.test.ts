import { describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: unknown[]) => void>()
const socket = {
  on: vi.fn((event: string, fn: (...args: unknown[]) => void) => handlers.set(event, fn)),
  onAny: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}
const io = vi.fn<(url: string, options: object) => typeof socket>(() => socket)

vi.mock('socket.io-client', () => ({ io: (url: string, options: object) => io(url, options) }))
vi.mock('../lib/auth', () => ({
  accessToken: async () => 'jwt-token',
  authEnabled: true,
  dropSession: () => {},
  refreshSession: vi.fn(async () => null),
}))
vi.stubEnv('VITE_API_URL', 'http://api.test')

describe('подключение к Socket.IO', () => {
  it('передаёт токен и переподключается после отказа сервера', async () => {
    vi.useFakeTimers()
    const { connectRealtime } = await import('../lib/realtime')
    const onAuthError = vi.fn()
    const onConnect = vi.fn()
    const stop = connectRealtime({
      onStock: () => {},
      onDish: () => {},
      onKitchen: () => {},
      onSale: () => {},
      onReconnect: () => {},
      onConnect,
      onAuthError,
    })
    const options = io.mock.calls[0][1] as { auth: (cb: (data: object) => void) => void }
    const data = await new Promise<object>((resolve) => options.auth(resolve))
    expect(data).toEqual({ token: 'jwt-token' })

    handlers.get('auth:error')!({ status: 401, message: 'Недействительный токен' })
    handlers.get('auth:error')!({ status: 401, message: 'Недействительный токен' })
    expect(onAuthError).toHaveBeenCalledTimes(1)

    handlers.get('disconnect')!('io server disconnect')
    vi.advanceTimersByTime(5_000)
    expect(socket.connect).toHaveBeenCalledTimes(1)

    handlers.get('connect')!()
    expect(onConnect).toHaveBeenCalledTimes(1)

    stop()
    handlers.get('disconnect')!('io server disconnect')
    vi.advanceTimersByTime(5_000)
    expect(socket.connect).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
