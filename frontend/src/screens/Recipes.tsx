import { useCallback, useRef, useState } from 'react'
import { AddMenuDishDialog } from '../components/AddMenuDishDialog'
import { TechCardEditor } from '../components/TechCardEditor'
import { api } from '../lib/api'
import { addDays, businessDate, dayLabel, money, moneyExact, NORM_LABEL, UNIT_LABEL } from '../lib/format'

function percent(n: number): string {
  return String(n).replace('.', ',') + '%'
}
import { useRemote } from '../lib/useRemote'
import type { Economics, RecipeDish, TechCard } from '../types'

const MENU_EVENTS = ['recipes:changed', 'menu:changed']
const CARD_EVENTS = ['recipes:changed']
const LOW_MARGIN = 40

function marginChip(e: Economics): string {
  if (e.marginPct === null) return 'mute'
  if (e.marginPct < 0) return 'danger'
  return e.marginPct < LOW_MARGIN ? 'warn' : 'ok'
}

function MarginTag({ e }: { e: Economics }) {
  if (e.cost === null) return <span className="chip sm mute">Нет техкарты</span>
  return (
    <span className={'chip sm ' + marginChip(e)}>
      {e.marginPct !== null && e.marginPct < 0 ? 'Убыток ' : '+'}
      {moneyExact(Math.abs(e.margin ?? 0))}
      {e.marginPct !== null ? ` · ${percent(Math.abs(e.marginPct))}` : ''}
    </span>
  )
}

function DishRow({ d, active, onPick }: { d: RecipeDish; active: boolean; onPick: () => void }) {
  return (
    <button className="rrow" aria-pressed={active} onClick={onPick}>
      <span className="nm">
        <b>{d.name}</b>
        <small>
          {d.category}
          {d.hasCard ? ` · ${d.ingredients} ингр.` : ''}
        </small>
      </span>
      <span className="nums">
        <b className="num">{money(d.price)}</b>
        <small className="num">{d.cost === null ? 'себест. —' : `себест. ${moneyExact(d.cost)}`}</small>
      </span>
      <MarginTag e={d} />
    </button>
  )
}

