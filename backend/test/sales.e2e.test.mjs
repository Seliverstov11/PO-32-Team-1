import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, test } from 'node:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const url = process.env.TEST_DATABASE_URL
const SECRET = 'test-secret-test-secret-test-secret-42'
const ISSUER = 'http://auth.test'

describe('Продажи', { skip: url ? false : 'нужен TEST_DATABASE_URL с применёнными миграциями' }, () => {
  let app
  let base
  let db
  let cashier
  let cook
  let dish
  const ids = { cashier: randomUUID(), cook: randomUUID() }

  before(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      DIRECT_URL: url,
      SUPABASE_URL: ISSUER,
      SUPABASE_JWT_SECRET: SECRET,
      AUTH_DISABLED: 'false',
    })
    require('reflect-metadata')
    const { NestFactory } = require('@nestjs/core')
    const { ValidationPipe } = require('@nestjs/common')
    const { AppModule } = require('../dist/app.module')
    const { businessDate, dateColumn } = require('../dist/common/time')
    const { Client } = require('pg')
    const { SignJWT } = await import('jose')

    db = new Client({ connectionString: url })
    await db.connect()
    for (const role of ['manager', 'cashier', 'cook']) {
      await db.query('INSERT INTO roles (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [role])
    }
    for (const [role, id] of Object.entries(ids)) {
      await db.query('INSERT INTO profiles (id, full_name, role_id) SELECT $1, $2, id FROM roles WHERE name = $3', [
        id,
        'Тест ' + role,
        role,
      ])
    }
    const category = await db.query(
      `INSERT INTO categories (name) VALUES ('Тест ' || $1) RETURNING id`,
      [randomUUID().slice(0, 8)],
    )
    dish = (
      await db.query(
        `INSERT INTO dishes (category_id, name, price, available_quantity) VALUES ($1, 'Тестовый суп', 700, 50) RETURNING id`,
        [category.rows[0].id],
      )
    ).rows[0].id
    const day = await db.query(
      `INSERT INTO menu_days (id, date, updated_at) VALUES (gen_random_uuid(), $1, now())
       ON CONFLICT (date) DO UPDATE SET date = EXCLUDED.date RETURNING id`,
      [dateColumn(businessDate())],
    )
    await db.query(`INSERT INTO menu_items (id, menu_day_id, dish_id) VALUES (gen_random_uuid(), $1, $2)`, [
      day.rows[0].id,
      dish,
    ])

    await openShift()

    const key = new TextEncoder().encode(SECRET)
    const token = (sub) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(sub)
        .setIssuer(ISSUER + '/auth/v1')
        .setAudience('authenticated')
        .setExpirationTime('10m')
        .sign(key)
    cashier = await token(ids.cashier)
    cook = await token(ids.cook)

    app = await NestFactory.create(AppModule, { logger: false })
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    await app.listen(0)
    base = `http://127.0.0.1:${app.getHttpServer().address().port}`
  })

  const openShift = async () => {
    const open = await db.query(`SELECT id FROM shifts WHERE status = 'open'`)
    if (open.rowCount) return
    await db.query(
      `INSERT INTO shifts (opening_cash, opened_at, open_key) VALUES (0, now() - interval '1 hour', gen_random_uuid())`,
    )
  }

  after(async () => {
    await app?.close()
    await db?.end()
  })

  const post = (body, { token = cashier, key = body.idempotencyKey } = {}) =>
    fetch(base + '/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    })

  const sale = (patch = {}) => ({
    idempotencyKey: randomUUID(),
    paymentMethod: 'cash',
    receivedAmount: 2000,
    items: [{ dishId: dish, quantity: 2 }],
    createdAt: new Date().toISOString(),
    ...patch,
  })

  const stock = async () =>
    (await db.query('SELECT available_quantity FROM dishes WHERE id = $1', [dish])).rows[0].available_quantity

  test('сохраняет продажу, позиции, сумму, сдачу и списывает порции', async () => {
    const before = await stock()
    const body = sale()
    const res = await post(body)
    assert.equal(res.status, 201)
    const view = await res.json()
    assert.equal(view.total, 1400)
    assert.equal(view.changeAmount, 600)
    assert.equal(view.portions, 2)

    const rows = await db.query(
      `SELECT s.total_amount, s.change_amount, s.cashier_id, i.quantity, i.unit_price, i.line_total
       FROM sales s JOIN order_items i ON i.sale_id = s.id WHERE s.idempotency_key = $1`,
      [body.idempotencyKey],
    )
    assert.equal(rows.rowCount, 1)
    assert.equal(Number(rows.rows[0].total_amount), 1400)
    assert.equal(Number(rows.rows[0].line_total), 1400)
    assert.equal(rows.rows[0].quantity, 2)
    assert.equal(rows.rows[0].cashier_id, ids.cashier)
    assert.equal(await stock(), before - 2)
  })

  test('повторная отправка с тем же ключом не создаёт дубликат', async () => {
    const body = sale({ paymentMethod: 'kaspi', receivedAmount: undefined })
    const first = await (await post(body)).json()
    const results = await Promise.all([post(body), post(body)])
    for (const r of results) {
      assert.equal(r.status, 200)
      assert.equal((await r.json()).number, first.number)
    }
    const count = await db.query('SELECT count(*)::int AS n FROM sales WHERE idempotency_key = $1', [body.idempotencyKey])
    assert.equal(count.rows[0].n, 1)
  })

  test('тот же ключ для другой продажи — 409', async () => {
    const body = sale()
    await post(body)
    const res = await post({ ...body, items: [{ dishId: dish, quantity: 1 }] })
    assert.equal(res.status, 409)
    assert.match((await res.json()).message, /другой продажи/)
  })

  test('понятные ошибки валидации', async () => {
    const bad = await post(sale({ items: [{ dishId: 1, quantity: 1 }] }))
    assert.equal(bad.status, 400)
    assert.ok((await bad.json()).message.some((m) => m.includes('dishId')))

    const short = await post(sale({ receivedAmount: 100 }))
    assert.equal(short.status, 400)
    assert.match((await short.json()).message, /Получено меньше итога/)

    const anon = await fetch(base + '/sales', { method: 'POST' })
    assert.equal(anon.status, 401)

    const cookSale = await post(sale(), { token: cook })
    assert.equal(cookSale.status, 403)
  })

  test('чек по цене кассы принимается, если цена действовала после загрузки меню', async () => {
    const menuAt = new Date(Date.now() - 10 * 60_000).toISOString()
    await db.query('UPDATE dishes SET price = 900 WHERE id = $1', [dish])
    try {
      const body = sale({ items: [{ dishId: dish, quantity: 1, unitPrice: 700 }], receivedAmount: 700, menuAt })
      const res = await post(body)
      assert.equal(res.status, 201)
      const view = await res.json()
      assert.equal(view.total, 700)
      const line = await db.query(
        `SELECT i.unit_price FROM order_items i JOIN sales s ON s.id = i.sale_id WHERE s.idempotency_key = $1`,
        [body.idempotencyKey],
      )
      assert.equal(Number(line.rows[0].unit_price), 700)

      const fresh = await post(sale({ items: [{ dishId: dish, quantity: 1, unitPrice: 900 }], receivedAmount: 900 }))
      assert.equal(fresh.status, 201)

      const fake = await post(sale({ items: [{ dishId: dish, quantity: 1, unitPrice: 1 }], menuAt }))
      assert.equal(fake.status, 400)
      assert.match((await fake.json()).message, /не действовала/)

      const late = await post(
        sale({ items: [{ dishId: dish, quantity: 1, unitPrice: 700 }], menuAt: new Date(Date.now() + 60_000).toISOString() }),
      )
      assert.equal(late.status, 201)
      const history = await db.query('SELECT old_price, new_price FROM dish_price_history WHERE dish_id = $1', [dish])
      assert.deepEqual(history.rows.map((r) => [Number(r.old_price), Number(r.new_price)]), [[700, 900]])
    } finally {
      await db.query('UPDATE dishes SET price = 700 WHERE id = $1', [dish])
    }
  })

  test('без открытой смены продажа отклоняется, порции не списываются', async () => {
    const before = await stock()
    const open = await db.query(`UPDATE shifts SET status = 'closed', closed_at = now() WHERE status = 'open' RETURNING id`)
    try {
      const body = sale()
      const res = await post(body)
      assert.equal(res.status, 409)
      assert.match((await res.json()).message, /Смена не открыта/)
      const count = await db.query('SELECT count(*)::int AS n FROM sales WHERE idempotency_key = $1', [body.idempotencyKey])
      assert.equal(count.rows[0].n, 0)
      assert.equal(await stock(), before)
    } finally {
      if (open.rowCount) await db.query(`UPDATE shifts SET status = 'open', closed_at = NULL WHERE id = $1`, [open.rows[0].id])
      await openShift()
    }
  })

  test('нельзя продать больше остатка', async () => {
    await db.query('UPDATE dishes SET available_quantity = 3 WHERE id = $1', [dish])
    const res = await post(sale({ items: [{ dishId: dish, quantity: 4 }], receivedAmount: 5000 }))
    assert.equal(res.status, 409)
    assert.match((await res.json()).message, /осталось 3 порц/)
    assert.equal(await stock(), 3)
  })

  test('параллельные продажи из двух окон не уходят в минус', async (t) => {
    if (process.env.TEST_NO_CONCURRENCY) return t.skip('TEST_NO_CONCURRENCY: локальная база не держит параллельные транзакции')
    await db.query('UPDATE dishes SET available_quantity = 5 WHERE id = $1', [dish])
    const bodies = Array.from({ length: 6 }, () => sale({ items: [{ dishId: dish, quantity: 2 }] }))
    const results = await Promise.all(bodies.map((b) => post(b)))
    const ok = results.filter((r) => r.status === 201).length
    const rejected = results.filter((r) => r.status === 409).length
    assert.equal(ok, 2)
    assert.equal(rejected, 4)
    assert.equal(await stock(), 1)
    const keys = bodies.map((b) => b.idempotencyKey)
    const saved = await db.query('SELECT count(*)::int AS n FROM sales WHERE idempotency_key = ANY($1::uuid[])', [keys])
    assert.equal(saved.rows[0].n, 2)
    await db.query('UPDATE dishes SET available_quantity = 50 WHERE id = $1', [dish])
  })

  test('сокет без токена получает auth:error, с токеном — события после сохранения', async () => {
    const { io } = await import('socket.io-client')
    const anon = io(base, { transports: ['websocket'], reconnection: false })
    const denied = await new Promise((resolve) => anon.on('auth:error', resolve))
    assert.equal(denied.status, 401)
    anon.close()

    const socket = io(base, { transports: ['websocket'], auth: { token: cook }, reconnection: false })
    await new Promise((resolve) => socket.on('connect', resolve))
    const events = []
    const got = (name) =>
      new Promise((resolve) =>
        socket.on(name, (payload) => {
          events.push(name)
          resolve(payload)
        }),
      )
    const waiting = Promise.all([got('sales:new'), got('menu:stock'), got('kitchen:overview')])
    const body = sale()
    await post(body)
    const [newSale, stockUpdate] = await waiting
    socket.close()

    assert.equal(newSale.idempotencyKey, body.idempotencyKey)
    const row = stockUpdate.find((d) => d.id === dish)
    assert.equal(row.stock, await stock())
    const sold = await db.query(
      `SELECT sum(i.quantity)::int AS n FROM order_items i JOIN sales s ON s.id = i.sale_id
       WHERE i.dish_id = $1 AND s.status = 'completed'`,
      [dish],
    )
    assert.equal(row.sold, sold.rows[0].n)
  })
})
