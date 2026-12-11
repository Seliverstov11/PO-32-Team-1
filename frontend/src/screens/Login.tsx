import { useState, type FormEvent } from 'react'
import { useAuth } from '../store/useAuth'

export function Login() {
  const login = useAuth((s) => s.login)
  const error = useAuth((s) => s.error)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    await login(email, password)
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="card" onSubmit={(e) => void submit(e)} aria-busy={busy}>
        <div className="brand">
          <div className="logo">П</div>
          <div>
            <b>Перемена</b>
            <span>Вход для сотрудников</span>
          </div>
        </div>
        <label className="field">
          Email
          <input
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
          />
        </label>
        <label className="field">
          Пароль
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
          />
        </label>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <button className="btn block big" disabled={busy || !email || !password}>
          {busy ? 'Вход…' : 'Войти'}
        </button>
        <small className="muted">Учётные записи выдаёт заведующая. Регистрации нет.</small>
      </form>
    </div>
  )
}
