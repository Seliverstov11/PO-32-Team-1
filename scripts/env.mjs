import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const BACKEND = join(ROOT, 'backend')
export const FRONTEND = join(ROOT, 'frontend')

export function ensureEnv(dir) {
  const file = join(dir, '.env')
  if (existsSync(file)) return false
  copyFileSync(join(dir, '.env.example'), file)
  return true
}

export function readEnv(dir, name = '.env') {
  const file = join(dir, name)
  const env = {}
  if (!existsSync(file)) return env
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 0) continue
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    env[line.slice(0, eq).trim()] = value
  }
  return env
}

export const isPlaceholder = (value) => !value || /PROJECT|PASSWORD|REGION/.test(value)

export function nodeOk() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19) || major === 21
}

export const color = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
}

const DB_KEYS = ['DATABASE_URL', 'DIRECT_URL']

export const dbMissing = (env) => DB_KEYS.some((k) => isPlaceholder(env[k]))

export function writeDbPassword(input) {
  const file = join(BACKEND, '.env')
  const example = readEnv(BACKEND, '.env.example')
  let text = readFileSync(file, 'utf8')
  const value = input.trim()
  for (const key of DB_KEYS) {
    let url
    if (/^postgres(ql)?:\/\//.test(value)) {
      const pass = new URL(value).password
      url = example[key].replace('PASSWORD', pass)
    } else {
      url = example[key].replace('PASSWORD', encodeURIComponent(value))
    }
    const line = `${key}="${url}"`
    const re = new RegExp(`^${key}=.*$`, 'm')
    text = re.test(text) ? text.replace(re, () => line) : `${line}\n${text}`
  }
  writeFileSync(file, text)
}

export function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    let muted = false
    rl._writeToOutput = (s) => {
      if (!muted) process.stdout.write(s)
      else if (s.includes('\n') || s.includes('\r')) process.stdout.write('\n')
      else process.stdout.write('*'.repeat(s.length))
    }
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer)
    })
    muted = true
  })
}

export async function testDb() {
  const require = createRequire(join(BACKEND, 'package.json'))
  const pg = require('pg')
  const client = new pg.Client({ connectionString: readEnv(BACKEND).DATABASE_URL, connectionTimeoutMillis: 10_000 })
  try {
    await client.connect()
    await client.query('SELECT 1')
    return null
  } catch (e) {
    return e
  } finally {
    await client.end().catch(() => {})
  }
}

export const wrongPassword = (e) => e?.code === '28P01' || /password authentication failed/i.test(e?.message ?? '')
