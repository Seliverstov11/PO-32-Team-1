import { api } from '../lib/api'
import { clock, dayLabel, money } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import { isOnline, useStore } from '../store/useStore'
import type { MobileReport } from '../types'

const EVENTS = ['sales:new', 'sales:updated', 'menu:stock', 'menu:changed', 'kitchen:overview', 'shift:changed']

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

function Breaks({ r }: { r: MobileReport }) {
  if (!r.breaks.length) return <p className="muted m0">Перемены на сегодня не запланированы</p>
  const max = Math.max(...r.breaks.map((b) => Math.max(b.checks, b.expected ?? 0)), 1)
  return (
    <>
      <div className="pbars" role="img" aria-label="Чеки по переменам">
        {r.breaks.map((b) => {
          const tip = `${b.title}, ${b.time}: ${b.checks} чек.${b.expected ? `, ожидалось ${b.expected} чел.` : ''}`
          return (
            <div key={b.time + b.title} className={b.status} title={tip}>
              <b className="num">{b.status === 'next' ? '—' : b.checks}</b>
              <span className="col">
                {b.expected ? <em style={{ height: (b.expected / max) * 100 + '%' }} /> : null}
                <u style={{ height: (b.checks / max) * 100 + '%' }} />
              </span>
              <span>{b.time}</span>
            </div>
          )
        })}
      </div>
      <small className="muted">Чеки за 30 минут от начала перемены · пунктир — ожидалось гостей</small>
    </>
  )
}

export function Phone() {
  const online = useStore(isOnline)
  const report = useRemote(api.getMobileReport, EVENTS)
  const r = report.data

  let body
  if (!r) {
    body =
      report.status === 'error' ? (
        <div className="state slim" role="alert">
          <b>Нет данных</b>
          <span>{report.error}</span>
          <button className="btn ghost" onClick={report.reload}>
            Повторить
          </button>
        </div>
      ) : (
        <div className="state slim">Загрузка…</div>
      )
  } else {
    const paid = r.shift.payments.cash + r.shift.payments.kaspi
    const kaspi = pct(r.shift.payments.kaspi, paid)
    const alerts = [
      ...r.kitchen.stopList.map((d) => ({ ...d, stop: true })),
      ...r.kitchen.lowStock.map((d) => ({ ...d, stop: false })),
    ]
    const planPct = pct(r.kitchen.sold, r.kitchen.dailyPlan)
    body = (
      <div className={report.stale ? 'is-stale' : ''}>
        <div className="hero">
          <small>Выручка за смену</small>
          <b className="num">{money(r.shift.revenue)}</b>
          <div>
            <span>{paid ? `Нал ${100 - kaspi}% · Kaspi ${kaspi}%` : 'Оплат пока нет'}</span>
            {r.shift.cancelled.count > 0 && <span>Отмен: {r.shift.cancelled.count}</span>}
          </div>
        </div>
        <div className="duo">
          <div className="kpi">
            <small>Чеков сегодня</small>
            <b className="num">{r.shift.checks}</b>
          </div>
          <div className="kpi">
            <small>Средний чек</small>
            <b className="num">{r.shift.checks ? money(r.shift.avgCheck) : '—'}</b>
          </div>
          <div className="kpi">
            <small>За 7 дней</small>
            <b className="num">{money(r.week.revenue)}</b>
            <small>
              {dayLabel(r.week.from)} — {dayLabel(r.week.to)}
            </small>
          </div>
          <div className="kpi">
            <small>Чеков за 7 дней</small>
            <b className="num">{r.week.checks}</b>
            <small>Средний {r.week.checks ? money(r.week.avgCheck) : '—'}</small>
          </div>
        </div>
        <div className="pb">
          <div className="row">
            <h3 className="m0">Касса</h3>
            <div className="sp" />
            <span className={'chip xs ' + (r.cashShift ? 'ok' : 'mute')}>
              {r.cashShift ? `Смена #${r.cashShift.number} с ${clock(r.cashShift.openedAt)}` : 'Смена закрыта'}
            </span>
          </div>
          {r.cashShift && (
            <div className="mrow">
              <span>Наличные в кассе</span>
              <b className="num">{money(r.cashShift.expectedCash)}</b>
            </div>
          )}
        </div>
        <div className="pb">
          <h3 className="m0">Нагрузка по переменам</h3>
          <Breaks r={r} />
        </div>
        <div className="pb">
          <div className="row">
            <h3 className="m0">Кухня</h3>
            <div className="sp" />
            {r.kitchen.urgent > 0 && <span className="chip xs danger">Срочно: {r.kitchen.urgent}</span>}
          </div>
          <div className="mrow">
            <span>Продано порций</span>
            <b className="num">
              {r.kitchen.sold}
              {r.kitchen.dailyPlan ? ` из ${r.kitchen.dailyPlan} (${planPct}%)` : ''}
            </b>
          </div>
          <div className="mrow">
            <span>Осталось на раздаче</span>
            <b className="num">{r.kitchen.left} порц.</b>
          </div>
          {r.kitchen.nextBreak && (
            <div className="mrow">
              <span>Следующая: {r.kitchen.nextBreak.title}</span>
              <b className="num">{r.kitchen.nextBreak.time}</b>
            </div>
          )}
          {alerts.map((d) => (
            <div className="mrow" key={d.id}>
              <span>{d.name}</span>
              <span className={'chip xs ' + (d.stop ? 'danger' : 'warn')}>
                {d.stop ? 'Стоп-лист' : `Мало: ${d.stock} порц.`}
              </span>
            </div>
          ))}
          {!alerts.length && <p className="muted m0">Все блюда в наличии</p>}
        </div>
      </div>
    )
  }

  return (
    <div className="phones">
      <div className="phone">
        <div className="hd">
          <div>
            <h3 className="m0">Столовая «Перемена»</h3>
            <small>
              Сводка заведующей
              {r ? ' · ' + dayLabel(r.date, { day: 'numeric', month: 'long' }) : ''}
              {r ? ' · ' + clock(r.generatedAt) : ''}
            </small>
          </div>
          <div className="sp" />
          <button
            className={'chip ' + (online && !report.stale ? 'ok' : 'warn')}
            onClick={report.reload}
            title="Обновить"
          >
            <span className="dot" />
            {online ? (report.stale ? 'Устарело' : 'Онлайн') : 'Офлайн'}
          </button>
        </div>
        {body}
      </div>
    </div>
  )
}
