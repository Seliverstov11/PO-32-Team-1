import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../lib/api'
import { moneyExact, plural, since } from '../lib/format'
import { emitLocal } from '../lib/realtime'
import { useRemote } from '../lib/useRemote'
import { useAuth } from '../store/useAuth'
import { isOnline, useStore } from '../store/useStore'
import type { StockItem, StockOperation, StockOpType, SupplyRequest, SupplyStatus, Unit } from '../types'

const STOCK_EVENTS = ['stock:changed', 'stock:low']
const OPS_EVENTS = ['stock:changed', 'supply:changed']
const SUPPLY_EVENTS = ['supply:changed']

const loadStock = () => api.getStock()
const loadOps = () => api.getStockOperations(30)
const loadRequests = () => api.getSupplyRequests()

const UNIT_TITLE: Record<Unit, string> = { kg: 'кг', l: 'л', pcs: 'шт.' }
const UNITS: Unit[] = ['kg', 'l', 'pcs']

const OP_TITLE: Record<StockOpType, string> = {
  receipt: 'Поступление',
  adjustment: 'Корректировка',
  writeoff: 'Списание',
  cooking: 'Приготовление',
}

const STATUS_CHIP: Record<SupplyStatus, string> = {
  new: 'mute',
  review: 'warn',
  approved: 'soft',
  rejected: 'danger',
  partial: 'warn',
  done: 'ok',
}

const ACTIVE_STATUSES: SupplyStatus[] = ['new', 'review', 'approved', 'partial']

type Mode = 'receipt' | 'adjustment' | 'writeoff' | 'request'

const MODE_TITLE: Record<Mode, string> = {
  receipt: 'Поступление продуктов',
  adjustment: 'Корректировка по пересчёту',
  writeoff: 'Списание порчи',
  request: 'Заявка на пополнение',
}

const MODE_REASON: Partial<Record<Mode, string[]>> = {
  adjustment: ['Инвентаризация', 'Пересчёт после смены'],
  writeoff: ['Испортился', 'Истёк срок годности', 'Брак поставщика'],
}

function parseNum(raw: string, places: number): number | null {
  const t = raw.trim().replace(/\s/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) return null
  const [, frac = ''] = t.split('.')
  return frac.length > places ? null : n
}

function qty(n: number, unit: Unit): string {
  return `${n.toLocaleString('ru-RU', { maximumFractionDigits: 3 })} ${UNIT_TITLE[unit]}`
}

function signedQty(n: number, unit: Unit): string {
  return (n > 0 ? '+' : '−') + qty(Math.abs(n), unit)
}

function useDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return ref
}

function stockChip(i: StockItem) {
  if (!i.active) return <span className="chip sm mute">Скрыт</span>
  if (i.out) return <span className="chip sm danger">Нет на складе</span>
  if (i.low) return <span className="chip sm warn">Заканчивается</span>
  return <span className="chip sm ok">В наличии</span>
}

