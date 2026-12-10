const TIMEZONE = process.env.BUSINESS_TIMEZONE || 'Asia/Almaty'

export function businessDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

function offsetMinutes(at: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value
  const m = name?.match(/GMT([+-])(\d{2}):(\d{2})/)
  if (!m) return 0
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}

export function localDateTime(date: string, time: string): Date {
  const naive = new Date(`${date}T${time}:00Z`)
  return new Date(naive.getTime() - offsetMinutes(naive) * 60_000)
}

export function dayRange(date: string): { start: Date; end: Date } {
  const start = localDateTime(date, '00:00')
  return { start, end: new Date(start.getTime() + 24 * 3_600_000) }
}

export function dateColumn(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

export function formatTime(at: Date): string {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const MENU_DAYS_AHEAD = 7

export function isMenuDate(date: string): boolean {
  const today = businessDate()
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today && date <= addDays(today, MENU_DAYS_AHEAD)
}
