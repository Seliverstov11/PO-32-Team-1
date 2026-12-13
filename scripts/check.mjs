import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { BACKEND, FRONTEND, color, ensureEnv, isPlaceholder, nodeOk, readEnv } from './env.mjs'

const TEST_EMAIL = process.env.CHECK_EMAIL ?? 'cashier@peremena.test'
const TEST_PASSWORD = process.env.CHECK_PASSWORD ?? 'Peremena-a74f25'
const onlyConfig = process.argv.includes('--config')

let failed = 0
const ok = (msg) => console.log(`  ${color.ok('✓')} ${msg}`)
const warn = (msg, hint) => console.log(`  ${color.warn('!')} ${msg}${hint ? '\n    ' + color.dim(hint) : ''}`)
const bad = (msg, hint) => {
  failed++
  console.log(`  ${color.bad('✗')} ${msg}${hint ? '\n    ' + color.dim(hint) : ''}`)
}
const section = (title) => console.log(`\n${title}`)

async function timed(url, init = {}) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
}

section('Окружение')
if (nodeOk()) ok(`Node.js ${process.versions.node}`)
else bad(`Node.js ${process.versions.node} устарел`, 'Нужен LTS 22.12+ (или 20.19+): https://nodejs.org')

for (const dir of [BACKEND, FRONTEND]) {
  const name = dir === BACKEND ? 'backend' : 'frontend'
  if (ensureEnv(dir)) warn(`${name}/.env создан из .env.example`)
}
const be = readEnv(BACKEND)
const fe = readEnv(FRONTEND)

for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
  if (isPlaceholder(be[key])) bad(`backend/.env: ${key} не заполнен`, 'Запустите start-windows.bat (Linux: node scripts/start.mjs) — он спросит пароль базы')
  else ok(`backend/.env: ${key}`)
}
const supabaseUrl = (be.SUPABASE_URL ?? '').replace(/\/$/, '')
if (isPlaceholder(supabaseUrl)) bad('backend/.env: SUPABASE_URL не заполнен', 'Скопируйте значение VITE_SUPABASE_URL из frontend/.env')
else ok(`backend/.env: SUPABASE_URL ${supabaseUrl}`)
if (be.SUPABASE_JWT_SECRET) {
  warn('backend/.env: SUPABASE_JWT_SECRET задан', 'Проект подписывает токены ES256 — оставьте переменную пустой, иначе вход не пройдёт')
}

const viteSupabase = (fe.VITE_SUPABASE_URL ?? '').replace(/\/$/, '')
const apiUrl = (fe.VITE_API_URL ?? '').replace(/\/$/, '')
if (!viteSupabase || !fe.VITE_SUPABASE_ANON_KEY) bad('frontend/.env: нет VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY', 'Скопируйте frontend/.env.example в frontend/.env')
else if (supabaseUrl && viteSupabase !== supabaseUrl) bad('SUPABASE_URL в backend и frontend различаются', `${supabaseUrl} ≠ ${viteSupabase}`)
else ok('frontend/.env: Supabase')
const port = Number(be.PORT || 3000)
if (!apiUrl) warn('frontend/.env: VITE_API_URL пуст — демо-режим без сервера')
else if (apiUrl !== `http://localhost:${port}` && apiUrl !== `http://127.0.0.1:${port}`) {
  warn(`VITE_API_URL = ${apiUrl}, а backend слушает порт ${port}`)
} else ok(`frontend/.env: VITE_API_URL ${apiUrl}`)

for (const dir of [BACKEND, FRONTEND]) {
  const name = dir === BACKEND ? 'backend' : 'frontend'
  if (existsSync(join(dir, 'node_modules'))) ok(`${name}: зависимости установлены`)
  else bad(`${name}: зависимости не установлены`, `cd ${name} && npm install`)
}

if (onlyConfig) finish()

