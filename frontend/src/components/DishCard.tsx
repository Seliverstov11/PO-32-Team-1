import { CATEGORY_COLORS } from '../data/seed'
import { money, stockState } from '../lib/format'
import type { Dish } from '../types'

interface Props {
  dish: Dish
  inCart: number
  onAdd: () => void
}

export function DishCard({ dish, inCart, onAdd }: Props) {
  const state = stockState(dish)
  const badge =
    state === 'stop' ? (
      <span className="chip danger sm">Стоп-лист</span>
    ) : state === 'low' ? (
      <span className="chip warn sm">Мало: {dish.stock}</span>
    ) : (
      <span className="pill muted">{dish.stock} порц.</span>
    )

  return (
    <div className={'dish ' + (state === 'ok' ? '' : state)}>
      <div className="cat">
        <span>
          <i style={{ background: CATEGORY_COLORS[dish.category] }} />
          {dish.category}
        </span>
        {badge}
      </div>
      <h4>{dish.name}</h4>
      <p>{dish.description}</p>
      <div className="foot">
        <span className="price num">{money(dish.price)}</span>
        <button className="add" disabled={state === 'stop'} onClick={onAdd}>
          {state === 'stop' ? 'Нет' : `+ В чек${inCart ? ` · ${inCart}` : ''}`}
        </button>
      </div>
    </div>
  )
}
