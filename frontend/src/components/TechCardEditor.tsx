import { useId, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import { lineCost, moneyExact, NORM_LABEL, UNIT_LABEL } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import { isOnline, useStore } from '../store/useStore'
import type { TechCard, TechCardLine, Unit } from '../types'

interface Props {
  card: TechCard
  onCancel: () => void
  onSaved: (card: TechCard) => void
}

interface Row {
  key: number
  ingredientId?: string
  name: string
  unit: Unit
  unitCost: string
  quantity: string
}

const UNITS: Unit[] = ['kg', 'l', 'pcs']
const MAX_ROWS = 40

let nextKey = 1

function toRow(line?: TechCardLine): Row {
  return {
    key: nextKey++,
    ingredientId: line?.ingredientId ?? undefined,
    name: line?.name ?? '',
    unit: line?.unit ?? 'kg',
    unitCost: line ? String(line.unitCost).replace('.', ',') : '',
    quantity: line ? String(line.quantity).replace('.', ',') : '',
  }
}

function parse(v: string): number {
  const t = v.trim().replace(/\s/g, '').replace(',', '.')
  return t === '' ? NaN : Number(t)
}

function twoDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6
}

function threeDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 1000) - n * 1000) < 1e-6
}

function perPortion(q: number, batch: number): string {
  return (Math.round((q / batch) * 1000) / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 })
}

function rowErrors(row: Row, dup: boolean) {
  const qty = parse(row.quantity)
  const cost = parse(row.unitCost)
  return {
    name: row.name.trim().length < 2 || dup,
    quantity: !(qty >= 0.001 && qty <= 1_000_000 && threeDecimals(qty)),
    unitCost: !(cost >= 0 && cost <= 1_000_000 && twoDecimals(cost)),
  }
}

