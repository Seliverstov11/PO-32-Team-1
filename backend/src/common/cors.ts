const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

export function corsOrigins(): (string | RegExp)[] {
  const list: (string | RegExp)[] = (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
  if (process.env.NODE_ENV !== 'production') list.push(LOCAL_ORIGIN)
  return list
}
