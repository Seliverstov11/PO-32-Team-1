import { copyFileSync, existsSync, readFileSync } from 'node:fs'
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

export function readEnv(dir) {
  const file = join(dir, '.env')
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
