import { plural } from '../lib/format'
import { isOnline, useStore } from '../store/useStore'

export function Header() {
  const online = useStore(isOnline)
  const queue = useStore((s) => s.queue)
  const toggleForcedOffline = useStore((s) => s.toggleForcedOffline)

  return (
    <header className="top">
      <div className="brand">
        <div className="logo">П</div>
        <div>
          <b>Перемена</b>
          <span>Астана · Столовая · Касса</span>
        </div>
      </div>
      <div className="sp" />
      <button
        className={'chip ' + (online ? 'ok' : 'warn')}
        title="Переключить связь (для демонстрации)"
        onClick={toggleForcedOffline}
      >
        <span className="dot" />
        <span>{online ? 'Онлайн' : 'Офлайн'}</span>
        {queue > 0 && <span>· {queue} {plural(queue, ['чек', 'чека', 'чеков'])} в очереди</span>}
      </button>
    </header>
  )
}
