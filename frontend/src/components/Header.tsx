import { DEMO_SESSION } from '../data/seed'
import { plural } from '../lib/format'
import { SCREENS } from '../screens'
import { isOnline, useStore } from '../store/useStore'

interface Props {
  screen: string
}

export function Header({ screen }: Props) {
  const online = useStore(isOnline)
  const syncing = useStore((s) => s.syncing)
  const queue = useStore((s) => s.queue)
  const toggleForcedOffline = useStore((s) => s.toggleForcedOffline)

  const pending = queue > 0 ? `${queue} ${plural(queue, ['изменение', 'изменения', 'изменений'])} в очереди` : ''
  let status: string
  if (!online) status = 'Офлайн' + (pending ? ' · ' + pending : '')
  else if (syncing) status = 'Онлайн · Синхронизация…'
  else status = 'Онлайн · ' + (pending || 'Синхронизировано')

  return (
    <header className="top">
      <div className="brand">
        <div className="logo">П</div>
        <div>
          <b>Перемена</b>
          <span>Астана · Столовая</span>
        </div>
      </div>
      <nav className="nav" aria-label="Разделы">
        {SCREENS.map((s) =>
          s.view ? (
            <a key={s.id} href={'#' + s.id} aria-current={screen === s.id ? 'page' : undefined}>
              {s.title}
            </a>
          ) : (
            <span key={s.id} className="soon" title="Раздел в разработке">
              {s.title}
            </span>
          ),
        )}
      </nav>
      <div className="sp" />
      <button
        className={'chip ' + (online ? 'ok' : 'warn')}
        title="Переключить связь (для демонстрации)"
        onClick={toggleForcedOffline}
      >
        <span className="dot" />
        <span>{status}</span>
      </button>
      <span className="chip user">
        {DEMO_SESSION.user} · Смена #{DEMO_SESSION.shift}
      </span>
    </header>
  )
}
