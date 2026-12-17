import { CASH_PRESETS } from '../data/seed'
import { api } from '../lib/api'
import { money, plural } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import { cartTotal, findDish, isOnline, useStore } from '../store/useStore'
import type { PayMethod } from '../types'

const METHODS: { id: PayMethod; title: string }[] = [
  { id: 'cash', title: 'Наличные' },
  { id: 'kaspi', title: 'Kaspi' },
]

const SHIFT_EVENTS = ['shift:changed']

export function CheckPanel() {
  const s = useStore()
  const total = cartTotal(s)
  const portions = s.cart.reduce((n, l) => n + l.qty, 0)
  const short = s.method === 'cash' && s.received < total
  const shift = useRemote(api.getCurrentShift, SHIFT_EVENTS)
  const noShift = isOnline(s) && !shift.stale && shift.data !== null && !shift.data.shift
  const overStock = s.cart.find((l) => (findDish(s, l.id)?.stock ?? 0) < l.qty)
  const disabled = !s.cart.length || short || s.paying || noShift || !!overStock

  return (
    <aside className="card check" aria-label="Текущий чек">
      <div className="row">
        <div>
          <h3>Чек #{s.checkNo}</h3>
          <p className="sub m0">
            {s.cart.length} {plural(s.cart.length, ['позиция', 'позиции', 'позиций'])} · {portions} порц.
          </p>
        </div>
        <div className="sp" />
        <button className="btn ghost" disabled={!s.cart.length || s.paying} onClick={s.clearCart}>
          Очистить
        </button>
      </div>

      <div className="lines">
        {s.cart.length ? (
          s.cart.map((l) => {
            const d = findDish(s, l.id)
            if (!d) return null
            return (
              <div className="line" key={l.id}>
                <span className="n">{d.name}</span>
                <button className="step" aria-label={`Убрать одну порцию: ${d.name}`} onClick={() => s.decrement(l.id)}>
                  −
                </button>
                <b className="num">{l.qty}</b>
                <button className="step" aria-label={`Добавить порцию: ${d.name}`} onClick={() => s.addToCart(l.id)}>
                  +
                </button>
                <b className="num" style={{ minWidth: 64, textAlign: 'right' }}>
                  {money(d.price * l.qty)}
                </b>
              </div>
            )
          })
        ) : (
          <div className="empty">Чек пуст. Нажмите «+ В чек» на блюде.</div>
        )}
      </div>

      <div className="seg" role="group" aria-label="Способ оплаты">
        {METHODS.map((m) => (
          <button key={m.id} aria-pressed={s.method === m.id} onClick={() => s.setMethod(m.id)}>
            {m.title}
          </button>
        ))}
      </div>

      <div className="pay">
        {s.method === 'cash' ? (
          <>
            <label className="amount">
              <span className="muted">Получено наличными</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={100}
                placeholder="0"
                value={s.received || ''}
                aria-invalid={s.cart.length > 0 && short}
                onChange={(e) => s.setReceived(e.target.valueAsNumber)}
              />
            </label>
            <div className="quick">
              {CASH_PRESETS.map((v) => (
                <button key={v} aria-pressed={s.received === v} onClick={() => s.setReceived(v)}>
                  {money(v)}
                </button>
              ))}
            </div>
            <button className="btn ghost" disabled={!total} onClick={() => s.setReceived(total)}>
              Без сдачи · {money(total)}
            </button>
            <div className={'change' + (short ? ' bad' : '')}>
              <span>{short ? 'Не хватает' : 'Сдача покупателю'}</span>
              <b className="num">{money(Math.abs(s.received - total))}</b>
            </div>
          </>
        ) : (
          <p className="sub m0 center">
            Оплата через Kaspi учитывается вручную: убедитесь, что перевод пришёл, и подтвердите чек.
          </p>
        )}
      </div>

      <div className="total">
        <span>Итого к оплате</span>
        <b className="num">{money(total)}</b>
      </div>
      {noShift && <p className="err">Смена не открыта — продажи заблокированы. Откройте смену в «Настройках».</p>}
      {!noShift && overStock && (
        <p className="err">
          «{findDish(s, overStock.id)?.name ?? 'Блюдо'}»: в наличии {Math.max(0, findDish(s, overStock.id)?.stock ?? 0)} порц.
        </p>
      )}
      <button
        className={'btn block big' + (s.method === 'kaspi' ? ' kaspi' : '')}
        disabled={disabled}
        aria-busy={s.paying}
        onClick={() => void s.pay()}
      >
        {s.paying ? 'Сохранение…' : `Подтвердить · ${money(total)}`}
      </button>
    </aside>
  )
}
