import { useState } from 'react'
import { api } from '../lib/api'
import { dayLabel, money, plural } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import type { ManagerReport, PeriodStats, StockState } from '../types'

type Period = 'shift' | 'week'

const EVENTS = ['sales:new', 'sales:updated', 'menu:stock', 'menu:changed']
const STATE_CHIP: Record<StockState, string> = { ok: 'ok', low: 'warn', stop: 'danger' }
const STATE_LABEL: Record<StockState, string> = { ok: 'В наличии', low: 'Мало', stop: 'Стоп' }

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

function shortMoney(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace('.', ',') + ' млн'
  if (n >= 1000) return Math.round(n / 1000) + 'к'
  return String(Math.round(n))
}

function RevenueChart({ report }: { report: ManagerReport }) {
  const days = report.week.days
  const max = Math.max(...days.map((d) => d.revenue), 1)
  return (
    <>
      <div className="bars" role="img" aria-label="Выручка по дням за 7 дней">
        {days.map((d) => {
          const today = d.date === report.date
          const tip = `${dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${money(d.revenue)}, ${d.checks} ${plural(d.checks, ['чек', 'чека', 'чеков'])}`
          return (
            <div key={d.date} className={today ? 'now' : ''} title={tip} tabIndex={0} aria-label={tip}>
              <b className="num">{d.revenue ? shortMoney(d.revenue) : '—'}</b>
              <u style={{ height: d.revenue ? Math.max((d.revenue / max) * 100, 2) + '%' : 0 }} />
              <span>{dayLabel(d.date, { weekday: 'short', day: 'numeric' })}</span>
            </div>
          )
        })}
      </div>
      <div className="sr">
        <table>
          <caption>Выручка по дням</caption>
          <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th>{d.date}</th>
              <td>{money(d.revenue)}</td>
              <td>{d.checks}</td>
            </tr>
          ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Payments({ stats }: { stats: PeriodStats }) {
  const total = stats.payments.cash + stats.payments.kaspi
  if (!total) return <div className="state slim">Оплат за период нет</div>
  const kaspi = pct(stats.payments.kaspi, total)
  return (
    <div className="paysplit">
      <div className="split" aria-hidden="true">
        {stats.payments.cash > 0 && <i className="cash" style={{ flexGrow: stats.payments.cash }} />}
        {stats.payments.kaspi > 0 && <i className="kaspi" style={{ flexGrow: stats.payments.kaspi }} />}
      </div>
      <div className="legend">
        <span>
          <i className="cash" />
          Наличные · <b className="num">{money(stats.payments.cash)}</b> ({100 - kaspi}%)
        </span>
        <span>
          <i className="kaspi" />
          Kaspi · <b className="num">{money(stats.payments.kaspi)}</b> ({kaspi}%)
        </span>
      </div>
    </div>
  )
}

function TopDishes({ stats }: { stats: PeriodStats }) {
  if (!stats.top.length) return <div className="state slim">Продаж за период нет</div>
  const max = stats.top[0].portions || 1
  return (
    <ol className="top5">
      {stats.top.map((d) => (
        <li key={d.dishId ?? d.name}>
          <span className="nm">{d.name}</span>
          <span className="num muted">{d.portions} порц.</span>
          <b className="num">{money(d.revenue)}</b>
          <i aria-hidden="true">
            <u style={{ width: (d.portions / max) * 100 + '%' }} />
          </i>
        </li>
      ))}
    </ol>
  )
}

export function Manager() {
  const report = useRemote(api.getManagerReport, EVENTS)
  const [period, setPeriod] = useState<Period>('shift')
  const r = report.data

  if (!r) {
    if (report.status === 'error') {
      return (
        <div className="card">
          <div className="state" role="alert">
            <b>Не удалось загрузить показатели</b>
            <span>{report.error}</span>
            <button className="btn ghost" onClick={() => void report.reload()}>
              Повторить
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="card">
        <div className="state">Загрузка показателей…</div>
      </div>
    )
  }

  const stats = period === 'shift' ? r.shift : r.week
  const time = new Date(r.generatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  const range = `${dayLabel(r.week.from)} — ${dayLabel(r.week.to)}`

  return (
    <div className={report.stale ? 'is-stale' : ''}>
      <div className="mbar">
        <h2 className="m0">Сводка за {dayLabel(r.date, { day: 'numeric', month: 'long' })}</h2>
        <div className="sp" />
        {report.stale ? (
          <span className="chip warn" role="status">
            <span className="dot" />
            Не обновлено с {time}
            {report.error ? ` · ${report.error}` : ' · нет связи'}
          </span>
        ) : (
          <span className="chip ok">
            <span className="dot" />
            Актуально на {time}
          </span>
        )}
        <button className="btn ghost" onClick={() => void report.reload()}>
          Обновить
        </button>
      </div>

      <div className="kpis five">
        <div className="kpi ok">
          <small>Выручка за смену</small>
          <b className="num">{money(r.shift.revenue)}</b>
          <small>Без отменённых чеков</small>
        </div>
        <div className="kpi">
          <small>Выручка за 7 дней</small>
          <b className="num">{money(r.week.revenue)}</b>
          <small>{range}</small>
        </div>
        <div className="kpi">
          <small>Чеков за смену</small>
          <b className="num">{r.shift.checks}</b>
          <small>За неделю: {r.week.checks}</small>
        </div>
        <div className="kpi">
          <small>Средний чек</small>
          <b className="num">{r.shift.checks ? money(r.shift.avgCheck) : '—'}</b>
          <small>За неделю: {r.week.checks ? money(r.week.avgCheck) : '—'}</small>
        </div>
        <div className={'kpi' + (r.shift.cancelled.count ? ' danger' : '')}>
          <small>Отменено чеков</small>
          <b className="num">{r.shift.cancelled.count}</b>
          <small>
            {r.shift.cancelled.count ? `На сумму ${money(r.shift.cancelled.amount)}` : 'За смену отмен нет'}
          </small>
        </div>
      </div>

      <div className="mgr">
        <section className="card" aria-labelledby="rev-title">
          <div className="row wrap">
            <h3 id="rev-title">Выручка по дням</h3>
            <div className="sp" />
            <small className="muted">{range}</small>
          </div>
          <RevenueChart report={r} />
        </section>

        <section className="card" aria-labelledby="mix-title">
          <div className="row wrap mb10">
            <h3 id="mix-title">Продажи</h3>
            <div className="sp" />
            <div className="seg small" role="group" aria-label="Период">
              <button aria-pressed={period === 'shift'} onClick={() => setPeriod('shift')}>
                Смена
              </button>
              <button aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>
                7 дней
              </button>
            </div>
          </div>
          <h4 className="lbl">Способы оплаты</h4>
          <Payments stats={stats} />
          <h4 className="lbl">Топ-5 блюд по порциям</h4>
          <TopDishes stats={stats} />
        </section>
      </div>

      <section className="card" aria-labelledby="stock-title">
        <div className="row wrap mb10">
          <h3 id="stock-title">Готовые порции на раздаче</h3>
          <div className="sp" />
          <span className="chip soft">
            Осталось: <b className="num">{r.stock.left}</b> порц.
          </span>
          <span className={'chip ' + (r.stock.stopList.length ? 'danger' : 'mute')}>
            Стоп-лист: {r.stock.stopList.length ? r.stock.stopList.map((d) => d.name).join(', ') : 'пусто'}
          </span>
        </div>
        {r.stock.items.length ? (
          <div className="stockgrid">
            {r.stock.items.map((d) => (
              <div key={d.id} className={'sitem ' + d.state}>
                <span className="nm">{d.name}</span>
                <b className="num">{d.stock}</b>
                <span className={'chip sm ' + STATE_CHIP[d.state]}>{STATE_LABEL[d.state]}</span>
                <small className="muted">Продано: {d.sold}</small>
              </div>
            ))}
          </div>
        ) : (
          <div className="state slim">В меню дня нет блюд</div>
        )}
      </section>
    </div>
  )
}