export function TechCardEditor({ card, onCancel, onSaved }: Props) {
  const listId = useId()
  const notify = useStore((s) => s.notify)
  const online = useStore(isOnline)
  const ingredients = useRemote(api.getIngredients)
  const [rows, setRows] = useState<Row[]>(() => (card.items.length ? card.items.map(toRow) : [toRow()]))
  const [output, setOutput] = useState(card.outputGrams ? String(card.outputGrams) : '')
  const [batch, setBatch] = useState(String(card.batchPortions ?? 1))
  const [notes, setNotes] = useState(card.notes)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)

  const known = ingredients.data ?? []
  const names = rows.map((r) => r.name.trim().toLowerCase())
  const errors = rows.map((r, i) => rowErrors(r, names.indexOf(names[i]) !== i && names[i] !== ''))
  const outputValue = output === '' ? null : Number(output)
  const outputOk = outputValue === null || (Number.isInteger(outputValue) && outputValue >= 1 && outputValue <= 5000)
  const batchValue = Number(batch)
  const batchOk = Number.isInteger(batchValue) && batchValue >= 1 && batchValue <= 1000
  const portions = batchOk ? batchValue : 1
  const valid = rows.length > 0 && outputOk && batchOk && errors.every((e) => !e.name && !e.quantity && !e.unitCost)

  const costs = rows.map((r) => {
    const q = parse(r.quantity)
    const c = parse(r.unitCost)
    return q > 0 && c >= 0 ? lineCost(q, r.unit, c) : 0
  })
  const batchTotal = costs.reduce((a, b) => a + b, 0)
  const total = Math.round((batchTotal / portions) * 100) / 100
  const margin = card.dish.price - total

  const patch = (key: number, change: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)))

  const rename = (row: Row, name: string) => {
    const match = known.find((k) => k.name.toLowerCase() === name.trim().toLowerCase())
    if (match) {
      patch(row.key, {
        name,
        ingredientId: match.id,
        unit: match.unit,
        unitCost: String(match.unitCost).replace('.', ','),
      })
    } else {
      patch(row.key, { name, ingredientId: undefined })
    }
  }

  const save = async () => {
    setTouched(true)
    if (!valid || saving) return
    setSaving(true)
    try {
      const saved = await api.saveTechCard(card.dish.id, {
        outputGrams: outputValue,
        batchPortions: batchValue,
        notes: notes.trim(),
        items: rows.map((r) => ({
          ingredientId: r.ingredientId,
          name: r.name.trim(),
          unit: r.unit,
          unitCost: parse(r.unitCost),
          quantity: parse(r.quantity),
        })),
      })
      notify('Техкарта сохранена', 'success')
      onSaved(saved)
    } catch (e) {
      notify(errorMessage(e), 'error')
      setSaving(false)
    }
  }

  return (
    <div className="tced">
      <datalist id={listId}>
        {known.map((k) => (
          <option key={k.id} value={k.name}>
            {moneyExact(k.unitCost)} / {UNIT_LABEL[k.unit]}
          </option>
        ))}
      </datalist>
      <div className="tcbatch">
        <label className="field">
          <span>Выход партии, порций</span>
          <input
            inputMode="numeric"
            value={batch}
            aria-invalid={!batchOk}
            onChange={(e) => setBatch(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <p className="sub">
          {portions > 1
            ? `Укажите закладку на всю партию (например, на кастрюлю) — расход на 1 порцию система посчитает сама, делением на ${portions}.`
            : 'Если готовите партией (кастрюля, противень), укажите выход в порциях и закладку на всю партию — норма на порцию посчитается сама.'}
        </p>
      </div>
      <div className="tcrows" role="table" aria-label="Ингредиенты">
        <div className="tcr head" role="row">
          <span role="columnheader">Ингредиент</span>
          <span role="columnheader">Ед. закупки</span>
          <span role="columnheader">Цена за ед., ₸</span>
          <span role="columnheader">{portions > 1 ? `Закладка на ${portions} порц.` : 'Норма на порцию'}</span>
          <span role="columnheader">{portions > 1 ? 'Стоимость партии' : 'Стоимость'}</span>
          <span role="columnheader" className="sr">
            Удалить
          </span>
        </div>
        {rows.map((r, i) => {
          const err = errors[i]
          return (
            <div className="tcr" role="row" key={r.key}>
              <input
                aria-label="Ингредиент"
                list={listId}
                value={r.name}
                maxLength={80}
                placeholder="Например, говядина"
                aria-invalid={touched && err.name}
                onChange={(e) => rename(r, e.target.value)}
              />
              <select
                aria-label="Единица закупки"
                value={r.unit}
                disabled={r.ingredientId !== undefined}
                title={r.ingredientId ? 'Единица задана в справочнике ингредиентов' : undefined}
                onChange={(e) => patch(r.key, { unit: e.target.value as Unit })}
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
              <label className="unitin">
                <input
                  aria-label={`Цена за ${UNIT_LABEL[r.unit]}`}
                  inputMode="decimal"
                  value={r.unitCost}
                  disabled={r.ingredientId !== undefined}
                  title={r.ingredientId ? 'Средняя закупочная цена со склада' : undefined}
                  aria-invalid={touched && err.unitCost}
                  onChange={(e) => patch(r.key, { unitCost: e.target.value })}
                />
                <small>₸/{UNIT_LABEL[r.unit]}</small>
              </label>
              <div className="tcq">
                <label className="unitin">
                  <input
                    aria-label={portions > 1 ? `Закладка на партию, ${NORM_LABEL[r.unit]}` : `Норма, ${NORM_LABEL[r.unit]}`}
                    inputMode="decimal"
                    value={r.quantity}
                    aria-invalid={touched && err.quantity}
                    onChange={(e) => patch(r.key, { quantity: e.target.value })}
                  />
                  <small>{NORM_LABEL[r.unit]}</small>
                </label>
                {portions > 1 && parse(r.quantity) > 0 && (
                  <small className="pp">
                    {perPortion(parse(r.quantity), portions)} {NORM_LABEL[r.unit]} на 1 порц.
                  </small>
                )}
              </div>
              <b className="num cost">{moneyExact(costs[i])}</b>
              <button
                type="button"
                className="mini stop"
                aria-label={`Удалить ${r.name || 'строку'}`}
                disabled={rows.length === 1}
                onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
              >
                ✕
              </button>
            </div>
          )
        })}
      </div>
      <button
        type="button"
        className="btn soft"
        disabled={rows.length >= MAX_ROWS}
        onClick={() => setRows((list) => [...list, toRow()])}
      >
        + Ингредиент
      </button>
      {touched && !valid && (
        <p className="err" role="alert">
          Проверьте выделенные поля: название от 2 символов без повторов, количество больше 0 (до 3 знаков после
          запятой), цена не меньше 0 (до 2 знаков), выход партии — от 1 до 1000 порций.
        </p>
      )}
      <div className="frow">
        <label className="field">
          <span>Выход порции, г</span>
          <input
            inputMode="numeric"
            value={output}
            aria-invalid={touched && !outputOk}
            onChange={(e) => setOutput(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <label className="field grow">
          <span>Примечание (технология)</span>
          <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <div className="tcsum">
        <span>
          Себестоимость порции: <b className="num">{moneyExact(total)}</b>
          {portions > 1 && <small className="muted"> · партия {moneyExact(Math.round(batchTotal * 100) / 100)}</small>}
        </span>
        <span className={margin < 0 ? 'neg' : ''}>
          Разница с ценой: <b className="num">{moneyExact(margin)}</b>
        </span>
        <div className="sp" />
        <button type="button" className="btn ghost" onClick={onCancel} disabled={saving}>
          Отмена
        </button>
        <button type="button" className="btn" onClick={() => void save()} disabled={saving || !online}>
          {saving ? 'Сохраняем…' : online ? 'Сохранить техкарту' : 'Нет связи'}
        </button>
      </div>
    </div>
  )
}