function CardView({ card, onEdit }: { card: TechCard; onEdit: () => void }) {
  const updated = card.updatedAt
    ? new Date(card.updatedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null
  const batch = card.batchPortions ?? 1
  if (!card.items.length) {
    return (
      <div className="state">
        <b>Техкарты пока нет</b>
        <span>Добавьте ингредиенты и нормы — себестоимость посчитается автоматически.</span>
        <button className="btn" onClick={onEdit}>
          Создать техкарту
        </button>
      </div>
    )
  }
  return (
    <>
      <table className="rc-lines tc">
        <thead>
          <tr>
            <th>Ингредиент</th>
            {batch > 1 && <th>На {batch} порц.</th>}
            <th>На 1 порц.</th>
            <th>Цена за ед.</th>
            <th>Стоимость</th>
          </tr>
        </thead>
        <tbody>
          {card.items.map((i) => (
            <tr key={i.ingredientId ?? i.name}>
              <td>{i.name}</td>
              {batch > 1 && (
                <td className="num">
                  {String(i.quantity).replace('.', ',')} {NORM_LABEL[i.unit]}
                </td>
              )}
              <td className="num">
                {String(i.perPortion ?? i.quantity).replace('.', ',')} {NORM_LABEL[i.unit]}
                {i.stocked === false && <small className="muted"> · не со склада</small>}
              </td>
              <td className="num">
                {i.unitCost === null || i.unitCost === undefined ? '—' : `${moneyExact(i.unitCost)}/${UNIT_LABEL[i.unit]}`}
              </td>
              <td className="num">{i.cost === null || i.cost === undefined ? '—' : moneyExact(Math.round((i.cost / batch) * 100) / 100)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={batch > 1 ? 4 : 3}>Себестоимость порции</td>
            <td className="num">
              <b>{moneyExact(card.cost ?? 0)}</b>
            </td>
          </tr>
        </tfoot>
      </table>
      {(card.outputGrams || card.notes || batch > 1) && (
        <p className="sub tcnote">
          {batch > 1 ? `Партия на ${batch} порц. ` : ''}
          {card.outputGrams ? `Выход: ${card.outputGrams} г. ` : ''}
          {card.notes}
        </p>
      )}
      <div className="row wrap">
        <small className="muted">
          {updated ? `Изменена ${updated}${card.updatedBy ? ' · ' + card.updatedBy : ''}` : ''}
        </small>
        <div className="sp" />
        <button className="btn soft" onClick={onEdit}>
          Изменить техкарту
        </button>
      </div>
    </>
  )
}

export function Recipes() {
  const today = businessDate()
  const tomorrow = addDays(today, 1)
  const [date, setDate] = useState(today)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const cardRef = useRef<HTMLElement>(null)

  const menu = useRemote(
    useCallback(() => api.getRecipeMenu(date), [date]),
    MENU_EVENTS,
  )
  const ready = menu.data?.date === date
  const dishes = ready && menu.data ? menu.data.dishes : []
  const selectedId = picked && dishes.some((d) => d.id === picked) ? picked : (dishes[0]?.id ?? null)
  const card = useRemote(
    useCallback(() => (selectedId ? api.getTechCard(selectedId) : Promise.resolve(null)), [selectedId]),
    CARD_EVENTS,
  )
  const current = card.data && card.data.dish.id === selectedId ? card.data : null

  const q = query.trim().toLowerCase()
  const visible = q ? dishes.filter((d) => d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)) : dishes
  const withCard = dishes.filter((d) => d.cost !== null)
  const avgMargin = withCard.length
    ? Math.round(withCard.reduce((n, d) => n + (d.marginPct ?? 0), 0) / withCard.length)
    : null

  const pick = (id: string) => {
    if (editing && id !== selectedId && !confirm('Изменения техкарты не сохранены. Перейти к другому блюду?')) return
    setPicked(id)
    setEditing(false)
    if (matchMedia('(max-width: 1000px)').matches) {
      requestAnimationFrame(() => cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
  }

  const switchDay = (next: string) => {
    if (next === date) return
    if (editing && !confirm('Изменения техкарты не сохранены. Переключить меню?')) return
    setEditing(false)
    setPicked(null)
    setDate(next)
  }

  let list
  if (menu.status === 'error' && !menu.data) {
    list = (
      <div className="state" role="alert">
        <b>Не удалось загрузить меню</b>
        <span>{menu.error}</span>
        <button className="btn ghost" onClick={() => void menu.reload()}>
          Повторить
        </button>
      </div>
    )
  } else if (!ready) {
    list = <div className="state">Загрузка меню…</div>
  } else if (!dishes.length) {
    list = (
      <div className="state">
        <b>Меню на {dayLabel(date, { day: 'numeric', month: 'long' })} пустое</b>
        <button className="btn soft" onClick={() => setAdding(true)}>
          + Добавить блюдо
        </button>
      </div>
    )
  } else if (!visible.length) {
    list = <div className="state">Ничего не найдено</div>
  } else {
    list = visible.map((d) => <DishRow key={d.id} d={d} active={d.id === selectedId} onPick={() => pick(d.id)} />)
  }

  let detail
  if (!selectedId) {
    detail = <div className="state">Выберите блюдо, чтобы увидеть техкарту</div>
  } else if (!current) {
    detail =
      card.status === 'error' ? (
        <div className="state" role="alert">
          <b>Техкарта недоступна</b>
          <span>{card.error}</span>
          <button className="btn ghost" onClick={() => void card.reload()}>
            Повторить
          </button>
        </div>
      ) : (
        <div className="state">Загрузка техкарты…</div>
      )
  } else if (editing) {
    detail = (
      <TechCardEditor
        key={current.dish.id}
        card={current}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false)
          void card.reload()
          void menu.reload()
        }}
      />
    )
  } else {
    detail = <CardView card={current} onEdit={() => setEditing(true)} />
  }

  return (
    <>
      <div className="mbar">
        <div className="seg days" role="group" aria-label="Меню на день">
          <button aria-pressed={date === today} onClick={() => switchDay(today)}>
            Сегодня · {dayLabel(today)}
          </button>
          <button aria-pressed={date === tomorrow} onClick={() => switchDay(tomorrow)}>
            Завтра · {dayLabel(tomorrow)}
          </button>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Поиск блюда"
          aria-label="Поиск блюда"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="sp" />
        {menu.stale && (
          <span className="chip warn" role="status">
            <span className="dot" />
            Данные не обновлены
          </span>
        )}
        <button className="btn soft" onClick={() => setAdding(true)} disabled={!ready}>
          + Блюдо в меню
        </button>
      </div>

      <div className="kpis two">
        <div className="kpi">
          <small>Блюд в меню</small>
          <b className="num">{ready ? dishes.length : '—'}</b>
          <small>{dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}</small>
        </div>
        <div className="kpi ok">
          <small>С техкартой</small>
          <b className="num">{ready ? `${withCard.length} / ${dishes.length}` : '—'}</b>
          <small>Без техкарты себестоимость не считается</small>
        </div>
        <div className="kpi">
          <small>Средняя наценка</small>
          <b className="num">{avgMargin === null ? '—' : percent(avgMargin)}</b>
          <small>Доля разницы в цене продажи</small>
        </div>
        <div className={'kpi' + (withCard.some((d) => (d.marginPct ?? 0) < LOW_MARGIN) ? ' warn' : '')}>
          <small>Низкая наценка (&lt; {LOW_MARGIN}%)</small>
          <b className="num">{ready ? withCard.filter((d) => (d.marginPct ?? 0) < LOW_MARGIN).length : '—'}</b>
          <small>
            {withCard
              .filter((d) => (d.marginPct ?? 0) < LOW_MARGIN)
              .map((d) => d.name)
              .join(', ') || 'Нет'}
          </small>
        </div>
      </div>

      <div className="recipes">
        <section className="card" aria-labelledby="rlist-title">
          <h2 id="rlist-title" className="mb10">
            Меню на {date === today ? 'сегодня' : 'завтра'}
          </h2>
          <div className="rlist">{list}</div>
        </section>
        <section className="card" ref={cardRef} aria-labelledby="tc-title" aria-busy={card.status === 'loading'}>
          {current ? (
            <>
              <div className="row wrap tchead">
                <div>
                  <h2 id="tc-title">{current.dish.name}</h2>
                  <p className="sub m0">
                    {current.dish.category}
                    {current.dish.description ? ' · ' + current.dish.description : ''}
                  </p>
                </div>
                <div className="sp" />
                {!editing && <MarginTag e={current} />}
              </div>
              {!editing && (
                <div className="econ">
                  <div>
                    <small>Цена продажи</small>
                    <b className="num">{money(current.dish.price)}</b>
                  </div>
                  <div>
                    <small>Себестоимость</small>
                    <b className="num">{current.cost === null ? '—' : moneyExact(current.cost)}</b>
                  </div>
                  <div>
                    <small>Разница</small>
                    <b className={'num' + ((current.margin ?? 0) < 0 ? ' neg' : '')}>
                      {current.margin === null ? '—' : moneyExact(current.margin)}
                    </b>
                  </div>
                </div>
              )}
            </>
          ) : (
            <h2 id="tc-title" className="mb10">
              Техкарта
            </h2>
          )}
          {detail}
        </section>
      </div>

      {adding && (
        <AddMenuDishDialog
          date={date}
          onClose={() => setAdding(false)}
          onDone={(id) => {
            setAdding(false)
            setPicked(id)
            setEditing(false)
            void menu.reload()
          }}
        />
      )}
    </>
  )
}
