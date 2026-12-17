import { useEffect, useRef, useState, type FormEvent } from 'react'
import { money, RESTOCK_BATCH } from '../lib/format'
import { useStore } from '../store/useStore'

interface Props {
  open: boolean
  onClose: () => void
}

export function AddDishDialog({ open, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const dishes = useStore((s) => s.dishes)
  const catalog = useStore((s) => s.catalog)
  const status = useStore((s) => s.catalogStatus)
  const error = useStore((s) => s.catalogError)
  const loadCatalog = useStore((s) => s.loadCatalog)
  const addToMenu = useStore((s) => s.addToMenu)
  const [dishId, setDishId] = useState('')
  const [saving, setSaving] = useState(false)

  const options = catalog.filter((c) => !dishes.some((d) => d.id === c.id))
  const selected = options.find((c) => String(c.id) === dishId) ?? options[0]

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      setDishId('')
      dialog.showModal()
      void loadCatalog()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, loadCatalog])

  const valid = selected !== undefined

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || saving) return
    setSaving(true)
    const ok = await addToMenu(selected.id, 0)
    setSaving(false)
    if (ok) onClose()
  }

  let body
  if (status === 'loading' || status === 'idle') {
    body = <div className="state">Загрузка списка блюд…</div>
  } else if (status === 'error') {
    body = (
      <div className="state" role="alert">
        <b>Не удалось загрузить блюда</b>
        <span>{error}</span>
        <button type="button" className="btn ghost" onClick={() => void loadCatalog()}>
          Повторить
        </button>
      </div>
    )
  } else if (!options.length) {
    body = <div className="state">Все блюда из каталога уже в меню дня.</div>
  } else {
    body = (
      <>
        <label className="field">
          <span>Блюдо</span>
          <select value={selected ? String(selected.id) : ''} onChange={(e) => setDishId(e.target.value)}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.category} · {money(c.price)}
              </option>
            ))}
          </select>
        </label>
        <p className="sub">
          Блюдо появится в меню с 0 порций. Готовые порции добавляйте кнопкой «+{RESTOCK_BATCH} порц.» — продукты спишутся
          со склада по техкарте.
        </p>
      </>
    )
  }

  return (
    <dialog ref={ref} className="modal" aria-labelledby="add-dish-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="add-dish-title">Добавить блюдо в меню дня</h2>
        {body}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn" disabled={!valid || saving || status !== 'ready'}>
            {saving ? 'Добавляем…' : 'Добавить'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
