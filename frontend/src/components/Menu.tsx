import { useState } from 'react'
import { COMBO_ID } from '../data/seed'
import { money } from '../lib/format'
import { findDish, useStore } from '../store/useStore'
import { DishCard } from './DishCard'

const ALL = 'Все'

export function Menu() {
  const dishes = useStore((s) => s.dishes)
  const cart = useStore((s) => s.cart)
  const status = useStore((s) => s.menuStatus)
  const error = useStore((s) => s.menuError)
  const loadMenu = useStore((s) => s.loadMenu)
  const addToCart = useStore((s) => s.addToCart)
  const [category, setCategory] = useState(ALL)
  const [query, setQuery] = useState('')

  const categories = [ALL, ...new Set(dishes.map((d) => d.category))]
  const list = dishes.filter(
    (d) => (category === ALL || d.category === category) && d.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const combo = findDish({ dishes }, COMBO_ID)

  let content
  if (status === 'loading' || status === 'idle') {
    content = <div className="state">Загрузка меню…</div>
  } else if (status === 'error') {
    content = (
      <div className="state" role="alert">
        <b>Не удалось загрузить меню</b>
        <span>{error}</span>
        <button className="btn ghost" onClick={() => void loadMenu()}>
          Повторить
        </button>
      </div>
    )
  } else if (!dishes.length) {
    content = <div className="state">Меню на сегодня пустое. Блюда добавляет повар или заведующая на экране «Кухня».</div>
  } else if (!list.length) {
    content = <div className="state">Ничего не найдено. Измените запрос.</div>
  } else {
    content = list.map((d) => (
      <DishCard
        key={d.id}
        dish={d}
        inCart={cart.find((l) => l.id === d.id)?.qty ?? 0}
        onAdd={() => addToCart(d.id)}
      />
    ))
  }

  return (
    <div className="left">
      <div className="bar">
        <div className="filters" role="group" aria-label="Категории меню">
          {categories.map((c) => (
            <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="sp" />
        <input
          className="search"
          type="search"
          placeholder="Поиск по меню…"
          aria-label="Поиск по меню"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {combo && combo.stock > 0 && (
        <div className="hit">
          <span className="chip soft">ХИТ ПЕРЕМЕНЫ</span>
          <b>
            {combo.name} ({combo.description})
          </b>
          <div className="sp" />
          <button className="chip soft combo-btn" onClick={() => addToCart(COMBO_ID)}>
            + За {money(combo.price)}
          </button>
        </div>
      )}
      <div className="grid">{content}</div>
    </div>
  )
}
