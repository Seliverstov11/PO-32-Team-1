import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { DEMO_DISHES } from '../data/seed'
import { api, errorMessage, hasApi } from '../lib/api'
import { enqueue, flushOutbox, idbStorage, pendingCount } from '../lib/db'
import { money } from '../lib/format'
import type { StockUpdate } from '../lib/realtime'
import type { CartLine, Dish, LoadStatus, PayMethod, SalePayload, ToastKind } from '../types'

interface Toast {
  text: string
  kind: ToastKind
  key: number
}

interface SyncResult {
  sent: number
  failed: boolean
}

interface KassaState {
  dishes: Dish[]
  menuStatus: LoadStatus
  menuError: string | null
  cart: CartLine[]
  method: PayMethod
  received: number
  checkNo: number
  paying: boolean
  browserOnline: boolean
  forcedOffline: boolean
  queue: number
  toast: Toast | null

  notify: (text: string, kind?: ToastKind) => void
  loadMenu: () => Promise<void>
  addToCart: (id: number) => void
  decrement: (id: number) => void
  clearCart: () => void
  setMethod: (method: PayMethod) => void
  setReceived: (amount: number) => void
  pay: () => Promise<void>
  applyStock: (update: StockUpdate) => void
  setBrowserOnline: (online: boolean) => void
  toggleForcedOffline: () => void
  refreshQueue: () => Promise<void>
  sync: () => Promise<SyncResult>
}

export const isOnline = (s: Pick<KassaState, 'browserOnline' | 'forcedOffline'>) => s.browserOnline && !s.forcedOffline

export const findDish = (s: Pick<KassaState, 'dishes'>, id: number) => s.dishes.find((d) => d.id === id)

export const cartTotal = (s: Pick<KassaState, 'dishes' | 'cart'>) =>
  s.cart.reduce((sum, l) => sum + (findDish(s, l.id)?.price ?? 0) * l.qty, 0)

export const useStore = create<KassaState>()(
  persist(
    (set, get) => ({
      dishes: [],
      menuStatus: 'idle',
      menuError: null,
      cart: [],
      method: 'cash',
      received: 0,
      checkNo: 1,
      paying: false,
      browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
      forcedOffline: false,
      queue: 0,
      toast: null,

      notify: (text, kind = 'info') => set({ toast: { text, kind, key: Date.now() } }),

      loadMenu: async () => {
        if (!hasApi) {
          set((s) => ({ dishes: s.dishes.length ? s.dishes : DEMO_DISHES, menuStatus: 'ready', menuError: null }))
          return
        }
        set({ menuStatus: 'loading', menuError: null })
        try {
          const dishes = await api.getDishes()
          set({ dishes, menuStatus: 'ready' })
        } catch (e) {
          if (get().dishes.length) {
            set({ menuStatus: 'ready' })
            get().notify('Меню из сохранённой копии: ' + errorMessage(e), 'error')
          } else {
            set({ menuStatus: 'error', menuError: errorMessage(e) })
          }
        }
      },

      addToCart: (id) => {
        const s = get()
        const dish = findDish(s, id)
        if (!dish) return
        const line = s.cart.find((l) => l.id === id)
        if ((line?.qty ?? 0) + 1 > dish.stock) {
          s.notify(`Осталось только ${dish.stock} порц.: «${dish.name}»`, 'error')
          return
        }
        set({ cart: line ? s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : [...s.cart, { id, qty: 1 }] })
      },

      decrement: (id) =>
        set((s) => ({ cart: s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty - 1 } : l)).filter((l) => l.qty > 0) })),

      clearCart: () => set({ cart: [], received: 0 }),

      setMethod: (method) => set({ method }),

      setReceived: (received) => set({ received: Number.isFinite(received) && received > 0 ? Math.floor(received) : 0 }),

      pay: async () => {
        const s = get()
        if (s.paying) return
        const total = cartTotal(s)
        if (!s.cart.length) return
        if (s.method === 'cash' && s.received < total) {
          s.notify(`Не хватает ${money(total - s.received)}`, 'error')
          return
        }
        set({ paying: true })
        const sale: SalePayload = {
          idempotencyKey: crypto.randomUUID(),
          paymentMethod: s.method,
          receivedAmount: s.method === 'cash' ? s.received : total,
          items: s.cart.map((l) => ({ dishId: l.id, quantity: l.qty })),
          createdAt: new Date().toISOString(),
        }
        try {
          await enqueue(sale)
        } catch (e) {
          set({ paying: false })
          s.notify('Чек не сохранён: ' + errorMessage(e), 'error')
          return
        }
        const change = s.method === 'cash' ? s.received - total : 0
        set({
          dishes: s.dishes.map((d) => {
            const line = s.cart.find((l) => l.id === d.id)
            return line ? { ...d, stock: d.stock - line.qty } : d
          }),
          checkNo: s.checkNo + 1,
          cart: [],
          received: 0,
        })
        let text = `Чек #${s.checkNo} пробит` + (change ? ` · Сдача ${money(change)}` : '')
        if (isOnline(get())) {
          const result = await get().sync()
          if (result.failed) text += ' · Сервер недоступен, отправим позже'
        } else {
          await get().refreshQueue()
          text += ' · Сохранён офлайн'
        }
        set({ paying: false })
        get().notify(text, 'success')
      },

      applyStock: (update) =>
        set((s) => ({
          dishes: s.dishes.map((d) => {
            const u = update.find((x) => x.id === d.id)
            return u ? { ...d, stock: u.stock } : d
          }),
        })),

      setBrowserOnline: (browserOnline) => {
        const wasOnline = isOnline(get())
        set({ browserOnline })
        if (!wasOnline && isOnline(get())) void get().sync()
      },

      toggleForcedOffline: () => {
        set((s) => ({ forcedOffline: !s.forcedOffline }))
        const online = isOnline(get())
        get().notify(online ? 'Связь восстановлена' : 'Связь пропала. Чеки сохраняются на устройстве')
        if (online) void get().sync()
      },

      refreshQueue: async () => {
        set({ queue: await pendingCount() })
      },

      sync: async () => {
        if (!isOnline(get())) return { sent: 0, failed: false }
        let sent: string[] = []
        let failed = false
        try {
          sent = await flushOutbox(hasApi ? api.createSale : async () => {})
        } catch {
          failed = true
        }
        await get().refreshQueue()
        return { sent: sent.length, failed }
      },
    }),
    {
      name: 'kassa',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({
        dishes: s.dishes,
        cart: s.cart,
        method: s.method,
        checkNo: s.checkNo,
      }),
    },
  ),
)
