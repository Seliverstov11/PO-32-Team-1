import { spawn, spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { BACKEND, FRONTEND, ROOT, askHidden, color, dbMissing, ensureEnv, nodeOk, readEnv, testDb, writeDbPassword, wrongPassword } from './env.mjs'

const win = process.platform === 'win32'
const children = []

function stop(code) {
  for (const child of children) {
    if (child.exitCode !== null) continue
    if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill('SIGTERM')
  }
  process.exit(code)
}

if (!nodeOk()) {
  console.log(color.bad(`Node.js ${process.versions.node} устарел, нужен LTS 22.12+: https://nodejs.org`))
  process.exit(1)
}

for (const dir of [BACKEND, FRONTEND]) ensureEnv(dir)

async function askPassword(reason) {
  if (!process.stdin.isTTY) {
    console.log(color.bad(`\n${reason}. Запустите скрипт в обычном окне — он спросит пароль базы.`))
    process.exit(1)
  }
  console.log(`\n${reason}.`)
  console.log('Пароль базы данных выдаёт Backend-разработчик. Вставьте его (правый клик или Ctrl + V) и нажмите Enter.')
  console.log(color.dim('Символы не видны — так и должно быть. Пароль сохранится в backend/.env, второй раз спрашивать не будет.'))
  for (;;) {
    const answer = (await askHidden('Пароль базы: ')).trim()
    if (answer) {
      writeDbPassword(answer)
      return
    }
    console.log(color.warn('Пусто — попробуйте ещё раз'))
  }
}

if (dbMissing(readEnv(BACKEND))) await askPassword('Первый запуск: нужен пароль базы данных')

function needsInstall(dir) {
  const marker = join(dir, 'node_modules', '.package-lock.json')
  if (!existsSync(marker)) return true
  return statSync(join(dir, 'package-lock.json')).mtimeMs > statSync(marker).mtimeMs
}

for (const dir of [BACKEND, FRONTEND]) {
  if (!needsInstall(dir)) continue
  console.log(`\nУстановка зависимостей: ${dir === BACKEND ? 'backend' : 'frontend'}…`)
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: win })
  if (r.status !== 0) {
    console.log(color.bad('npm install завершился с ошибкой'))
    process.exit(1)
  }
}

if (!existsSync(join(BACKEND, 'src', 'generated'))) {
  console.log('\nГенерация клиента базы (prisma generate)…')
  const r = spawnSync('npx', ['prisma', 'generate'], { cwd: BACKEND, stdio: 'inherit', shell: win })
  if (r.status !== 0) {
    console.log(color.bad('prisma generate завершился с ошибкой'))
    process.exit(1)
  }
}

for (let attempt = 0; ; attempt++) {
  const err = await testDb()
  if (!err) {
    console.log(color.ok('\nБаза данных: подключение есть'))
    break
  }
  if (!wrongPassword(err)) {
    console.log(color.warn(`\nБаза данных недоступна: ${err.message}. Проверьте интернет.`))
    break
  }
  if (attempt >= 4) process.exit(1)
  await askPassword('Пароль базы неверный')
}

const check = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check.mjs'), '--no-backend'], { stdio: 'inherit' })
if (check.status !== 0) {
  console.log(color.warn('\nПроверка нашла ошибки (см. выше). Запускаю всё равно — Ctrl + C, чтобы остановить.'))
}

const port = Number(readEnv(BACKEND).PORT || 3000)
const site = 'http://localhost:5173'
let opened = false
const ready = { backend: false, frontend: false }

function openBrowser() {
  if (opened || process.env.NO_BROWSER) return
  opened = true
  if (win) spawn('cmd', ['/c', 'start', '', site], { detached: true, stdio: 'ignore' }).unref()
  else if (process.platform === 'darwin') spawn('open', [site], { detached: true, stdio: 'ignore' }).unref()
  else spawn('xdg-open', [site], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}

function run(name, dir, args, paint) {
  const child = spawn('npm', args, { cwd: dir, shell: win, env: { ...process.env, FORCE_COLOR: '1' } })
  children.push(child)
  const tag = paint(name.padEnd(8))
  let rest = ''
  const out = (chunk) => {
    const lines = (rest + chunk.toString()).split(/\r?\n/)
    rest = lines.pop()
    for (const raw of lines) {
      const line = raw.replace(/\x1b\[[23]J|\x1b\[H/g, '')
      console.log(`${tag} ${line}`)
      if (name === 'frontend' && line.includes('5173')) ready.frontend = true
      if (name === 'backend' && line.includes('API: http')) ready.backend = true
      if (ready.backend && ready.frontend) openBrowser()
    }
  }
  child.stdout.on('data', out)
  child.stderr.on('data', out)
  child.on('exit', (code) => {
    console.log(color.bad(`${name} остановился (код ${code}). Остальное тоже останавливаю.`))
    stop(code ?? 1)
  })
}

console.log(`\nBackend: http://localhost:${port}   Касса: ${site}`)
console.log(color.dim('Остановить: Ctrl + C\n'))
run('backend', BACKEND, ['run', 'start:dev'], (s) => `\x1b[36m${s}\x1b[0m`)
run('frontend', FRONTEND, ['run', 'dev', '--', '--port', '5173', '--strictPort'], (s) => `\x1b[35m${s}\x1b[0m`)

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
