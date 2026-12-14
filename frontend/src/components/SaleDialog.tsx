import { useEffect, useRef, useState, type FormEvent } from 'react'
import { errorMessage } from '../lib/api'
import { clock, money, saleLabel } from '../lib/format'
import { useStore } from '../store/useStore'
import type { SaleDetail, SaleSummary } from '../types'
import { SaleStatusChip } from './SaleStatusChip'

interface Props {
  sale: SaleSummary
  cancel: boolean
  onClose: () => void
}

const REASONS = ['Ошибка кассира', 'Покупатель отказался', 'Блюдо закончилось', 'Возврат блюда']

const METHOD_TITLE = { cash: 'Наличные', kaspi: 'Kaspi' } as const

export function SaleDialog({ sale, cancel, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const getSale = useStore((s) => s.getSale)
  const cancelSale = useStore((s) => s.cancelSale)
  const current = useStore(
    (s) =>
      s.journal.find((j) => j.idempotencyKey === sale.idempotencyKey) ??
      s.localSales.find((l) => l.idempotencyKey === sale.idempotencyKey) ??
      sale,
  )
  const [detail, setDetail] = useState<SaleDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [confirming, setConfirming] = useState(cancel)
  const [reason, setReason] = useState(REASONS[0])
  const [other, setOther] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const { status, cancelQueued } = current

  useEffect(() => {
    let alive = true
    getSale(current)
      .then((d) => {
        if (!alive) return
        setDetail(d)
        setError(null)
      })
      .catch((e: unknown) => {
        if (alive) setError(errorMessage(e))
      })
    return () => {
      alive = false
    }
  }, [current, getSale, attempt, status, cancelQueued])

  const finalReason = reason === 'other' ? other.trim() : reason
  const view = detail ? { ...detail, ...current, cancellation: detail.cancellation } : null
  const cancelled = view?.status === 'cancelled' || view?.sync === 'rejected'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || cancelled || !finalReason) return
    setSaving(true)
    const ok = await cancelSale(current, finalReason)
    setSaving(false)
    if (ok) setConfirming(false)
  }

  let body
  if (error && !view) {
    body = (
      <div className="state" role="alert">
        <b>Не удалось загрузить чек</b>
        <span>{error}</span>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setError(null)
            setAttempt((n) => n + 1)
          }}
        >
          Повторить
        </button>
      </div>
    )
  } else if (!view) {
    body = <div className="state">Загрузка чека…</div>
  } else {
    body = (
      <>
        <div className="row wrap rc-meta">
          <span className="muted">
            {clock(view.createdAt)} · {METHOD_TITLE[view.paymentMethod]}
            {view.cashier ? ` · ${view.cashier}` : ''}
          </span>
          <div className="sp" />
          <SaleStatusChip sale={view} />
        </div>
        {view.sync === 'rejected' && (
          <p className="sub danger-text" role="alert">
            Сервер не принял чек: {view.rejectReason ?? 'неизвестная ошибка'}. Пробейте заказ заново или верните деньги.
          </p>
        )}
        <table className="rc-lines">
          <thead>
            <tr>
              <th scope="col">Блюдо</th>
              <th scope="col">Кол-во</th>
              <th scope="col">Цена</th>
              <th scope="col">Сумма</th>
            </tr>
          </thead>
          <tbody>
            {view.lines.map((l, i) => (
              <tr key={`${l.dishId ?? l.name}-${i}`}>
                <td>{l.name}</td>
                <td className="num">{l.quantity}</td>
                <td className="num">{money(l.unitPrice)}</td>
                <td className="num">{money(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="rc-sum">
          {view.subtotal !== view.total && (
            <>
              <dt>Сумма заказа</dt>
              <dd className="num">{money(view.subtotal)}</dd>
            </>
          )}
          <dt>Итого</dt>
          <dd className="num big">{money(view.total)}</dd>
          {view.paymentMethod === 'cash' && view.receivedAmount !== null && (
            <>
              <dt>Получено</dt>
              <dd className="num">{money(view.receivedAmount)}</dd>
              <dt>Сдача</dt>
              <dd className="num">{money(view.changeAmount)}</dd>
            </>
          )}
        </dl>
        {cancelled && view.cancellation && (
          <div className="tip w">
            <b>
              Возврат {clock(view.cancellation.at)}
              {view.cancellation.by ? ` · ${view.cancellation.by}` : ''}
            </b>
            <span>
              {view.cancellation.reason ?? 'Причина не указана'}
              {view.cancelQueued ? ' · ждёт отправки на сервер' : ''}
            </span>
          </div>
        )}
        {!cancelled && confirming && (
          <fieldset className="rc-cancel">
            <legend>Причина возврата</legend>
            {REASONS.map((r) => (
              <label key={r} className="radio">
                <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />
                {r}
              </label>
            ))}
            <label className="radio">
              <input type="radio" name="reason" checked={reason === 'other'} onChange={() => setReason('other')} />
              Другое
            </label>
            {reason === 'other' && (
              <input
                className="rc-other"
                maxLength={200}
                placeholder="Опишите причину"
                value={other}
                aria-label="Другая причина"
                aria-invalid={!finalReason}
                onChange={(e) => setOther(e.target.value)}
              />
            )}
            <p className="sub m0">
              Чек получит статус «Возврат» и не войдёт в выручку. Деньги возвращаются вручную: наличными из кассы или
              переводом Kaspi.
            </p>
          </fieldset>
        )}
      </>
    )
  }

  return (
    <dialog ref={ref} className="modal wide" aria-labelledby="sale-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="sale-title">Чек {saleLabel(current)}</h2>
        {body}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Закрыть
          </button>
          {view && !cancelled && !confirming && (
            <button type="button" className="btn danger" onClick={() => setConfirming(true)}>
              Возврат
            </button>
          )}
          {view && !cancelled && confirming && (
            <button type="submit" className="btn danger" disabled={saving || !finalReason}>
              {saving ? 'Оформляем…' : `Оформить возврат · ${money(view.total)}`}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
