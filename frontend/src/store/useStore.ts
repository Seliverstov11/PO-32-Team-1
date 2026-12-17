import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { DEMO_CATALOG, DEMO_DISHES, DEMO_KITCHEN } from '../data/seed'
import { api, ApiError, errorMessage, hasApi, isRejected } from '../lib/api'
import { enqueue, flushOutbox, idbStorage, pendingCount, type Rejected } from '../lib/db'
import { businessDate, money, normalizeDish, RESTOCK_BATCH, saleLabel, stockState, summarize } from '../lib/format'
import type { ServerSale, StockUpdate } from '../lib/realtime'
import { useAuth } from './useAuth'
import type {
  CancelOp,
  CartLine,
  CatalogDish,
  Dish,
  KitchenOp,
  JournalFilter,
  KitchenOverview,
  LoadStatus,
  OutboxOp,
  PayMethod,
  SaleDetail,
  SalePayload,
  SaleSummary,
  ToastKind,
} from '../types'

interface Toast {
  text: string
  kind: ToastKind
  key: number
}

interface SyncResult {
  sent: number
  failed: boolean
  rejected: number
  error?: string
}

interface KassaState {
  dishes: Dish[]
  menuAt: string | null
  menuStatus: LoadStatus
  menuError: string | null
  kitchen: KitchenOverview | null
  kitchenStatus: LoadStatus
  kitchenError: string | null
  catalog: CatalogDish[]
  catalogStatus: LoadStatus
  catalogError: string | null
  cart: CartLine[]
  method: PayMethod
  received: number
  checkNo: number
  paying: boolean
  browserOnline: boolean
  forcedOffline: boolean
  syncing: boolean
  queue: number
  toast: Toast | null
  journal: SaleSummary[]
  journalDate: string
  journalCounts: Record<JournalFilter, number>
  journalFilter: JournalFilter
  journalCursor: number | null
  journalStatus: LoadStatus
  journalError: string | null
  journalMore: boolean
  localSales: SaleDetail[]

  notify: (text: string, kind?: ToastKind) => void
  loadMenu: (quiet?: boolean) => Promise<void>
  loadKitchen: () => Promise<void>
  loadCatalog: () => Promise<void>
  addToCart: (id: number) => void
  decrement: (id: number) => void
  clearCart: () => void
  setMethod: (method: PayMethod) => void
  setReceived: (amount: number) => void
  pay: () => Promise<void>
  restock: (id: number, amount?: number) => Promise<boolean>
  setAvailability: (id: number, available: boolean) => Promise<boolean>
  addToMenu: (dishId: number, stock: number) => Promise<boolean>
  applyStock: (update: StockUpdate) => void
  applyDish: (dish: Dish) => void
  applyKitchen: (overview: KitchenOverview) => void
  setBrowserOnline: (online: boolean) => void
  toggleForcedOffline: () => void
  refreshQueue: () => Promise<void>
  sync: () => Promise<SyncResult>
  loadJournal: () => Promise<void>
  loadMoreJournal: () => Promise<void>
  setJournalFilter: (filter: JournalFilter) => void
  getSale: (sale: SaleSummary) => Promise<SaleDetail>
  cancelSale: (sale: SaleSummary, reason: string) => Promise<boolean>
  applySale: (sale: ServerSale | SaleDetail) => void
}

const NO_COUNTS: Record<JournalFilter, number> = { all: 0, cash: 0, kaspi: 0 }

const LOCAL_SALES_LIMIT = 300

const OFFLINE_GAP_MS = 60_000

export const matchesFilter = (sale: SaleSummary, filter: JournalFilter) =>
  filter === 'all' || sale.paymentMethod === filter

const isToday = (sale: Pick<SaleSummary, 'createdAt'>) => businessDate(new Date(sale.createdAt)) === businessDate()

const queuedSales = (s: Pick<KassaState, 'journal' | 'localSales'>) =>
  s.localSales.filter(
    (l) =>
      (!hasApi || l.sync !== 'synced') && isToday(l) && !s.journal.some((j) => j.idempotencyKey === l.idempotencyKey),
  )

export const journalRows = (s: Pick<KassaState, 'journal' | 'localSales' | 'journalFilter'>): SaleSummary[] =>
  [...queuedSales(s), ...s.journal]
    .filter((x) => matchesFilter(x, s.journalFilter))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

