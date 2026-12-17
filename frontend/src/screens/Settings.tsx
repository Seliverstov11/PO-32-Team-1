import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, hasApi } from '../lib/api'
import type { Role } from '../lib/auth'
import { businessDate, clock, dayLabel, money, plural, since } from '../lib/format'
import { emitLocal } from '../lib/realtime'
import { useRemote } from '../lib/useRemote'
import { ROLE_TITLE, useAuth } from '../store/useAuth'
import { isOnline, useStore } from '../store/useStore'
import type { MovementType, Shift, StaffMember } from '../types'

const SHIFT_EVENTS = ['shift:changed', 'sales:new', 'sales:updated']
const STAFF_EVENTS = ['staff:changed']
const ROLES: Role[] = ['cashier', 'cook', 'manager']
const MOVE_TITLE: Record<MovementType, string> = {
  deposit: 'Внесение наличных',
  withdrawal: 'Инкассация',
}
const MOVE_REASONS: Record<MovementType, string[]> = {
  deposit: ['Размен из сейфа', 'Возврат подотчёта'],
  withdrawal: ['Инкассация в банк', 'Передача в сейф', 'Выдача подотчёта'],
}

const lastShifts = () => api.getShifts(10)

function parseMoney(raw: string): number | null {
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'))
  return raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

function signed(n: number): string {
  if (n === 0) return money(0)
  return (n > 0 ? '+' : '−') + money(Math.abs(n))
}

function seenLabel(p: StaffMember): string {
  if (!p.isActive) return 'Отключён'
  if (p.online) return 'В сети'
  if (!p.lastSeenAt) return 'Не входил'
  const d = new Date(p.lastSeenAt)
  const today = d.toDateString() === new Date().toDateString()
  return (
    'Был ' + (today ? 'в ' + clock(p.lastSeenAt) : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }))
  )
}

function useDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return ref
}

function MoneyField({
  label,
  value,
  onChange,
  invalid,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  invalid: boolean
}) {
  return (
    <label className="field">
      {label}
      <input
        inputMode="decimal"
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        placeholder="0"
      />
    </label>
  )
}

