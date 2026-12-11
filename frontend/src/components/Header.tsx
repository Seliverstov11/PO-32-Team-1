import type { AuthUser } from '../lib/auth'
import { api } from '../lib/api'
import { plural } from '../lib/format'
import { useRemote } from '../lib/useRemote'
import type { ScreenDef } from '../screens'
import { ROLE_TITLE, useAuth } from '../store/useAuth'
import { isOnline, useStore } from '../store/useStore'

interface Props {
  screen: string
  screens: ScreenDef[]
  user: AuthUser
}

const SHIFT_EVENTS = ['shift:changed']

const noShift = () => Promise.resolve({ shift: null })

export function Header({ screen, screens, user }: Props) {
  const online = useStore(isOnline)
  const syncing = useStore((s) => s.syncing)
  const queue = useStore((s) => s.queue)
  const toggleForcedOffline = useStore((s) => s.toggleForcedOffline)
  const logout = useAuth((s) => s.logout)
  const current = useRemote(user.role === 'cook' ? noShift : api.getCurrentShift, SHIFT_EVENTS)
  const shift = current.data?.shift

  const pending = queue > 0 ? `${queue} ${plural(queue, ['изменение', 'изменения', 'изменений'])} в очереди` : ''
  let status: string
  if (!online) status = 'Офлайн' + (pending ? ' · ' + pending : '')
  else if (syncing) status = 'Онлайн · Синхронизация…'
  else status = 'Онлайн · ' + (pending || 'Синхронизировано')

  const exit = () => {
    if (queue > 0 && !confirm(`В очереди ${queue} неотправленных операций. Они останутся на устройстве. Выйти?`)) return
    void logout()
  }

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
        {screens.map((s) => (
          <a key={s.id} href={'#' + s.id} aria-current={screen === s.id ? 'page' : undefined}>
            {s.title}
          </a>
        ))}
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
      <span className="chip user" title={ROLE_TITLE[user.role]}>
        {user.fullName} · {ROLE_TITLE[user.role]}
        {user.role !== 'cook' && (shift ? ` · Смена #${shift.number}` : current.data ? ' · Смена закрыта' : '')}
      </span>
      <button className="btn ghost sm" onClick={exit}>
        Выйти
      </button>
    </header>
  )
}