export const journalCounts = (
  s: Pick<KassaState, 'journal' | 'localSales' | 'journalCounts'>,
): Record<JournalFilter, number> => {
  const queued = queuedSales(s).filter((q) => q.sync !== 'rejected')
  return {
    all: s.journalCounts.all + queued.length,
    cash: s.journalCounts.cash + queued.filter((q) => q.paymentMethod === 'cash').length,
    kaspi: s.journalCounts.kaspi + queued.filter((q) => q.paymentMethod === 'kaspi').length,
  }
}

function fromServer(sale: ServerSale | SaleDetail): SaleSummary {
  return { ...sale, idempotencyKey: sale.idempotencyKey ?? sale.id, sync: 'synced', cancelQueued: false }
}

function mergeSale<T extends SaleSummary>(current: T, next: SaleSummary): T {
  if (current.cancelQueued && next.status === 'completed') return { ...current, number: next.number, sync: next.sync }
  return { ...current, ...next }
}

export const isOnline = (s: Pick<KassaState, 'browserOnline' | 'forcedOffline'>) => s.browserOnline && !s.forcedOffline

export const findDish = (s: Pick<KassaState, 'dishes'>, id: number) => s.dishes.find((d) => d.id === id)

export const cartTotal = (s: Pick<KassaState, 'dishes' | 'cart'>) =>
  s.cart.reduce((sum, l) => sum + (findDish(s, l.id)?.price ?? 0) * l.qty, 0)

export const canDrop = (op: OutboxOp, e: unknown) => {
  if (op.kind === 'cancel') return isRejected(e) || (e instanceof ApiError && e.status === 403)
  return isRejected(e)
}

let running: Promise<SyncResult> | null = null