section('Supabase')
let token = null
if (viteSupabase && fe.VITE_SUPABASE_ANON_KEY) {
  try {
    const res = await timed(`${viteSupabase}/auth/v1/.well-known/jwks.json`)
    const date = Date.parse(res.headers.get('date') ?? '')
    if (res.ok) ok('сервер авторизации доступен')
    else bad(`сервер авторизации ответил ${res.status}`)
    if (date) {
      const drift = Math.round((Date.now() - date) / 1000)
      if (Math.abs(drift) > 120) bad(`часы компьютера сбиты на ${drift} с`, 'Включите «Установить время автоматически» в настройках Windows')
      else ok('часы компьютера в порядке')
    }
  } catch (e) {
    bad(`нет связи с ${viteSupabase}`, `Проверьте интернет, прокси или антивирус (${e.cause?.code ?? e.message})`)
  }
  try {
    const res = await timed(`${viteSupabase}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: fe.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    })
    if (res.ok) {
      token = (await res.json()).access_token
      ok(`вход ${TEST_EMAIL}`)
    } else {
      const body = await res.json().catch(() => ({}))
      bad(`вход ${TEST_EMAIL}: ${res.status} ${body.msg ?? body.error_description ?? ''}`.trim(), res.status === 401 ? 'Проверьте VITE_SUPABASE_ANON_KEY' : 'Пароль тестовой записи сменили? Задайте CHECK_EMAIL и CHECK_PASSWORD')
    }
  } catch {
    bad('запрос входа не прошёл')
  }
}

section('База данных')
const require = createRequire(join(BACKEND, 'package.json'))
let pg = null
try {
  pg = require('pg')
} catch {
  bad('пакет pg не найден', 'cd backend && npm install')
}
if (pg && !isPlaceholder(be.DATABASE_URL)) {
  const client = new pg.Client({ connectionString: be.DATABASE_URL, connectionTimeoutMillis: 10_000 })
  try {
    await client.connect()
    const { rows } = await client.query('SELECT count(*)::int AS n FROM profiles')
    ok(`подключение, сотрудников: ${rows[0].n}`)
    if (token) {
      const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub
      const p = await client.query('SELECT p.is_active, r.name FROM profiles p JOIN roles r ON r.id = p.role_id WHERE p.id = $1', [sub])
      if (!p.rows.length) bad(`у ${TEST_EMAIL} нет профиля в profiles`, 'Добавьте строку в profiles (id = UID пользователя)')
      else if (!p.rows[0].is_active) bad(`${TEST_EMAIL} отключён`)
      else ok(`профиль ${TEST_EMAIL}: ${p.rows[0].name}`)
    }
  } catch (e) {
    bad(`не удалось подключиться: ${e.message}`, 'Проверьте DATABASE_URL (пароль, порт 6543) и доступ в интернет')
  } finally {
    await client.end().catch(() => {})
  }
}

if (process.argv.includes('--no-backend')) finish()

section('Backend')
try {
  const health = await timed(`http://localhost:${port}/health`)
  if (!health.ok) bad(`/health ответил ${health.status}`)
  else {
    ok(`запущен на порту ${port}`)
    if (token) {
      const me = await timed(`http://localhost:${port}/auth/me`, {
        headers: { Authorization: `Bearer ${token}`, Origin: 'http://localhost:5173' },
      })
      const body = await me.json().catch(() => ({}))
      if (me.ok) ok(`/auth/me: ${body.fullName} (${body.role})`)
      else bad(`/auth/me: ${me.status} ${body.message ?? ''}`, 'Причина записана в окне backend (строка «Токен отклонён»)')
      if (me.headers.get('access-control-allow-origin')) ok('CORS для http://localhost:5173')
      else bad('CORS не пускает http://localhost:5173', 'Проверьте CORS_ORIGIN в backend/.env')
    }
  }
} catch {
  warn(`не запущен (порт ${port}) — проверка /auth/me пропущена`, 'Запустите start-windows.bat или npm run start:dev в backend')
}

finish()

function finish() {
  console.log(failed ? `\n${color.bad(`Ошибок: ${failed}`)}` : `\n${color.ok('Всё в порядке')}`)
  process.exit(failed ? 1 : 0)
}
