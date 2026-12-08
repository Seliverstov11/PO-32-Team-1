import { useEffect, useRef, useState } from 'react'
import { AddDishDialog } from '../components/AddDishDialog'
import { plural, RESTOCK_BATCH, stockState } from '../lib/format'
import { useStore } from '../store/useStore'
import type { Dish, StockState } from '../types'

const STATE_CHIP: Record<StockState, string> = { ok: 'ok', low: 'warn', stop: 'danger' }

function stateLabel(d: Dish, state: StockState): string {
  if (state === 'low') return `Мало · ${d.stock} шт.`
  if (state === 'ok') return 'В наличии'
  return d.available ? 'Закончилось' : 'Стоп-лист'
}

export function Kitchen() {
  const dishes = useStore((s) => s.dishes)
  const status = useStore((s) => s.menuStatus)
  const error = useStore((s) => s.menuError)
  const kitchen = useStore((s) => s.kitchen)
  const kitchenStatus = useStore((s) => s.kitchenStatus)
  const kitchenError = useStore((s) => s.kitchenError)
  const loadMenu = useStore((s) => s.loadMenu)
  const loadKitchen = useStore((s) => s.loadKitchen)
  const restock = useStore((s) => s.restock)
  const setAvailability = useStore((s) => s.setAvailability)
  const [busy, setBusy] = useState<number | null>(null)
  const [flash, setFlash] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  const list = dishes.filter((d) => !d.combo)
  const sold = dishes.reduce((n, d) => n + d.sold, 0)
  const left = list.reduce((n, d) => n + (d.available ? Math.max(0, d.stock) : 0), 0)
  const low = list.filter((d) => stockState(d) === 'low')
  const stop = list.filter((d) => stockState(d) === 'stop')

  const run = async (id: number, action: () => Promise<boolean>) => {
    if (busy !== null) return
    setBusy(id)
    const ok = await action()
    setBusy(null)
    if (!ok) return
    setFlash(id)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 1200)
  }

  let rows
  if (status === 'loading' || status === 'idle') {
    rows = <div className="state">Загрузка меню дня…</div>
  } else if (status === 'error') {
    rows = (
      <div className="state" role="alert">
        <b>Не удалось загрузить меню</b>
        <span>{error}</span>
        <button className="btn ghost" onClick={() => void loadMenu()}>
          Повторить
        </button>
      </div>
    )
  } else if (!list.length) {
    rows = <div className="state">В меню дня пока нет блюд. Добавьте первое.</div>
  } else {
    rows = list.map((d) => {
      const state = stockState(d)
      const total = d.sold + Math.max(0, d.stock)
      const pct = total ? Math.round((Math.max(0, d.stock) / total) * 100) : 0
      return (
        <div className={'prow' + (flash === d.id ? ' flash' : '')} key={d.id}>
          <span className="nm">{d.name}</span>
          <div className={'meter ' + state}>
            <small className="num">
              Продано: {d.sold} · Осталось: {Math.max(0, d.stock)}
            </small>
            <i role="meter" aria-label={`Остаток: ${pct}%`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <u style={{ width: pct + '%' }} />
            </i>
          </div>
          <span className={'chip sm ' + STATE_CHIP[state]}>{stateLabel(d, state)}</span>
          <div className="acts">
            <button className="mini" disabled={busy !== null} onClick={() => void run(d.id, () => restock(d.id))}>
              +{RESTOCK_BATCH} порц.
            </button>
            {d.available ? (
              <button
                className="mini stop"
                disabled={busy !== null}
                onClick={() => void run(d.id, () => setAvailability(d.id, false))}
              >
                Стоп
              </button>
            ) : (
              <button
                className="mini ok"
                disabled={busy !== null}
                onClick={() => void run(d.id, () => setAvailability(d.id, true))}
              >
                Вернуть
              </button>
            )}
          </div>
        </div>
      )
    })
  }

  let plan
  if (kitchenStatus === 'loading' || kitchenStatus === 'idle') {
    plan = <div className="state">Загрузка плана…</div>
  } else if (kitchenStatus === 'error') {
    plan = (
      <div className="state" role="alert">
        <b>План недоступен</b>
        <span>{kitchenError}</span>
        <button className="btn ghost" onClick={() => void loadKitchen()}>
          Повторить
        </button>
      </div>
    )
  } else if (!kitchen?.recommendations.length) {
    plan = <div className="state">Рекомендаций пока нет.</div>
  } else {
    plan = kitchen.recommendations.map((r) => (
      <div key={r.id} className={'tip ' + (r.urgent ? 'w' : 'n')}>
        <b>
          {r.urgent && <span className="sr">Срочно: </span>}
          {r.title}
          {r.portions ? ` (+${r.portions} порц.)` : ''}
        </b>
        <span>{r.reason}</span>
      </div>
    ))
  }

  const next = kitchen?.nextBreak

  return (
    <>
      <div className="kpis">
        <div className="kpi">
          <small>Продано за смену</small>
          <b className="num">{sold} порц.</b>
          <small>{kitchen ? `План на день: ${kitchen.dailyPlan}` : 'План на день не задан'}</small>
        </div>
        <div className="kpi ok">
          <small>Осталось на раздаче</small>
          <b className="num">{left} порц.</b>
          <small>Обновляется с каждой продажей</small>
        </div>
        <div className="kpi warn">
          <small>Скоро закончатся (&lt; 5)</small>
          <b className="num">
            {low.length} {plural(low.length, ['блюдо', 'блюда', 'блюд'])}
          </b>
          <small>{low.map((d) => `${d.name} (${d.stock})`).join(', ') || 'Нет'}</small>
        </div>
        <div className="kpi danger">
          <small>В стоп-листе</small>
          <b className="num">
            {stop.length} {plural(stop.length, ['позиция', 'позиции', 'позиций'])}
          </b>
          <small>{stop.map((d) => d.name).join(', ') || 'Нет'}</small>
        </div>
      </div>

      <div className="kitchen">
        <section className="card" aria-labelledby="portions-title">
          <div className="row head">
            <h2 id="portions-title">Контроль порций на сегодня</h2>
            <div className="sp" />
            <button className="btn soft" onClick={() => setAdding(true)} disabled={status !== 'ready'}>
              + Добавить блюдо в меню дня
            </button>
          </div>
          {rows}
        </section>
        <aside className="card" aria-labelledby="plan-title">
          <h2 id="plan-title">План на следующую перемену</h2>
          {next && (
            <p className="sub">
              {next.title} {next.time}
              {next.visitors ? ` · ~${next.visitors} посетителей` : ''}
            </p>
          )}
          {plan}
        </aside>
      </div>
      <AddDishDialog open={adding} onClose={() => setAdding(false)} />
    </>
  )
}