function MoveDialog({
  type,
  shift,
  onDone,
  onClose,
}: {
  type: MovementType
  shift: Shift
  onDone: (s: Shift) => void
  onClose: () => void
}) {
  const dialog = useDialog()
  const notify = useStore((s) => s.notify)
  const [key] = useState(() => crypto.randomUUID())
  const [raw, setRaw] = useState('')
  const [reason, setReason] = useState(MOVE_REASONS[type][0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const amount = parseMoney(raw)
  const tooMuch = type === 'withdrawal' && amount !== null && amount > shift.expectedCash
  const valid = amount !== null && amount > 0 && !tooMuch && reason.trim().length >= 2

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const next = await api.moveCash(type, amount, reason.trim(), key)
      notify(`${MOVE_TITLE[type]}: ${money(amount)}`, 'success')
      onDone(next)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="modal" aria-labelledby="move-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="move-title">{MOVE_TITLE[type]}</h2>
        <MoneyField
          label="Сумма, ₸"
          value={raw}
          onChange={setRaw}
          invalid={raw !== '' && (amount === null || tooMuch)}
        />
        {tooMuch && <p className="err">В кассе ожидается только {money(shift.expectedCash)}</p>}
        <label className="field">
          Основание
          <input list="move-reasons" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          <datalist id="move-reasons">
            {MOVE_REASONS[type].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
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
            {busy ? 'Сохранение…' : type === 'deposit' ? 'Внести' : 'Изъять'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function CloseDialog({ shift, onDone, onClose }: { shift: Shift; onDone: (s: Shift) => void; onClose: () => void }) {
  const dialog = useDialog()
  const [key] = useState(() => crypto.randomUUID())
  const [raw, setRaw] = useState('')
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const counted = parseMoney(raw)
  const diff = counted === null ? null : Math.round((counted - shift.expectedCash) * 100) / 100

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (counted === null || busy) return
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      onDone(await api.closeShift(counted, note.trim(), key))
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="modal" aria-labelledby="close-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="close-title">Закрыть смену #{shift.number}</h2>
        <dl className="rc-sum">
          <dt>Ожидается в кассе</dt>
          <dd className="num">{money(shift.expectedCash)}</dd>
          <dt>Kaspi за смену (только учёт)</dt>
          <dd className="num">{money(shift.kaspiSales)}</dd>
        </dl>
        <MoneyField
          label="Пересчитано наличных, ₸"
          value={raw}
          onChange={(v) => {
            setRaw(v)
            setConfirming(false)
          }}
          invalid={raw !== '' && counted === null}
        />
        {diff !== null && (
          <p className={'recon ' + (diff === 0 ? 'ok' : diff > 0 ? 'warn' : 'danger')} role="status">
            {diff === 0 ? 'Касса сходится' : diff > 0 ? `Излишек ${money(diff)}` : `Недостача ${money(-diff)}`}
          </p>
        )}
        <label className="field">
          Комментарий
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Необязательно" />
        </label>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button className={'btn' + (confirming ? ' danger' : '')} disabled={counted === null || busy}>
            {busy ? 'Закрытие…' : confirming ? 'Подтвердить закрытие' : 'Закрыть смену'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function OpenShift({ onDone, disabled }: { onDone: (s: Shift) => void; disabled: boolean }) {
  const notify = useStore((s) => s.notify)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const amount = parseMoney(raw)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (amount === null || busy) return
    setBusy(true)
    setError(null)
    try {
      const s = await api.openShift(amount, key)
      notify(`Смена #${s.number} открыта`, 'success')
      setKey(crypto.randomUUID())
      onDone(s)
    } catch (err) {
      setError(errorMessage(err))
    }
    setBusy(false)
  }

  return (
    <form className="openform" onSubmit={(e) => void submit(e)}>
      <label className="field grow">
        Размен в кассе на начало смены, ₸
        <input
          inputMode="decimal"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          aria-invalid={(raw !== '' && amount === null) || undefined}
          placeholder="Например, 20000"
        />
      </label>
      <button className="btn" disabled={amount === null || busy || disabled}>
        {busy ? 'Открытие…' : 'Открыть смену'}
      </button>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function ClosedResult({ shift, onDismiss }: { shift: Shift; onDismiss: () => void }) {
  const diff = shift.difference ?? 0
  return (
    <div className="closed">
      <div className="row wrap">
        <b>Смена #{shift.number} закрыта</b>
        <div className="sp" />
        <span className={'chip ' + (diff === 0 ? 'ok' : diff > 0 ? 'warn' : 'danger')}>
          {diff === 0 ? 'Касса сходится' : diff > 0 ? `Излишек ${money(diff)}` : `Недостача ${money(-diff)}`}
        </span>
      </div>
      <dl className="rc-sum">
        <dt>Ожидалось</dt>
        <dd className="num">{money(shift.expectedCash)}</dd>
        <dt>Пересчитано</dt>
        <dd className="num">{money(shift.countedCash ?? 0)}</dd>
        <dt>Kaspi</dt>
        <dd className="num">{money(shift.kaspiSales)}</dd>
      </dl>
      <button className="btn ghost sm" onClick={onDismiss}>
        Понятно
      </button>
    </div>
  )
}

function ShiftCard() {
  const online = useStore(isOnline)
  const current = useRemote(api.getCurrentShift, SHIFT_EVENTS)
  const [dialog, setDialog] = useState<MovementType | 'close' | null>(null)
  const [closed, setClosed] = useState<Shift | null>(null)
  const shift = current.data?.shift ?? null

  const done = () => {
    setDialog(null)
    emitLocal('shift:changed')
  }

  let body
  if (!current.data) {
    body =
      current.status === 'error' ? (
        <div className="state slim" role="alert">
          <span>{current.error}</span>
          <button className="btn ghost" onClick={current.reload}>
            Повторить
          </button>
        </div>
      ) : (
        <div className="state slim">Загрузка смены…</div>
      )
  } else if (!shift) {
    body = (
      <>
        {closed && <ClosedResult shift={closed} onDismiss={() => setClosed(null)} />}
        <OpenShift
          disabled={!online}
          onDone={() => {
            setClosed(null)
            emitLocal('shift:changed')
          }}
        />
      </>
    )
  } else {
    body = (
      <>
        <div className="trio">
          <div>
            <small>Размен (начало)</small>
            <b className="num">{money(shift.openingCash)}</b>
          </div>
          <div>
            <small>Наличные продажи</small>
            <b className="num">{money(shift.cashSales)}</b>
          </div>
          <div>
            <small>Kaspi за смену</small>
            <b className="num">{money(shift.kaspiSales)}</b>
          </div>
          <div>
            <small>Внесения / инкассации</small>
            <b className="num">
              {money(shift.deposits)} / {money(shift.withdrawals)}
            </b>
          </div>
          <div className="hl">
            <small>Наличные в кассе сейчас</small>
            <b className="num">{money(shift.expectedCash)}</b>
          </div>
          <div>
            <small>Чеков</small>
            <b className="num">{shift.checks}</b>
          </div>
        </div>
        {shift.movements.length > 0 && (
          <ul className="moves" aria-label="Движения наличных">
            {shift.movements.map((m) => (
              <li key={m.id}>
                <span className="muted num">{since(m.createdAt)}</span>
                <span className="grow">
                  {m.reason}
                  {m.by && <small className="muted"> · {m.by}</small>}
                </span>
                <b className={'num ' + (m.type === 'deposit' ? 'plus' : 'minus')}>
                  {m.type === 'deposit' ? '+' : '−'}
                  {money(m.amount)}
                </b>
              </li>
            ))}
          </ul>
        )}
        <div className="row wrap">
          <button className="btn ghost" disabled={!online} onClick={() => setDialog('deposit')}>
            Внесение
          </button>
          <button className="btn ghost" disabled={!online} onClick={() => setDialog('withdrawal')}>
            Инкассация
          </button>
          <div className="sp" />
          <button className="btn" disabled={!online} onClick={() => setDialog('close')}>
            Закрыть смену и сверить кассу
          </button>
        </div>
        {!online && <small className="muted">Операции со сменой доступны только онлайн</small>}
      </>
    )
  }

  return (
    <section className={'card' + (current.stale ? ' is-stale' : '')} aria-labelledby="shift-title">
      <div className="row wrap mb10">
        <h2 id="shift-title" className="m0">
          {shift ? `Смена #${shift.number}` : 'Кассовая смена'}
        </h2>
        <div className="sp" />
        {current.data && (
          <span className={'chip ' + (shift ? 'ok' : 'mute')}>
            {shift ? `Открыта ${businessDate(new Date(shift.openedAt)) === businessDate() ? 'в ' : ''}${since(shift.openedAt)}${shift.openedBy ? ' · ' + shift.openedBy : ''}` : 'Закрыта'}
          </span>
        )}
      </div>
      {body}
      {shift && dialog === 'close' && (
        <CloseDialog
          shift={shift}
          onClose={() => setDialog(null)}
          onDone={(s) => {
            setClosed(s)
            done()
          }}
        />
      )}
      {shift && (dialog === 'deposit' || dialog === 'withdrawal') && (
        <MoveDialog type={dialog} shift={shift} onClose={() => setDialog(null)} onDone={done} />
      )}
    </section>
  )
}

function HistoryCard() {
  const history = useRemote(lastShifts, ['shift:changed'])
  const rows = history.data?.filter((s) => s.status === 'closed') ?? []
  return (
    <section className="card" aria-labelledby="hist-title">
      <h3 id="hist-title">История смен</h3>
      {!history.data ? (
        <div className="state slim">{history.status === 'error' ? history.error : 'Загрузка…'}</div>
      ) : rows.length ? (
        <div className="hist">
          {rows.map((s) => (
            <div key={s.id} className="hrow">
              <b>#{s.number}</b>
              <span className="muted">
                {dayLabel(businessDate(new Date(s.openedAt)))} · {clock(s.openedAt)}–
                {s.closedAt ? clock(s.closedAt) : ''}
              </span>
              <span className="grow num">{money(s.cashSales + s.kaspiSales)}</span>
              <span className={'chip sm ' + (s.difference === 0 ? 'ok' : (s.difference ?? 0) > 0 ? 'warn' : 'danger')}>
                {signed(s.difference ?? 0)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="state slim">Закрытых смен пока нет</div>
      )}
    </section>
  )
}

function StaffCard() {
  const me = useAuth((s) => s.user)
  const notify = useStore((s) => s.notify)
  const online = useStore(isOnline)
  const staff = useRemote(api.getStaff, STAFF_EVENTS)
  const [busy, setBusy] = useState<string | null>(null)

  const change = async (p: StaffMember, patch: { role?: Role; isActive?: boolean }, question: string) => {
    if (!confirm(question)) return
    setBusy(p.id)
    try {
      await api.updateStaff(p.id, patch)
      notify(`${p.fullName}: изменения сохранены`, 'success')
      staff.reload()
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
    setBusy(null)
  }

  let body
  if (!staff.data) {
    body =
      staff.status === 'error' ? (
        <div className="state slim" role="alert">
          <span>{staff.error}</span>
          <button className="btn ghost" onClick={staff.reload}>
            Повторить
          </button>
        </div>
      ) : (
        <div className="state slim">Загрузка сотрудников…</div>
      )
  } else if (!staff.data.length) {
    body = <div className="state slim">Сотрудников нет. Добавьте их в Supabase Auth и таблицу profiles</div>
  } else {
    body = staff.data.map((p) => {
      const self = p.id === me?.id
      const locked = self || busy === p.id || !online
      return (
        <div className={'staff' + (p.isActive ? '' : ' off')} key={p.id}>
          <div className="who">
            <b>
              {p.fullName}
              {self && <small className="muted"> · это вы</small>}
            </b>
            <small className={p.online ? 'on' : 'muted'}>{seenLabel(p)}</small>
          </div>
          <select
            aria-label={`Роль: ${p.fullName}`}
            value={p.role}
            disabled={locked}
            onChange={(e) => {
              const role = e.target.value as Role
              void change(p, { role }, `Сменить роль «${p.fullName}» на «${ROLE_TITLE[role]}»?`)
            }}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_TITLE[r]}
              </option>
            ))}
          </select>
          <button
            className={'mini' + (p.isActive ? '' : ' ok')}
            disabled={locked}
            onClick={() =>
              void change(
                p,
                { isActive: !p.isActive },
                p.isActive ? `Отключить «${p.fullName}»? Войти он не сможет.` : `Включить «${p.fullName}»?`,
              )
            }
          >
            {p.isActive ? 'Отключить' : 'Включить'}
          </button>
        </div>
      )
    })
  }

  return (
    <section className="card" aria-labelledby="staff-title">
      <div className="row wrap mb10">
        <h3 id="staff-title" className="m0">
          Сотрудники и права доступа
        </h3>
        <div className="sp" />
        {staff.data && (
          <span className="chip soft">
            В сети: {staff.data.filter((p) => p.online).length} из {staff.data.filter((p) => p.isActive).length}
          </span>
        )}
      </div>
      {body}
    </section>
  )
}

function SyncCard() {
  const online = useStore(isOnline)
  const queue = useStore((s) => s.queue)
  const syncing = useStore((s) => s.syncing)
  const forced = useStore((s) => s.forcedOffline)
  const sync = useStore((s) => s.sync)
  const role = useAuth((s) => s.user?.role)
  const [result, setResult] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    setBusy(true)
    setResult(null)
    const r = await sync()
    const s = useStore.getState()
    await Promise.all([
      s.loadMenu(true),
      role !== 'cashier' ? s.loadKitchen() : undefined,
      role !== 'cook' ? s.loadJournal() : undefined,
    ])
    emitLocal('reconnect')
    setBusy(false)
    setFailed(r.failed || r.rejected > 0)
    if (r.failed) setResult(`Не удалось отправить очередь: ${r.error ?? 'нет связи с сервером'}. Операции остались на устройстве`)
    else if (r.rejected)
      setResult(`Сервер отклонил ${r.rejected} ${plural(r.rejected, ['операцию', 'операции', 'операций'])}`)
    else setResult((r.sent ? `Отправлено: ${r.sent}. ` : '') + 'Данные обновлены с сервера')
  }

  return (
    <section className="card" aria-labelledby="sync-title">
      <h3 id="sync-title">Связь и синхронизация</h3>
      <p className="sub">
        Без интернета чеки и операции кухни сохраняются на этом устройстве и отправляются автоматически, когда связь
        вернётся.
      </p>
      <div className="eq">
        <span>Подключение</span>
        <span className={'chip sm ' + (online ? 'ok' : 'warn')}>
          <span className="dot" />
          {!hasApi ? 'Демо без сервера' : online ? 'Онлайн' : 'Офлайн'}
        </span>
      </div>
      <div className="eq">
        <span>Операций в локальной очереди</span>
        <b className="num">{queue}</b>
      </div>
      <div className="eq">
        <span>Состояние</span>
        <span>{syncing ? 'Идёт синхронизация…' : queue ? 'Ждёт отправки' : 'Синхронизировано'}</span>
      </div>
      {result && (
        <p className={failed ? 'err' : 'muted'} role="status">
          {result}
        </p>
      )}
      {forced && (
        <p className="muted" role="status">
          Включён демонстрационный офлайн — нажмите «Офлайн» в шапке, чтобы вернуть связь
        </p>
      )}
      <button className="btn soft" disabled={!online || syncing || busy || !hasApi} onClick={() => void run()}>
        {syncing || busy ? 'Синхронизация…' : 'Синхронизировать сейчас'}
      </button>
    </section>
  )
}

export function Settings() {
  const role = useAuth((s) => s.user?.role)
  const shifts = role === 'cashier' || role === 'manager'
  return (
    <div className="set">
      <div className="col">
        {shifts && hasApi && <ShiftCard />}
        {role === 'manager' && hasApi && <StaffCard />}
        {!hasApi && (
          <div className="card">
            <div className="state slim">Смены и сотрудники доступны при подключённом сервере (VITE_API_URL)</div>
          </div>
        )}
      </div>
      <div className="col">
        <SyncCard />
        {role === 'manager' && hasApi && <HistoryCard />}
      </div>
    </div>
  )
}
