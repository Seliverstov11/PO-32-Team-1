import { useEffect, useState } from 'react'
import { SaleDialog } from '../components/SaleDialog'
import { SaleStatusChip } from '../components/SaleStatusChip'
import { DEMO_SESSION } from '../data/seed'
import { clock, money } from '../lib/format'
import { journalCounts, journalRows, useStore } from '../store/useStore'
import type { JournalFilter, SaleSummary } from '../types'

const FILTERS: { id: JournalFilter; title: string }[] = [
  { id: 'all', title: 'Все' },
  { id: 'kaspi', title: 'Kaspi' },
  { id: 'cash', title: 'Нал' },
]

const METHOD_TITLE = { cash: 'Наличные', kaspi: 'Kaspi' } as const

export function Checks() {
  const journal = useStore((s) => s.journal)
  const localSales = useStore((s) => s.localSales)
  const filter = useStore((s) => s.journalFilter)
  const serverCounts = useStore((s) => s.journalCounts)
  const status = useStore((s) => s.journalStatus)
  const error = useStore((s) => s.journalError)
  const cursor = useStore((s) => s.journalCursor)
  const more = useStore((s) => s.journalMore)
  const loadJournal = useStore((s) => s.loadJournal)
  const loadMore = useStore((s) => s.loadMoreJournal)
  const setFilter = useStore((s) => s.setJournalFilter)
  const [open, setOpen] = useState<{ sale: SaleSummary; cancel: boolean } | null>(null)

  useEffect(() => {
    void loadJournal()
  }, [loadJournal])

  const rows = journalRows({ journal, localSales, journalFilter: filter })
  const counts = journalCounts({ journal, localSales, journalCounts: serverCounts })

  let list
  if (!rows.length && (status === 'loading' || status === 'idle')) {
    list = <div className="state">Загрузка чеков…</div>
  } else if (!rows.length && status === 'error') {
    list = (
      <div className="state" role="alert">
        <b>Не удалось загрузить журнал</b>
        <span>{error}</span>
        <button className="btn ghost" onClick={() => void loadJournal()}>
          Повторить
        </button>
      </div>
    )
  } else if (!rows.length) {
    list = (
      <div className="state">{filter === 'all' ? 'За смену ещё нет чеков.' : 'В этой категории чеков нет.'}</div>
    )
  } else {
    list = rows.map((r) => (
      <div className={'jrow' + (r.status === 'cancelled' ? ' off' : '')} key={r.idempotencyKey}>
        <button
          className="jopen"
          aria-label={`Подробнее о чеке ${r.number ?? ''} на ${money(r.total)}`}
          onClick={() => setOpen({ sale: r, cancel: false })}
        >
          <span className="id num" title={r.number === null ? 'Номер появится после синхронизации' : undefined}>
            {r.number === null ? '—' : `#${r.number}`}
          </span>
          <span className="tm num">{clock(r.createdAt)}</span>
          <span className="it">{r.summary}</span>
        </button>
        <span className="pill">{METHOD_TITLE[r.paymentMethod]}</span>
        <SaleStatusChip sale={r} />
        <span className="sum num">{money(r.total)}</span>
        <button
          className="mini stop"
          disabled={r.status === 'cancelled'}
          onClick={() => setOpen({ sale: r, cancel: true })}
        >
          Возврат
        </button>
      </div>
    ))
  }

  return (
    <section className="card" aria-labelledby="journal-title">
      <div className="row wrap jhead">
        <h2 id="journal-title" className="m0">
          Журнал чеков за смену #{DEMO_SESSION.shift}
        </h2>
        <div className="sp" />
        <div className="filters" role="group" aria-label="Способ оплаты">
          {FILTERS.map((f) => (
            <button key={f.id} aria-pressed={f.id === filter} onClick={() => setFilter(f.id)}>
              {f.title} ({counts[f.id]})
            </button>
          ))}
        </div>
      </div>
      <div className="jr" aria-busy={status === 'loading'}>
        {list}
      </div>
      {cursor !== null && rows.length > 0 && (
        <div className="row center-row">
          <button className="btn ghost" disabled={more} onClick={() => void loadMore()}>
            {more ? 'Загрузка…' : 'Показать ещё'}
          </button>
        </div>
      )}
      {open && (
        <SaleDialog
          key={open.sale.idempotencyKey + open.cancel}
          sale={open.sale}
          cancel={open.cancel}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  )
}