function IngredientDialog({ item, onClose }: { item: StockItem | null; onClose: () => void }) {
  const dialog = useDialog()
  const notify = useStore((s) => s.notify)
  const [name, setName] = useState(item?.name ?? '')
  const [unit, setUnit] = useState<Unit>(item?.unit ?? 'kg')
  const [cost, setCost] = useState(item ? String(item.unitCost).replace('.', ',') : '')
  const [min, setMin] = useState(item?.minStock !== null && item?.minStock !== undefined ? String(item.minStock).replace('.', ',') : '')
  const [active, setActive] = useState(item?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unitLocked = item !== null && (item.stock !== 0 || item.usedInCards > 0)
  const costValue = cost.trim() === '' ? 0 : parseNum(cost, 2)
  const minValue = min.trim() === '' ? null : parseNum(min, 3)
  const valid = name.trim().length >= 2 && costValue !== null && (min.trim() === '' || minValue !== null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const body = { name: name.trim(), unit, unitCost: costValue ?? 0, minStock: minValue }
      if (item) await api.updateStockItem(item.id, { ...body, ...(unitLocked ? { unit: undefined } : {}), active })
      else await api.createStockItem(body)
      notify(item ? `«${name.trim()}» сохранён` : `«${name.trim()}» добавлен на склад`, 'success')
      emitLocal('stock:changed')
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="modal" aria-labelledby="ing-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="ing-title">{item ? 'Продукт на складе' : 'Новый продукт'}</h2>
        <label className="field">
          Название
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </label>
        <div className="field">
          Единица закупки
          <div className="seg three" role="group" aria-label="Единица закупки">
            {UNITS.map((u) => (
              <button
                type="button"
                key={u}
                aria-pressed={unit === u}
                disabled={unitLocked}
                onClick={() => setUnit(u)}
              >
                {UNIT_TITLE[u]}
              </button>
            ))}
          </div>
          {unitLocked && <small className="muted">Единицу нельзя сменить: есть остаток или продукт в техкартах</small>}
        </div>
        <div className="frow2">
          <label className="field">
            Цена за {UNIT_TITLE[unit]}, ₸
            <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} aria-invalid={costValue === null} />
          </label>
          <label className="field">
            Мин. остаток, {UNIT_TITLE[unit]}
            <input
              inputMode="decimal"
              placeholder="не задан"
              value={min}
              onChange={(e) => setMin(e.target.value)}
              aria-invalid={min.trim() !== '' && minValue === null}
            />
          </label>
        </div>
        {item && (
          <label className="check-line">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Показывать в справочнике и техкартах
          </label>
        )}
        {item && <p className="muted small">Остаток меняется только поступлением, корректировкой или списанием.</p>}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button className="btn" disabled={!valid || busy}>
            {busy ? 'Сохранение…' : item ? 'Сохранить' : 'Добавить'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

interface Row {
  key: number
  ingredientId: string
  name: string
  unit: Unit
  qty: string
  price: string
  requestItemId?: string
  hint?: string
}

let rowKey = 1
const NEW = '__new'

function blankRow(): Row {
  return { key: rowKey++, ingredientId: '', name: '', unit: 'kg', qty: '', price: '' }
}

function LinesDialog({
  mode,
  items,
  request,
  onClose,
}: {
  mode: Mode
  items: StockItem[]
  request?: SupplyRequest
  onClose: () => void
}) {
  const dialog = useDialog()
  const notify = useStore((s) => s.notify)
  const [key] = useState(() => crypto.randomUUID())
  const active = useMemo(() => items.filter((i) => i.active), [items])
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])
  const [rows, setRows] = useState<Row[]>(() => {
    if (!request) return [blankRow()]
    return request.items
      .filter((i) => i.remaining > 0)
      .map((i) => {
        const match = i.ingredientId
          ? byId.get(i.ingredientId)
          : active.find((a) => a.name.toLowerCase() === i.name.toLowerCase() && a.unit === i.unit)
        return {
          key: rowKey++,
          ingredientId: match?.id ?? '',
          name: i.name,
          unit: i.unit,
          qty: String(i.remaining).replace('.', ','),
          price: match ? String(match.unitCost).replace('.', ',') : '',
          requestItemId: i.id,
          hint: match ? undefined : `«${i.name}» нет в справочнике — сначала добавьте продукт`,
        }
      })
  })
  const [note, setNote] = useState(MODE_REASON[mode]?.[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const needReason = mode === 'adjustment' || mode === 'writeoff'

  const patch = (k: number, change: Partial<Row>) => setRows((list) => list.map((r) => (r.key === k ? { ...r, ...change } : r)))

  const pick = (r: Row, id: string) => {
    if (id === NEW) return patch(r.key, { ingredientId: NEW, name: '', unit: 'kg' })
    const it = byId.get(id)
    const change: Partial<Row> = { ingredientId: id, unit: it?.unit ?? 'kg', hint: undefined }
    if (mode === 'receipt' && it && !r.price) change.price = String(it.unitCost).replace('.', ',')
    if (mode === 'adjustment' && it) change.qty = String(it.stock).replace('.', ',')
    patch(r.key, change)
  }

  const checks = rows.map((r) => {
    const q = parseNum(r.qty, 3)
    const p = parseNum(r.price, 2)
    const it = byId.get(r.ingredientId)
    const picked = r.ingredientId === NEW ? r.name.trim().length >= 2 : Boolean(it)
    const qtyOk = q !== null && (mode === 'adjustment' ? q >= 0 : q > 0)
    const tooMuch = mode === 'writeoff' && it && q !== null && q > it.stock
    return { q, p, it, ok: picked && qtyOk && !tooMuch && (mode !== 'receipt' || p !== null), tooMuch }
  })
  const ids = rows.map((r) => r.ingredientId).filter((id) => id && id !== NEW)
  const dup = new Set(ids).size !== ids.length && !request
  const valid = rows.length > 0 && checks.every((c) => c.ok) && !dup && (!needReason || note.trim().length >= 2)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === 'receipt') {
        await api.receipt(
          {
            ...(request ? { requestId: request.id } : {}),
            ...(note.trim() ? { comment: note.trim() } : {}),
            items: rows.map((r, i) => ({
              ingredientId: r.ingredientId,
              quantity: checks[i].q!,
              unitCost: checks[i].p!,
              ...(r.requestItemId ? { requestItemId: r.requestItemId } : {}),
            })),
          },
          key,
        )
      } else if (mode === 'adjustment') {
        await api.adjust({ reason: note.trim(), items: rows.map((r, i) => ({ ingredientId: r.ingredientId, actual: checks[i].q! })) }, key)
      } else if (mode === 'writeoff') {
        await api.writeoff({ reason: note.trim(), items: rows.map((r, i) => ({ ingredientId: r.ingredientId, quantity: checks[i].q! })) }, key)
      } else {
        await api.createSupplyRequest(
          {
            ...(note.trim() ? { comment: note.trim() } : {}),
            items: rows.map((r, i) =>
              r.ingredientId === NEW
                ? { name: r.name.trim(), unit: r.unit, quantity: checks[i].q! }
                : { ingredientId: r.ingredientId, quantity: checks[i].q! },
            ),
          },
          key,
        )
      }
      notify(mode === 'request' ? 'Заявка отправлена заведующей' : `${OP_TITLE[mode]} проведено`, 'success')
      emitLocal('stock:changed')
      emitLocal('supply:changed')
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const qtyLabel = mode === 'adjustment' ? 'Факт' : 'Кол-во'

  return (
    <dialog ref={dialog} className="modal wide" aria-labelledby="lines-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="lines-title">
          {MODE_TITLE[mode]}
          {request ? ` · заявка №${request.number}` : ''}
        </h2>
        <div className={'lines' + (mode === 'receipt' ? ' priced' : '')}>
          <div className="lhead">
            <span>Продукт</span>
            <span>{qtyLabel}</span>
            {mode === 'receipt' && <span>Цена, ₸</span>}
            <span />
          </div>
          {rows.map((r, i) => {
            const c = checks[i]
            const unit = c.it?.unit ?? r.unit
            return (
              <div key={r.key} className="lrow">
                <div className="lname">
                  {request && r.requestItemId && <b className="lreq">{r.name}</b>}
                  <select
                    aria-label="Продукт"
                    value={r.ingredientId}
                    onChange={(e) => pick(r, e.target.value)}
                    aria-invalid={!r.ingredientId}
                  >
                    <option value="">{request ? 'Выберите продукт склада…' : 'Выберите…'}</option>
                    {active.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {qty(a.stock, a.unit)}
                      </option>
                    ))}
                    {mode === 'request' && <option value={NEW}>+ Новый продукт…</option>}
                  </select>
                  {r.ingredientId === NEW && (
                    <div className="lnew">
                      <input placeholder="Название" value={r.name} maxLength={80} onChange={(e) => patch(r.key, { name: e.target.value })} />
                      <select aria-label="Единица" value={r.unit} onChange={(e) => patch(r.key, { unit: e.target.value as Unit })}>
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {UNIT_TITLE[u]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {r.hint && !r.ingredientId && <small className="muted">{r.hint}</small>}
                  {c.tooMuch && c.it && <small className="err">На складе только {qty(c.it.stock, c.it.unit)}</small>}
                </div>
                <label className="unitin">
                  <input
                    aria-label={qtyLabel}
                    inputMode="decimal"
                    value={r.qty}
                    onChange={(e) => patch(r.key, { qty: e.target.value })}
                    aria-invalid={r.qty !== '' && (c.q === null || Boolean(c.tooMuch))}
                  />
                  <small>{UNIT_TITLE[unit]}</small>
                </label>
                {mode === 'receipt' && (
                  <label className="unitin">
                    <input
                      aria-label={`Цена за ${UNIT_TITLE[unit]}`}
                      inputMode="decimal"
                      value={r.price}
                      onChange={(e) => patch(r.key, { price: e.target.value })}
                      aria-invalid={r.price !== '' && c.p === null}
                    />
                    <small>/{UNIT_TITLE[unit]}</small>
                  </label>
                )}
                <button
                  type="button"
                  className="btn ghost icon"
                  aria-label="Убрать строку"
                  disabled={rows.length === 1}
                  onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                >
                  ×
                </button>
              </div>
            )
          })}
        </div>
        {!request && (
          <button type="button" className="btn soft sm mb10" onClick={() => setRows((list) => [...list, blankRow()])}>
            + Строка
          </button>
        )}
        {dup && <p className="err">Один продукт указан дважды</p>}
        <label className="field">
          {needReason ? 'Причина' : 'Комментарий'}
          <input
            list={needReason ? 'stock-reasons' : undefined}
            value={note}
            maxLength={300}
            placeholder={needReason ? '' : 'необязательно'}
            onChange={(e) => setNote(e.target.value)}
          />
          {needReason && (
            <datalist id="stock-reasons">
              {MODE_REASON[mode]!.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          )}
        </label>
        {mode === 'adjustment' && <p className="muted small">Укажите фактический остаток после пересчёта — разница запишется в историю.</p>}
        {mode === 'request' && <p className="muted small">Одобрение заявки не меняет остаток: он вырастет, когда заведующая примет поступление.</p>}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button className="btn" disabled={!valid || busy}>
            {busy ? 'Сохранение…' : mode === 'request' ? 'Отправить заявку' : 'Провести'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function RequestDialog({
  request,
  manager,
  online,
  onReceive,
  onClose,
}: {
  request: SupplyRequest
  manager: boolean
  online: boolean
  onReceive: () => void
  onClose: () => void
}) {
  const dialog = useDialog()
  const notify = useStore((s) => s.notify)
  const [comment, setComment] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const s = request.status

  const move = async (status: 'review' | 'approved' | 'rejected' | 'done') => {
    if (status === 'rejected' && comment.trim().length < 2) {
      setRejecting(true)
      setError('Укажите причину отказа')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const next = await api.setSupplyStatus(request.id, status, comment.trim() || undefined)
      notify(`Заявка №${next.number}: ${next.statusTitle.toLowerCase()}`, 'success')
      emitLocal('supply:changed')
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="modal wide" aria-labelledby="req-title" onClose={onClose}>
      <div className="row mb10">
        <h2 id="req-title" className="m0">
          Заявка №{request.number}
        </h2>
        <div className="sp" />
        <span className={'chip ' + STATUS_CHIP[s]}>{request.statusTitle}</span>
      </div>
      <p className="muted small">
        {request.createdBy ?? 'Сотрудник'} · {since(request.createdAt)}
        {request.decidedBy && ` · решение: ${request.decidedBy}`}
      </p>
      {request.comment && <p className="note">{request.comment}</p>}
      <div className="rq-items">
        <div className="rq-row head">
          <span>Продукт</span>
          <span>Заказано</span>
          <span>Получено</span>
          <span>На складе</span>
        </div>
        {request.items.map((i) => (
          <div key={i.id} className="rq-row">
            <span>
              {i.name}
              {!i.ingredientId && <small className="muted"> · нет в справочнике</small>}
            </span>
            <span className="num">{qty(i.quantity, i.unit)}</span>
            <span className={'num ' + (i.received >= i.quantity ? 'okc' : i.received > 0 ? 'warnc' : '')}>{qty(i.received, i.unit)}</span>
            <span className="num muted">{i.stock === null ? '—' : qty(i.stock, i.unit)}</span>
          </div>
        ))}
      </div>
      {request.decisionComment && (
        <p className={'note ' + (s === 'rejected' ? 'bad' : '')}>
          <b>{s === 'rejected' ? 'Причина отказа: ' : 'Комментарий заведующей: '}</b>
          {request.decisionComment}
        </p>
      )}
      {manager && ACTIVE_STATUSES.includes(s) && (
        <label className="field">
          {rejecting ? 'Причина отказа' : 'Комментарий к решению'}
          <input value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder="необязательно" />
        </label>
      )}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <div className="row end wrap">
        <button type="button" className="btn ghost" onClick={onClose}>
          Закрыть
        </button>
        {manager && s === 'new' && (
          <button className="btn ghost" disabled={busy || !online} onClick={() => void move('review')}>
            На рассмотрение
          </button>
        )}
        {manager && (s === 'new' || s === 'review') && (
          <>
            <button className="btn ghost danger-t" disabled={busy || !online} onClick={() => void move('rejected')}>
              Отклонить
            </button>
            <button className="btn" disabled={busy || !online} onClick={() => void move('approved')}>
              Одобрить
            </button>
          </>
        )}
        {manager && s === 'partial' && (
          <button className="btn ghost" disabled={busy || !online} onClick={() => void move('done')}>
            Закрыть заявку
          </button>
        )}
        {manager && (s === 'approved' || s === 'partial') && (
          <button className="btn" disabled={!online} onClick={onReceive}>
            Принять поступление
          </button>
        )}
      </div>
    </dialog>
  )
}

function opText(o: StockOperation): string {
  if (o.type === 'cooking') return `${o.dishName ?? 'Блюдо'} · ${o.portions ?? '?'} порц.`
  const parts = [o.reason, o.requestNumber ? `по заявке №${o.requestNumber}` : null].filter(Boolean)
  return parts.join(' · ') || OP_TITLE[o.type]
}

function OpsCard() {
  const ops = useRemote(loadOps, OPS_EVENTS)
  const [open, setOpen] = useState<string | null>(null)
  const items = ops.data?.items ?? []
  return (
    <section className={'card' + (ops.stale ? ' is-stale' : '')} aria-labelledby="ops-title">
      <h3 id="ops-title">История операций</h3>
      {!ops.data ? (
        <div className="state slim">{ops.status === 'error' ? ops.error : 'Загрузка…'}</div>
      ) : !items.length ? (
        <div className="state slim">Операций пока нет</div>
      ) : (
        <ul className="ops">
          {items.map((o) => {
            const expanded = open === o.id
            return (
              <li key={o.id}>
                <button className="oprow" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : o.id)}>
                  <span className={'opt ' + o.type}>{OP_TITLE[o.type]}</span>
                  <span className="grow">
                    {opText(o)}
                    <small className="muted">
                      {' '}
                      · {since(o.createdAt)}
                      {o.by ? ` · ${o.by}` : ''}
                    </small>
                  </span>
                  <span className="muted small">
                    {o.movements.length} {plural(o.movements.length, ['позиция', 'позиции', 'позиций'])}
                  </span>
                </button>
                {expanded && (
                  <div className="opmv">
                    {o.movements.map((m) => (
                      <div key={m.id}>
                        <span className="grow">{m.name}</span>
                        <b className={'num ' + (m.quantity > 0 ? 'plus' : 'minus')}>{signedQty(m.quantity, m.unit)}</b>
                        <span className="muted num">→ {qty(m.balanceAfter, m.unit)}</span>
                        {m.unitCost !== null && <span className="muted num">{moneyExact(m.unitCost)}/{UNIT_TITLE[m.unit]}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function SupplyCard({
  requests,
  manager,
  online,
  onOpen,
  onCreate,
}: {
  requests: ReturnType<typeof useRemote<SupplyRequest[]>>
  manager: boolean
  online: boolean
  onOpen: (r: SupplyRequest) => void
  onCreate: () => void
}) {
  const [all, setAll] = useState(false)
  const list = (requests.data ?? []).filter((r) => all || ACTIVE_STATUSES.includes(r.status))
  return (
    <section className={'card' + (requests.stale ? ' is-stale' : '')} aria-labelledby="sup-title">
      <div className="row mb10">
        <h3 id="sup-title" className="m0">
          Заявки на пополнение
        </h3>
        <div className="sp" />
        <button className="btn soft sm" disabled={!online} onClick={onCreate}>
          + Заявка
        </button>
      </div>
      <div className="seg small mb10" role="group" aria-label="Какие заявки показать">
        <button aria-pressed={!all} onClick={() => setAll(false)}>
          В работе
        </button>
        <button aria-pressed={all} onClick={() => setAll(true)}>
          Все
        </button>
      </div>
      {!requests.data ? (
        <div className="state slim">{requests.status === 'error' ? requests.error : 'Загрузка…'}</div>
      ) : !list.length ? (
        <div className="state slim">{all ? 'Заявок пока нет' : manager ? 'Новых заявок нет' : 'Нет заявок в работе'}</div>
      ) : (
        <div className="reqs">
          {list.map((r) => (
            <button key={r.id} className="req" onClick={() => onOpen(r)}>
              <div className="row">
                <b>№{r.number}</b>
                <span className="muted small">{since(r.createdAt)}</span>
                <div className="sp" />
                <span className={'chip xs ' + STATUS_CHIP[r.status]}>{r.statusTitle}</span>
              </div>
              <span className="small">
                {r.items
                  .slice(0, 3)
                  .map((i) => `${i.name} ${qty(i.quantity, i.unit)}`)
                  .join(', ')}
                {r.items.length > 3 ? ` и ещё ${r.items.length - 3}` : ''}
              </span>
              {(r.status === 'partial' || r.status === 'approved') && (
                <span className="rqbar" aria-label={`Получено ${r.progress}%`}>
                  <i style={{ width: `${r.progress}%` }} />
                </span>
              )}
              <span className="muted small">{r.createdBy ?? ''}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export function Stock() {
  const role = useAuth((s) => s.user?.role)
  const manager = role === 'manager'
  const online = useStore(isOnline)
  const stock = useRemote(loadStock, STOCK_EVENTS)
  const requests = useRemote(loadRequests, SUPPLY_EVENTS)
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [editing, setEditing] = useState<StockItem | null | 'new'>(null)
  const [mode, setMode] = useState<{ mode: Mode; request?: SupplyRequest } | null>(null)
  const [openReq, setOpenReq] = useState<SupplyRequest | null>(null)

  const items = useMemo(() => stock.data ?? [], [stock.data])
  const visible = items.filter(
    (i) =>
      (manager || i.active) &&
      (!lowOnly || (i.active && (i.low || i.out))) &&
      i.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const activeItems = items.filter((i) => i.active)
  const outCount = activeItems.filter((i) => i.out).length
  const lowCount = activeItems.filter((i) => i.low && !i.out).length
  const inWork = (requests.data ?? []).filter((r) => ACTIVE_STATUSES.includes(r.status)).length
  const worth = activeItems.reduce((n, i) => n + i.stock * i.unitCost, 0)

  const freshReq = openReq ? (requests.data ?? []).find((r) => r.id === openReq.id) ?? openReq : null

  let list
  if (!stock.data) {
    list =
      stock.status === 'error' ? (
        <div className="state" role="alert">
          <b>Склад недоступен</b>
          <span>{stock.error}</span>
          <button className="btn ghost" onClick={stock.reload}>
            Повторить
          </button>
        </div>
      ) : (
        <div className="state">Загрузка склада…</div>
      )
  } else if (!items.length) {
    list = (
      <div className="state">
        <b>Склад пуст</b>
        {manager && (
          <button className="btn soft" onClick={() => setEditing('new')}>
            + Добавить продукт
          </button>
        )}
      </div>
    )
  } else if (!visible.length) {
    list = <div className="state slim">Ничего не найдено</div>
  } else {
    list = visible.map((i) => (
      <div key={i.id} className={'srow' + (i.active ? '' : ' off')}>
        <div className="sname">
          <b>{i.name}</b>
          <small className="muted">
            {moneyExact(i.unitCost)}/{i.unitTitle}
            {i.minStock !== null && ` · мин. ${qty(i.minStock, i.unit)}`}
            {i.usedInCards > 0 && ` · в ${i.usedInCards} ${plural(i.usedInCards, ['техкарте', 'техкартах', 'техкартах'])}`}
          </small>
        </div>
        <b className={'num sqty' + (i.out ? ' minus' : i.low ? ' warnc' : '')}>{qty(i.stock, i.unit)}</b>
        {stockChip(i)}
        {manager && (
          <button className="btn ghost sm" onClick={() => setEditing(i)} aria-label={`Изменить «${i.name}»`}>
            Изменить
          </button>
        )}
      </div>
    ))
  }

  return (
    <>
      <div className="mbar">
        <h2 className="m0">Склад продуктов</h2>
        <input
          className="search"
          type="search"
          placeholder="Поиск продукта"
          aria-label="Поиск продукта"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="seg small" role="group" aria-label="Фильтр остатков">
          <button aria-pressed={!lowOnly} onClick={() => setLowOnly(false)}>
            Все
          </button>
          <button aria-pressed={lowOnly} onClick={() => setLowOnly(true)}>
            Заканчиваются
          </button>
        </div>
        <div className="sp" />
        {stock.stale && (
          <span className="chip warn" role="status">
            <span className="dot" />
            Данные не обновлены
          </span>
        )}
        {manager && (
          <>
            <button className="btn soft" disabled={!online || !activeItems.length} onClick={() => setMode({ mode: 'writeoff' })}>
              Списание
            </button>
            <button className="btn soft" disabled={!online || !activeItems.length} onClick={() => setMode({ mode: 'adjustment' })}>
              Корректировка
            </button>
            <button className="btn soft" disabled={!online || !activeItems.length} onClick={() => setMode({ mode: 'receipt' })}>
              Поступление
            </button>
            <button className="btn" disabled={!online} onClick={() => setEditing('new')}>
              + Продукт
            </button>
          </>
        )}
      </div>
      {!online && <p className="muted small">Операции со складом доступны только онлайн</p>}

      <div className="kpis skpis">
        <div className="kpi">
          <small>Продуктов на складе</small>
          <b className="num">{activeItems.length}</b>
          <span className="muted small">{manager ? `на ${moneyExact(Math.round(worth))}` : 'активных позиций'}</span>
        </div>
        <div className={'kpi' + (lowCount ? ' warn' : '')}>
          <small>Заканчиваются</small>
          <b className="num">{lowCount}</b>
          <span className="muted small">ниже минимального остатка</span>
        </div>
        <div className={'kpi' + (outCount ? ' danger' : '')}>
          <small>Нет на складе</small>
          <b className="num">{outCount}</b>
          <span className="muted small">приготовление с ними не пройдёт</span>
        </div>
        <div className="kpi">
          <small>Заявок в работе</small>
          <b className="num">{inWork}</b>
          <span className="muted small">новые, одобренные, частично</span>
        </div>
      </div>

      <div className="set">
        <div className="col">
          <section className={'card' + (stock.stale ? ' is-stale' : '')} aria-label="Остатки продуктов">
            <div className="slist">{list}</div>
          </section>
          <OpsCard />
        </div>
        <div className="col">
          <SupplyCard
            requests={requests}
            manager={manager}
            online={online}
            onOpen={setOpenReq}
            onCreate={() => setMode({ mode: 'request' })}
          />
        </div>
      </div>

      {editing !== null && <IngredientDialog item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {mode && <LinesDialog mode={mode.mode} items={items} request={mode.request} onClose={() => setMode(null)} />}
      {freshReq && (
        <RequestDialog
          key={freshReq.id + freshReq.status}
          request={freshReq}
          manager={manager}
          online={online}
          onClose={() => setOpenReq(null)}
          onReceive={() => {
            setOpenReq(null)
            setMode({ mode: 'receipt', request: freshReq })
          }}
        />
      )}
    </>
  )
}