export const useStore = create<KassaState>()(
  persist(
    (set, get) => {
      const patchDish = (id: number, patch: (d: Dish) => Partial<Dish>) =>
        set((s) => ({ dishes: s.dishes.map((d) => (d.id === id ? { ...d, ...patch(d) } : d)) }))

      const patchSale = (key: string, patch: Partial<SaleDetail>) =>
        set((s) => ({
          journal: s.journal.map((j) => (j.idempotencyKey === key ? { ...j, ...patch } : j)),
          localSales: s.localSales.map((l) => (l.idempotencyKey === key ? { ...l, ...patch } : l)),
        }))

      const sendOp = async (op: OutboxOp): Promise<void> => {
        if (op.kind === 'restock') {
          if (hasApi) await api.restock(op)
          return
        }
        if (op.kind === 'availability') {
          if (hasApi) await api.setAvailability(op)
          return
        }
        if (op.kind === 'cancel') {
          if (hasApi) get().applySale(await api.cancelSale(op))
          else patchSale(op.saleKey, { cancelQueued: false })
          return
        }
        const { idempotencyKey, paymentMethod, receivedAmount, items, createdAt, menuAt } = op
        const offline = Date.now() - new Date(createdAt).getTime() > OFFLINE_GAP_MS
        if (hasApi) {
          const sale = await api.createSale({ idempotencyKey, paymentMethod, receivedAmount, items, createdAt, menuAt })
          if (sale) {
            get().applySale(sale)
            return
          }
        }
        patchSale(idempotencyKey, { sync: 'synced', offline })
      }

      const reportRejected = (rejected: Rejected[]) => {
        const sales = rejected.filter((r) => r.op.kind === undefined || r.op.kind === 'sale')
        for (const r of sales) patchSale(r.op.idempotencyKey, { sync: 'rejected', rejectReason: errorMessage(r.error) })
        if (sales.length) {
          get().notify(
            (sales.length > 1 ? `Сервер не принял чеков: ${sales.length}. ` : 'Сервер не принял чек: ') +
              errorMessage(sales[0].error) +
              '. Он отмечен в «Чеках»',
            'error',
          )
          void get().loadMenu()
        }
        const cancels = rejected.filter((r) => r.op.kind === 'cancel')
        if (cancels.length) {
          get().notify('Отмена чека не принята: ' + errorMessage(cancels[0].error), 'error')
          void get().loadJournal()
        }
        const kitchen = rejected.filter((r) => r.op.kind !== undefined && r.op.kind !== 'sale' && r.op.kind !== 'cancel')
        if (kitchen.length) {
          get().notify('Сервер отклонил изменение кухни: ' + errorMessage(kitchen[0].error), 'error')
          void get().loadMenu()
        }
      }

      const deliver = async (): Promise<{ note: string; ok: boolean }> => {
        if (!isOnline(get())) {
          await get().refreshQueue()
          return { note: ' · Сохранено офлайн', ok: true }
        }
        const result = await get().sync()
        if (result.rejected) return { note: '', ok: false }
        return { note: result.failed ? ` · Не отправлено (${result.error}), повторим автоматически` : '', ok: true }
      }

      const queueKitchenOp = async (op: KitchenOp, apply: () => void): Promise<boolean> => {
        try {
          await enqueue(op)
        } catch (e) {
          get().notify('Изменение не сохранено: ' + errorMessage(e), 'error')
          return false
        }
        apply()
        return true
      }

      const doSync = async (): Promise<SyncResult> => {
        set({ syncing: true })
        let sent = 0
        let failed = false
        let error: string | undefined
        let rejected: Rejected[] = []
        try {
          const result = await flushOutbox(sendOp, canDrop)
          sent = result.sent
          rejected = result.rejected
          if (result.error !== undefined) {
            failed = true
            error = errorMessage(result.error)
          }
        } catch (e) {
          failed = true
          error = errorMessage(e)
        }
        set({ syncing: false })
        await get().refreshQueue()
        if (rejected.length) reportRejected(rejected)
        return { sent, failed, rejected: rejected.length, error }
      }

      return {
        dishes: [],
        menuAt: null,
        menuStatus: 'idle',
        menuError: null,
        kitchen: null,
        kitchenStatus: 'idle',
        kitchenError: null,
        catalog: [],
        catalogStatus: 'idle',
        catalogError: null,
        cart: [],
        method: 'cash',
        received: 0,
        checkNo: 1,
        paying: false,
        browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
        forcedOffline: false,
        syncing: false,
        queue: 0,
        toast: null,
        journal: [],
        journalDate: businessDate(),
        journalCounts: NO_COUNTS,
        journalFilter: 'all',
        journalCursor: null,
        journalStatus: 'idle',
        journalError: null,
        journalMore: false,
        localSales: [],

        notify: (text, kind = 'info') => set({ toast: { text, kind, key: Date.now() } }),

        loadMenu: async (quiet = false) => {
          if (!hasApi) {
            set((s) => ({ dishes: s.dishes.length ? s.dishes : DEMO_DISHES, menuStatus: 'ready', menuError: null }))
            return
          }
          set(get().dishes.length ? { menuError: null } : { menuStatus: 'loading', menuError: null })
          const menuAt = new Date().toISOString()
          try {
            const dishes = (await api.getDishes()).map(normalizeDish)
            set({ dishes, menuAt, menuStatus: 'ready' })
          } catch (e) {
            if (get().dishes.length) {
              set({ menuStatus: 'ready' })
              if (!quiet) get().notify('Меню из сохранённой копии: ' + errorMessage(e), 'error')
            } else {
              set({ menuStatus: 'error', menuError: errorMessage(e) })
            }
          }
        },

        loadKitchen: async () => {
          if (!hasApi) {
            set({ kitchen: DEMO_KITCHEN, kitchenStatus: 'ready', kitchenError: null })
            return
          }
          set({ kitchenStatus: 'loading', kitchenError: null })
          try {
            set({ kitchen: await api.getKitchen(), kitchenStatus: 'ready' })
          } catch (e) {
            if (get().kitchen) set({ kitchenStatus: 'ready' })
            else set({ kitchenStatus: 'error', kitchenError: errorMessage(e) })
          }
        },

        loadCatalog: async () => {
          if (!hasApi) {
            set({ catalog: DEMO_CATALOG, catalogStatus: 'ready', catalogError: null })
            return
          }
          set({ catalogStatus: 'loading', catalogError: null })
          try {
            set({ catalog: await api.getCatalog(), catalogStatus: 'ready' })
          } catch (e) {
            set({ catalogStatus: 'error', catalogError: errorMessage(e) })
          }
        },

        addToCart: (id) => {
          const s = get()
          const dish = findDish(s, id)
          if (!dish) return
          if (!dish.available) {
            s.notify(`«${dish.name}» в стоп-листе`, 'error')
            return
          }
          const line = s.cart.find((l) => l.id === id)
          if ((line?.qty ?? 0) + 1 > dish.stock) {
            s.notify(`Осталось только ${dish.stock} порц.: «${dish.name}»`, 'error')
            return
          }
          set({
            cart: line ? s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : [...s.cart, { id, qty: 1 }],
          })
        },

        decrement: (id) =>
          set((s) => ({
            cart: s.cart.map((l) => (l.id === id ? { ...l, qty: l.qty - 1 } : l)).filter((l) => l.qty > 0),
          })),

        clearCart: () => set({ cart: [], received: 0 }),

        setMethod: (method) => set({ method }),

        setReceived: (received) => set({ received: Number.isFinite(received) && received > 0 ? Math.floor(received) : 0 }),

        pay: async () => {
          const s = get()
          if (s.paying) return
          const total = cartTotal(s)
          if (!s.cart.length) return
          const stopped = s.cart.map((l) => findDish(s, l.id)).find((d) => !d || stockState(d) === 'stop')
          if (stopped) {
            s.notify(`«${stopped.name}» сейчас недоступно, уберите из чека`, 'error')
            return
          }
          const over = s.cart.find((l) => (findDish(s, l.id)?.stock ?? 0) < l.qty)
          if (over) {
            const d = findDish(s, over.id)
            s.notify(`«${d?.name ?? 'Блюдо'}»: в наличии ${Math.max(0, d?.stock ?? 0)} порц., уменьшите количество`, 'error')
            return
          }
          if (s.method === 'cash' && s.received < total) {
            s.notify(`Не хватает ${money(total - s.received)}`, 'error')
            return
          }
          set({ paying: true })
          const createdAt = new Date().toISOString()
          const sale: SalePayload = {
            idempotencyKey: crypto.randomUUID(),
            paymentMethod: s.method,
            receivedAmount: s.method === 'cash' ? s.received : total,
            items: s.cart.map((l) => ({ dishId: l.id, quantity: l.qty, unitPrice: findDish(s, l.id)?.price })),
            createdAt,
            ...(s.menuAt ? { menuAt: s.menuAt } : {}),
          }
          const lines = s.cart.flatMap((l) => {
            const d = findDish(s, l.id)
            return d ? [{ dishId: d.id, name: d.name, quantity: l.qty, unitPrice: d.price, lineTotal: d.price * l.qty }] : []
          })
          try {
            await enqueue({ kind: 'sale', ...sale })
          } catch (e) {
            set({ paying: false })
            s.notify('Чек не сохранён: ' + errorMessage(e), 'error')
            return
          }
          const change = s.method === 'cash' ? s.received - total : 0
          const local: SaleDetail = {
            id: sale.idempotencyKey,
            number: null,
            idempotencyKey: sale.idempotencyKey,
            createdAt,
            summary: summarize(lines),
            positions: lines.length,
            portions: lines.reduce((n, l) => n + l.quantity, 0),
            paymentMethod: s.method,
            total,
            status: 'completed',
            sync: 'queued',
            offline: false,
            cashier: useAuth.getState().user?.fullName ?? null,
            lines,
            subtotal: total,
            receivedAmount: s.method === 'cash' ? s.received : null,
            changeAmount: change,
            cancellation: null,
          }
          set({
            localSales: [
              local,
              ...s.localSales.filter((l) => l.sync === 'queued' || isToday(l)).slice(0, LOCAL_SALES_LIMIT - 1),
            ],
            dishes: s.dishes.map((d) => {
              const line = s.cart.find((l) => l.id === d.id)
              return line ? { ...d, stock: d.stock - line.qty, sold: d.sold + line.qty } : d
            }),
            checkNo: s.checkNo + 1,
            cart: [],
            received: 0,
          })
          const { note, ok } = await deliver()
          set({ paying: false })
          const mine = get().localSales.find((l) => l.idempotencyKey === sale.idempotencyKey)
          if (mine?.sync === 'rejected') return
          const text = `Чек #${s.checkNo} пробит` + (change ? ` · Сдача ${money(change)}` : '') + note
          if (ok) get().notify(text, 'success')
          else get().notify(text + ' · Сервер не принял более ранний чек, он отмечен в «Чеках»', 'error')
        },

        restock: async (id, amount = RESTOCK_BATCH) => {
          const s = get()
          const dish = findDish(s, id)
          if (!dish) return false
          if (!hasApi) {
            patchDish(id, (d) => ({ stock: Math.max(0, d.stock) + amount }))
            s.notify(`«${dish.name}»: +${amount} порц.`, 'success')
            return true
          }
          if (!isOnline(s)) {
            s.notify('Отметка приготовления списывает продукты со склада и доступна только при связи с сервером', 'error')
            return false
          }
          try {
            const view = await api.restock({
              kind: 'restock',
              idempotencyKey: crypto.randomUUID(),
              dishId: id,
              amount,
              createdAt: new Date().toISOString(),
            })
            if (view) get().applyDish(normalizeDish(view))
            const stock = findDish(get(), id)?.stock ?? 0
            get().notify(`«${dish.name}»: +${amount} порц. · на раздаче ${stock}`, 'success')
            return true
          } catch (e) {
            get().notify(errorMessage(e), 'error')
            return false
          }
        },

        setAvailability: async (id, available) => {
          const dish = findDish(get(), id)
          if (!dish || dish.available === available) return false
          const op: KitchenOp = {
            kind: 'availability',
            idempotencyKey: crypto.randomUUID(),
            dishId: id,
            available,
            createdAt: new Date().toISOString(),
          }
          const queued = await queueKitchenOp(op, () => {
            patchDish(id, () => ({ available }))
            if (!available) set((s) => ({ cart: s.cart.filter((l) => l.id !== id) }))
          })
          if (!queued) return false
          const { note, ok } = await deliver()
          if (!ok) return false
          get().notify(`«${dish.name}» ${available ? 'снова в продаже' : 'в стоп-листе'}` + note, 'success')
          return true
        },

        addToMenu: async (dishId, stock) => {
          const s = get()
          if (findDish(s, dishId)) {
            s.notify('Это блюдо уже есть в меню дня', 'error')
            return false
          }
          if (!hasApi) {
            const item = s.catalog.find((c) => c.id === dishId)
            if (!item) return false
            set((st) => ({ dishes: [...st.dishes, normalizeDish({ ...item, stock, sold: 0, available: true })] }))
            s.notify(`«${item.name}» добавлено в меню дня · ${stock} порц.`, 'success')
            return true
          }
          if (!isOnline(s)) {
            s.notify('Добавить блюдо можно только при связи с сервером', 'error')
            return false
          }
          try {
            const dish = normalizeDish(await api.addToMenu(dishId, stock))
            get().applyDish(dish)
            get().notify(`«${dish.name}» добавлено в меню дня. Порции добавляйте кнопкой «+${RESTOCK_BATCH} порц.»`, 'success')
            return true
          } catch (e) {
            get().notify('Не удалось добавить блюдо: ' + errorMessage(e), 'error')
            return false
          }
        },

        applyStock: (update) =>
          set((s) => ({
            dishes: s.dishes.map((d) => {
              const u = update.find((x) => x.id === d.id)
              return u ? { ...d, ...u } : d
            }),
          })),

        applyDish: (dish) =>
          set((s) => {
            const next = normalizeDish(dish)
            return s.dishes.some((d) => d.id === next.id)
              ? { dishes: s.dishes.map((d) => (d.id === next.id ? next : d)) }
              : { dishes: [...s.dishes, next] }
          }),

        applyKitchen: (kitchen) => set({ kitchen, kitchenStatus: 'ready', kitchenError: null }),

        setBrowserOnline: (browserOnline) => {
          const wasOnline = isOnline(get())
          set({ browserOnline })
          if (!wasOnline && isOnline(get())) void get().sync()
        },

        toggleForcedOffline: () => {
          set((s) => ({ forcedOffline: !s.forcedOffline }))
          const online = isOnline(get())
          get().notify(online ? 'Связь восстановлена' : 'Связь пропала. Изменения сохраняются на устройстве')
          if (online) void get().sync()
        },

        refreshQueue: async () => {
          set({ queue: await pendingCount() })
        },

        loadJournal: async () => {
          const filter = get().journalFilter
          const date = businessDate()
          if (get().journalDate !== date) {
            set({ journal: [], journalCounts: NO_COUNTS, journalCursor: null, journalDate: date })
          }
          if (!hasApi) {
            set({ journalStatus: 'ready', journalError: null })
            return
          }
          set({ journalStatus: 'loading', journalError: null })
          try {
            const page = await api.getSales({ date, method: filter })
            if (get().journalFilter !== filter) return
            set({
              journal: page.items.map(fromServer),
              journalCounts: page.counts,
              journalCursor: page.nextCursor,
              journalDate: date,
              journalStatus: 'ready',
            })
          } catch (e) {
            if (get().journalFilter !== filter) return
            if (get().journal.length || get().localSales.some(isToday)) {
              set({ journalStatus: 'ready' })
              get().notify('Журнал из сохранённой копии: ' + errorMessage(e), 'error')
            } else {
              set({ journalStatus: 'error', journalError: errorMessage(e) })
            }
          }
        },

        loadMoreJournal: async () => {
          const s = get()
          if (!hasApi || s.journalMore || !s.journalCursor) return
          const filter = s.journalFilter
          set({ journalMore: true })
          try {
            const page = await api.getSales({ date: s.journalDate, method: filter, cursor: s.journalCursor })
            if (get().journalFilter !== filter) return
            set((st) => ({
              journal: [...st.journal, ...page.items.map(fromServer).filter((x) => !st.journal.some((j) => j.id === x.id))],
              journalCounts: page.counts,
              journalCursor: page.nextCursor,
            }))
          } catch (e) {
            get().notify('Не удалось загрузить чеки: ' + errorMessage(e), 'error')
          } finally {
            set({ journalMore: false })
          }
        },

        setJournalFilter: (journalFilter) => {
          if (get().journalFilter === journalFilter) return
          set({ journalFilter, journalCursor: null })
          void get().loadJournal()
        },

        getSale: async (sale) => {
          const local = get().localSales.find((l) => l.idempotencyKey === sale.idempotencyKey)
          if (local && (!hasApi || local.sync !== 'synced')) return local
          try {
            const detail: SaleDetail = { ...(await api.getSale(sale.id)), sync: 'synced' }
            detail.idempotencyKey ??= detail.id
            if (!sale.cancelQueued) return detail
            const pending = (sale as Partial<SaleDetail>).cancellation ?? detail.cancellation
            return { ...detail, status: 'cancelled', cancelQueued: true, cancellation: pending }
          } catch (e) {
            if (local) return mergeSale(local, sale)
            throw e
          }
        },

        cancelSale: async (sale, reason) => {
          if (sale.status === 'cancelled' || sale.cancelQueued || sale.sync === 'rejected') return false
          const op: CancelOp = {
            kind: 'cancel',
            idempotencyKey: crypto.randomUUID(),
            saleKey: sale.idempotencyKey,
            reason: reason.trim() || undefined,
            createdAt: new Date().toISOString(),
          }
          try {
            await enqueue(op)
          } catch (e) {
            get().notify('Отмена не сохранена: ' + errorMessage(e), 'error')
            return false
          }
          patchSale(sale.idempotencyKey, {
            status: 'cancelled',
            cancelQueued: true,
            cancellation: { at: op.createdAt, by: useAuth.getState().user?.fullName ?? null, reason: op.reason ?? null },
          })
          const { note, ok } = await deliver()
          if (!ok) return false
          get().notify(`Чек ${saleLabel(sale)} отменён, оформлен возврат ${money(sale.total)}` + note, 'success')
          return true
        },

        applySale: (server) => {
          const sale = fromServer(server)
          set((s) => {
            const localSales = s.localSales.map((l) => (l.idempotencyKey === sale.idempotencyKey ? mergeSale(l, sale) : l))
            if (businessDate(new Date(sale.createdAt)) !== s.journalDate) return { localSales }
            const known = s.journal.some((j) => j.id === sale.id)
            if (known) {
              return { localSales, journal: s.journal.map((j) => (j.id === sale.id ? mergeSale(j, sale) : j)) }
            }
            const counts = { ...s.journalCounts, all: s.journalCounts.all + 1 }
            counts[sale.paymentMethod] += 1
            const journal = matchesFilter(sale, s.journalFilter)
              ? [sale, ...s.journal].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              : s.journal
            return { localSales, journal, journalCounts: counts }
          })
        },

        sync: async () => {
          if (!isOnline(get())) return { sent: 0, failed: false, rejected: 0 }
          while (running) await running
          running = doSync()
          try {
            return await running
          } finally {
            running = null
          }
        },
      }
    },
    {
      name: 'kassa',
      version: 3,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({
        dishes: s.dishes,
        menuAt: s.menuAt,
        kitchen: s.kitchen,
        cart: s.cart,
        method: s.method,
        checkNo: s.checkNo,
        journal: s.journal,
        journalDate: s.journalDate,
        journalCounts: s.journalCounts,
        localSales: s.localSales,
      }),
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<KassaState>
        return {
          ...p,
          dishes: (p.dishes ?? []).map(normalizeDish),
          menuAt: p.menuAt ?? null,
          journal: p.journal ?? [],
          journalCounts: p.journalCounts ?? NO_COUNTS,
          localSales: p.localSales ?? [],
        } as KassaState
      },
    },
  ),
)
