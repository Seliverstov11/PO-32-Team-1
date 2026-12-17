import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../lib/api'
import { dayLabel, money } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import { useStore } from '../store/useStore'

interface Props {
  date: string
  onClose: () => void
  onDone: (dishId: string) => void
}

type Mode = 'catalog' | 'new'

export function AddMenuDishDialog({ date, onClose, onDone }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const notify = useStore((s) => s.notify)
  const [mode, setMode] = useState<Mode>('catalog')
  const [dishId, setDishId] = useState('')
  const [name, setName] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [price, setPrice] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState(false)

  const catalog = useRemote(useCallback(() => api.getCatalogFor(date), [date]))
  const categories = useRemote(api.getCategories)

  useEffect(() => {
    ref.current?.showModal()
  }, [])

  const options = catalog.data ?? []
  const selected = options.find((c) => String(c.id) === dishId) ?? options[0]
  const cats = categories.data ?? []
  const category = cats.find((c) => c.id === categoryId) ?? cats[0]
  const priceValue = Number(price)
  const nameOk = name.trim().length >= 2
  const priceOk = Number.isInteger(priceValue) && priceValue >= 1 && priceValue <= 100_000
  const valid = mode === 'catalog' ? selected !== undefined : nameOk && priceOk && category !== undefined

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (!valid || saving) return
    setSaving(true)
    try {
      if (mode === 'catalog' && selected) {
        await api.addToMenuOn(String(selected.id), date)
        notify(`«${selected.name}» в меню на ${dayLabel(date)}`, 'success')
        onDone(String(selected.id))
      } else if (category) {
        const dish = await api.createDish({
          name: name.trim(),
          categoryId: category.id,
          price: priceValue,
          description: description.trim() || undefined,
          menuDate: date,
        })
        notify(`Блюдо «${dish.name}» добавлено. Заполните техкарту`, 'success')
        onDone(dish.id)
      }
    } catch (err) {
      notify(errorMessage(err), 'error')
      setSaving(false)
    }
  }

  let body
  if (mode === 'catalog') {
    if (catalog.status === 'error') {
      body = (
        <div className="state" role="alert">
          <b>Не удалось загрузить каталог</b>
          <span>{catalog.error}</span>
          <button type="button" className="btn ghost" onClick={() => void catalog.reload()}>
            Повторить
          </button>
        </div>
      )
    } else if (catalog.status !== 'ready') {
      body = <div className="state">Загрузка каталога…</div>
    } else if (!options.length) {
      body = <div className="state">Все блюда каталога уже в этом меню. Создайте новое.</div>
    } else {
      body = (
        <label className="field">
          <span>Блюдо из каталога</span>
          <select value={selected ? String(selected.id) : ''} onChange={(e) => setDishId(e.target.value)}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.category} · {money(c.price)}
              </option>
            ))}
          </select>
        </label>
      )
    }
  } else {
    body = (
      <>
        <label className="field">
          <span>Название</span>
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={touched && !nameOk}
            autoComplete="off"
          />
        </label>
        <div className="frow">
          <label className="field">
            <span>Категория</span>
            <select
              value={category?.id ?? ''}
              onChange={(e) => setCategoryId(e.target.value)}
              disabled={categories.status !== 'ready'}
            >
              {categories.status !== 'ready' && <option value="">{categories.error ?? 'Загрузка…'}</option>}
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Цена, ₸</span>
            <input
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))}
              aria-invalid={touched && !priceOk}
            />
          </label>
        </div>
        <label className="field">
          <span>Описание (выход, состав)</span>
          <input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <p className="sub">Блюдо появится с 0 порций. Сначала заполните техкарту, затем кухня добавляет порции — продукты спишутся со склада.</p>
      </>
    )
  }

  return (
    <dialog ref={ref} className="modal" aria-labelledby="add-menu-title" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="add-menu-title">Блюдо в меню на {dayLabel(date, { day: 'numeric', month: 'long' })}</h2>
        <div className="seg mb10" role="group" aria-label="Откуда блюдо">
          <button type="button" aria-pressed={mode === 'catalog'} onClick={() => setMode('catalog')}>
            Из каталога
          </button>
          <button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>
            Новое блюдо
          </button>
        </div>
        {body}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn" disabled={saving || (mode === 'catalog' && !selected)}>
            {saving ? 'Сохраняем…' : mode === 'catalog' ? 'Добавить' : 'Создать'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
