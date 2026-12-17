import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { after, before, describe, test } from 'node:test'

const require = createRequire(import.meta.url)
const url = process.env.TEST_DATABASE_URL
const SECRET = 'test-secret-test-secret-test-secret-42'
const ISSUER = 'http://auth.test'

describe('Склад, техкарты и заявки', { skip: url ? false : 'нужен TEST_DATABASE_URL с применёнными миграциями' }, () => {
  let app
  let base
  let db
  let dish
  let concurrency = true
  const tokens = {}
  const ids = { manager: randomUUID(), cook: randomUUID(), cashier: randomUUID() }
  const tag = randomUUID().slice(0, 6)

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
    concurrency = !process.env.TEST_NO_CONCURRENCY
    for (const role of Object.keys(ids)) {
      await db.query('INSERT INTO roles (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [role])
      await db.query('INSERT INTO profiles (id, full_name, role_id) SELECT $1, $2, id FROM roles WHERE name = $3', [
        ids[role],
        'Склад ' + role,
        role,
      ])
    }
    const category = await db.query(`INSERT INTO categories (name) VALUES ('Склад ' || $1) RETURNING id`, [tag])
    dish = (
      await db.query(
        `INSERT INTO dishes (category_id, name, price, available_quantity) VALUES ($1, $2, 900, 0) RETURNING id`,
        [category.rows[0].id, 'Плов ' + tag],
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

    const key = new TextEncoder().encode(SECRET)
    for (const [role, id] of Object.entries(ids)) {
      tokens[role] = await new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(id)
        .setIssuer(ISSUER + '/auth/v1')
        .setAudience('authenticated')
        .setExpirationTime('10m')
        .sign(key)
    }

    app = await NestFactory.create(AppModule, { logger: false })
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    await app.listen(0)
    base = `http://127.0.0.1:${app.getHttpServer().address().port}`
  })

  after(async () => {
    await app?.close()
    await db?.end()
  })

  const call = async (method, path, { as = 'manager', body, key } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + tokens[as],
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }

  const stockOf = async (id) => (await call('GET', '/ingredients/' + id)).body.stock
  const portions = async () =>
    (await db.query('SELECT available_quantity FROM dishes WHERE id = $1', [dish])).rows[0].available_quantity

  const ing = {}

  test('справочник: создание, поиск, защита от дублей, валидация, права', async () => {
    const rice = await call('POST', '/ingredients', { body: { name: `Рис ${tag}`, unit: 'kg', unitCost: 800, minStock: 0.5 } })
    assert.equal(rice.status, 201)
    assert.equal(rice.body.stock, 0)
    assert.equal(rice.body.baseUnit, 'г')
    assert.equal(rice.body.out, true)
    ing.rice = rice.body.id
    ing.milk = (await call('POST', '/ingredients', { body: { name: `Молоко ${tag}`, unit: 'l', unitCost: 600 } })).body.id
    ing.egg = (await call('POST', '/ingredients', { body: { name: `Яйцо ${tag}`, unit: 'pcs', unitCost: 60 } })).body.id

    const dup = await call('POST', '/ingredients', { body: { name: `  рис   ${tag.toUpperCase()} `, unit: 'kg' } })
    assert.equal(dup.status, 409)

    assert.equal((await call('POST', '/ingredients', { body: { name: 'Соль', unit: 'g' } })).status, 400)
    assert.equal((await call('POST', '/ingredients', { body: { name: 'Соль', unit: 'kg', unitCost: 1.555 } })).status, 400)
    assert.equal((await call('POST', '/ingredients', { as: 'cook', body: { name: 'Соль', unit: 'kg' } })).status, 403)
    assert.equal((await call('POST', '/ingredients', { as: 'cashier', body: { name: 'Соль', unit: 'kg' } })).status, 403)

    const found = await call('GET', `/ingredients?q=${encodeURIComponent('рис ' + tag)}`, { as: 'cashier' })
    assert.equal(found.status, 200)
    assert.deepEqual(found.body.map((i) => i.id), [ing.rice])
    assert.equal((await call('GET', '/ingredients', { as: 'cook' })).status, 200)
  })

  test('редактирование не меняет остаток, единица меняется только у пустой позиции', async () => {
    const edited = await call('PATCH', '/ingredients/' + ing.egg, { body: { name: `Яйцо куриное ${tag}`, minStock: 10 } })
    assert.equal(edited.status, 200)
    assert.equal(edited.body.name, `Яйцо куриное ${tag}`)
    assert.equal(edited.body.minStock, 10)
    assert.equal((await call('PATCH', '/ingredients/' + ing.egg, { body: { stock: 100 } })).status, 400)
    assert.equal((await call('PATCH', '/ingredients/' + ing.egg, { as: 'cook', body: { minStock: 1 } })).status, 403)
    const clash = await call('PATCH', '/ingredients/' + ing.egg, { body: { name: `РИС ${tag}` } })
    assert.equal(clash.status, 409)
  })

  test('техкарта: партия, норма на порцию, складские и ручные строки, себестоимость', async () => {
    const res = await call('PUT', '/recipes/' + dish, {
      as: 'cook',
      body: {
        batchPortions: 10,
        items: [
          { ingredientId: ing.rice, name: `Рис ${tag}`, unit: 'kg', unitCost: 1, quantity: 2000 },
          { name: `Специи ${tag}`, unit: 'kg', unitCost: 5000, quantity: 20 },
          { ingredientId: ing.egg, name: 'Яйцо', unit: 'pcs', unitCost: 60, quantity: 5 },
        ],
      },
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.batchPortions, 10)
    const [rice, spice, egg] = res.body.items
    assert.equal(rice.stocked, true)
    assert.equal(rice.perPortion, 200)
    assert.equal(rice.unitCost, 800)
    assert.equal(spice.stocked, false)
    assert.equal(spice.ingredientId, null)
    assert.equal(spice.stock, null)
    assert.equal(spice.unitCost, null)
    assert.equal(spice.cost, null)
    assert.equal(res.body.unpriced, 1)
    assert.equal(egg.perPortion, 0.5)
    assert.equal(res.body.cost, 190)
    assert.equal(res.body.margin, 710)

    const manualRow = await db.query(`SELECT count(*)::int AS n FROM ingredients WHERE name = $1`, [`Специи ${tag}`])
    assert.equal(manualRow.rows[0].n, 0)

    const wrongUnit = await call('PUT', '/recipes/' + dish, {
      as: 'cook',
      body: { items: [{ ingredientId: ing.milk, name: 'Молоко', unit: 'kg', unitCost: 1, quantity: 100 }] },
    })
    assert.equal(wrongUnit.status, 400)
  })

  test('нехватка продуктов блокирует приготовление и показывает, чего не хватает', async () => {
    const check = await call('POST', '/stock/check', { as: 'cashier', body: { dishId: dish, portions: 5 } })
    assert.equal(check.status, 200)
    assert.equal(check.body.ok, false)
    assert.deepEqual(check.body.manualLines, [`Специи ${tag}`])
    const short = Object.fromEntries(check.body.shortages.map((s) => [s.ingredientId, s.missing]))
    assert.equal(short[ing.rice], 1)
    assert.equal(short[ing.egg], 2.5)

    const before = await portions()
    const res = await call('POST', `/dishes/${dish}/restock`, { as: 'cook', body: { amount: 5 }, key: randomUUID() })
    assert.equal(res.status, 409)
    assert.match(res.body.message, /не хватает/)
    assert.equal(res.body.shortages.length, 2)
    assert.equal(await portions(), before)
    assert.equal(await stockOf(ing.rice), 0)
  })

  test('поступление увеличивает остаток и пересчитывает среднюю цену, повтор не дублирует', async () => {
    const key = randomUUID()
    const body = {
      comment: 'Закупка на рынке',
      items: [
        { ingredientId: ing.rice, quantity: 0.5, unitCost: 1000 },
        { ingredientId: ing.egg, quantity: 30, unitCost: 60 },
      ],
    }
    const first = await call('POST', '/stock/receipts', { body, key })
    assert.equal(first.status, 201)
    assert.equal(first.body.type, 'receipt')
    assert.equal(first.body.by, 'Склад manager')
    assert.equal(first.body.movements.length, 2)
    const again = await call('POST', '/stock/receipts', { body, key })
    assert.equal(again.body.id, first.body.id)
    assert.equal(await stockOf(ing.rice), 0.5)

    await call('POST', '/stock/receipts', { body: { items: [{ ingredientId: ing.rice, quantity: 1.5, unitCost: 2000 }] }, key: randomUUID() })
    const rice = (await call('GET', '/ingredients/' + ing.rice)).body
    assert.equal(rice.stock, 2)
    assert.equal(rice.unitCost, 1750)

    await call('POST', '/stock/receipts', { body: { items: [{ ingredientId: ing.milk, quantity: 0.1, unitCost: 600 }] }, key: randomUUID() })
    await call('POST', '/stock/receipts', { body: { items: [{ ingredientId: ing.milk, quantity: 0.2, unitCost: 600 }] }, key: randomUUID() })
    assert.equal(await stockOf(ing.milk), 0.3)

    const unit = await call('PATCH', '/ingredients/' + ing.rice, { body: { unit: 'l' } })
    assert.equal(unit.status, 409)
    const fresh = await call('POST', '/ingredients', { body: { name: `Мука ${tag}`, unit: 'kg' } })
    assert.equal((await call('PATCH', '/ingredients/' + fresh.body.id, { body: { unit: 'pcs' } })).body.unit, 'pcs')

    assert.equal((await call('POST', '/stock/receipts', { as: 'cook', body, key: randomUUID() })).status, 403)
    const bad = await call('POST', '/stock/receipts', { body: { items: [{ ingredientId: ing.rice, quantity: -1, unitCost: 1 }] } })
    assert.equal(bad.status, 400)
  })

  test('приготовление атомарно списывает продукты по техкарте и связано с операцией кухни', async () => {
    const before = await portions()
    const res = await call('POST', `/dishes/${dish}/restock`, { as: 'cook', body: { amount: 5 }, key: randomUUID() })
    assert.equal(res.status, 201)
    assert.equal(await portions(), before + 5)
    assert.equal(await stockOf(ing.rice), 1)
    assert.equal(await stockOf(ing.egg), 27.5)

    const ops = await call('GET', `/stock/operations?type=cooking&ingredientId=${ing.rice}`, { as: 'cook' })
    assert.equal(ops.status, 200)
    const op = ops.body.items[0]
    assert.equal(op.dishId, dish)
    assert.equal(op.portions, 5)
    assert.ok(op.kitchenOperationId)
    assert.deepEqual(op.movements.map((m) => m.quantity).sort(), [-1, -2.5])
    assert.equal((await call('GET', '/stock/operations', { as: 'cashier' })).status, 403)
  })

  test('блюдо дня с порциями списывает продукты, при нехватке не добавляется', async () => {
    const category = await db.query(`SELECT category_id FROM dishes WHERE id = $1`, [dish])
    const soup = (
      await db.query(`INSERT INTO dishes (category_id, name, price, available_quantity) VALUES ($1, $2, 700, 0) RETURNING id`, [
        category.rows[0].category_id,
        'Борщ ' + tag,
      ])
    ).rows[0].id
    const card = await call('PUT', '/recipes/' + soup, {
      as: 'cook',
      body: { batchPortions: 20, items: [{ ingredientId: ing.rice, name: 'Рис', unit: 'kg', unitCost: 1, quantity: 4000 }] },
    })
    assert.equal(card.body.items[0].perPortion, 200)
    const rice = await stockOf(ing.rice)

    const short = await call('POST', '/menu/today', { as: 'cook', body: { dishId: soup, stock: 50 } })
    assert.equal(short.status, 409)
    const inMenu = await db.query(
      `SELECT count(*)::int AS n FROM menu_items mi JOIN menu_days md ON md.id = mi.menu_day_id WHERE mi.dish_id = $1`,
      [soup],
    )
    assert.equal(inMenu.rows[0].n, 0)
    assert.equal(await stockOf(ing.rice), rice)

    const ok = await call('POST', '/menu/today', { as: 'cook', body: { dishId: soup, stock: 2 } })
    assert.equal(ok.status, 201)
    assert.equal(ok.body.stock, 2)
    assert.equal(Math.round((await stockOf(ing.rice)) * 1000), Math.round((rice - 0.4) * 1000))
  })

  test('продажа уменьшает только готовые порции, склад не трогает', async () => {
    await db.query(`INSERT INTO shifts (opening_cash, opened_at, open_key)
      SELECT 0, now() - interval '1 hour', gen_random_uuid() WHERE NOT EXISTS (SELECT 1 FROM shifts WHERE status = 'open')`)
    const rice = await stockOf(ing.rice)
    const sale = await call('POST', '/sales', {
      as: 'cashier',
      key: randomUUID(),
      body: { paymentMethod: 'kaspi', items: [{ dishId: dish, quantity: 1 }] },
    })
    assert.equal(sale.status, 201)
    assert.equal(await stockOf(ing.rice), rice)
  })

  test('корректировка и списание порчи с причиной, в минус уйти нельзя', async () => {
    const adj = await call('POST', '/stock/adjustments', {
      key: randomUUID(),
      body: { reason: 'Инвентаризация', items: [{ ingredientId: ing.rice, actual: 0.4 }, { ingredientId: ing.milk, actual: 0.3 }] },
    })
    assert.equal(adj.status, 201)
    assert.equal(adj.body.movements.length, 1)
    assert.equal(adj.body.movements[0].quantity, -0.2)
    assert.equal(await stockOf(ing.rice), 0.4)

    const same = await call('POST', '/stock/adjustments', {
      body: { reason: 'Повтор', items: [{ ingredientId: ing.rice, actual: 0.4 }] },
    })
    assert.equal(same.status, 400)

    const noReason = await call('POST', '/stock/writeoffs', { body: { items: [{ ingredientId: ing.egg, quantity: 1 }] } })
    assert.equal(noReason.status, 400)
    const tooMuch = await call('POST', '/stock/writeoffs', {
      body: { reason: 'Испортилось', items: [{ ingredientId: ing.egg, quantity: 1000 }] },
    })
    assert.equal(tooMuch.status, 409)
    const spoiled = await call('POST', '/stock/writeoffs', {
      key: randomUUID(),
      body: { reason: 'Разбились', items: [{ ingredientId: ing.egg, quantity: 2 }] },
    })
    assert.equal(spoiled.status, 201)
    assert.equal(spoiled.body.reason, 'Разбились')
    assert.equal(await stockOf(ing.egg), 25.5)

    const history = await call('GET', `/stock/operations?ingredientId=${ing.rice}`)
    const balances = history.body.items.flatMap((o) => o.movements.filter((m) => m.ingredientId === ing.rice))
    assert.equal(balances[0].balanceAfter, 0.4)
  })

  test('заявка: статусы, одобрение не меняет остаток, частичное и полное поступление', async () => {
    const key = randomUUID()
    const body = {
      comment: 'На неделю',
      items: [
        { ingredientId: ing.rice, quantity: 5 },
        { name: `Масло ${tag}`, unit: 'l', quantity: 2 },
      ],
    }
    const created = await call('POST', '/supply-requests', { as: 'cook', body, key })
    assert.equal(created.status, 201)
    assert.equal(created.body.status, 'new')
    assert.equal(created.body.statusTitle, 'Новая')
    const id = created.body.id
    const repeat = await call('POST', '/supply-requests', { as: 'cook', body, key })
    assert.equal(repeat.status, 200)
    assert.equal(repeat.body.id, id)

    assert.equal((await call('POST', '/supply-requests', { as: 'cashier', body })).status, 403)
    assert.equal((await call('PATCH', `/supply-requests/${id}/status`, { as: 'cook', body: { status: 'approved' } })).status, 403)

    const early = await call('POST', '/stock/receipts', {
      body: { requestId: id, items: [{ ingredientId: ing.rice, quantity: 1, unitCost: 900, requestItemId: created.body.items[0].id }] },
    })
    assert.equal(early.status, 409)

    assert.equal((await call('PATCH', `/supply-requests/${id}/status`, { body: { status: 'done' } })).status, 409)
    assert.equal((await call('PATCH', `/supply-requests/${id}/status`, { body: { status: 'review' } })).body.status, 'review')
    const rice = await stockOf(ing.rice)
    const approved = await call('PATCH', `/supply-requests/${id}/status`, { body: { status: 'approved', comment: 'Ок' } })
    assert.equal(approved.body.status, 'approved')
    assert.equal(approved.body.decidedBy, 'Склад manager')
    assert.equal(await stockOf(ing.rice), rice)

    const oil = await call('POST', '/ingredients', { body: { name: `Масло ${tag}`, unit: 'l' } })
    const [riceItem, oilItem] = created.body.items
    const partial = await call('POST', '/stock/receipts', {
      key: randomUUID(),
      body: { requestId: id, items: [{ ingredientId: ing.rice, quantity: 3, unitCost: 900, requestItemId: riceItem.id }] },
    })
    assert.equal(partial.status, 201)
    assert.equal(partial.body.requestNumber, created.body.number)
    let request = (await call('GET', '/supply-requests/' + id, { as: 'cook' })).body
    assert.equal(request.status, 'partial')
    assert.equal(request.items[0].received, 3)
    assert.equal(request.items[0].remaining, 2)
    assert.equal(await stockOf(ing.rice), rice + 3)

    await call('POST', '/stock/receipts', {
      key: randomUUID(),
      body: {
        requestId: id,
        items: [
          { ingredientId: ing.rice, quantity: 2, unitCost: 900, requestItemId: riceItem.id },
          { ingredientId: oil.body.id, quantity: 2, unitCost: 1200, requestItemId: oilItem.id },
        ],
      },
    })
    request = (await call('GET', '/supply-requests/' + id)).body
    assert.equal(request.status, 'done')
    assert.equal(request.progress, 100)
    assert.equal(request.items[1].ingredientId, oil.body.id)

    const other = await call('POST', '/supply-requests', { as: 'cook', body: { items: [{ ingredientId: ing.egg, quantity: 10 }] } })
    const noReason = await call('PATCH', `/supply-requests/${other.body.id}/status`, { body: { status: 'rejected' } })
    assert.equal(noReason.status, 400)
    const rejected = await call('PATCH', `/supply-requests/${other.body.id}/status`, {
      body: { status: 'rejected', comment: 'Яиц хватает' },
    })
    assert.equal(rejected.body.status, 'rejected')
    assert.equal(rejected.body.decisionComment, 'Яиц хватает')
    assert.equal((await call('PATCH', `/supply-requests/${other.body.id}/status`, { body: { status: 'approved' } })).status, 409)

    const free = await call('POST', '/stock/receipts', {
      key: randomUUID(),
      body: { items: [{ ingredientId: ing.egg, quantity: 10, unitCost: 55 }] },
    })
    assert.equal(free.status, 201)
    assert.equal(free.body.requestId, null)

    const mine = await call('GET', '/supply-requests?mine=true', { as: 'cook' })
    assert.ok(mine.body.every((r) => r.createdBy === 'Склад cook'))
  })

  test('параллельное приготовление не уводит склад в минус', async (t) => {
    if (!concurrency) return t.skip('TEST_NO_CONCURRENCY: локальная база не держит параллельные транзакции')
    await call('POST', '/stock/adjustments', {
      key: randomUUID(),
      body: { reason: 'Тест', items: [{ ingredientId: ing.rice, actual: 1.5 }, { ingredientId: ing.egg, actual: 100 }] },
    })
    const results = await Promise.all(
      Array.from({ length: 4 }, () => call('POST', `/dishes/${dish}/restock`, { as: 'cook', body: { amount: 5 }, key: randomUUID() })),
    )
    assert.equal(results.filter((r) => r.status === 201).length, 1)
    assert.equal(results.filter((r) => r.status === 409).length, 3)
    assert.equal(await stockOf(ing.rice), 0.5)
  })
})
