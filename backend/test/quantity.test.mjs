import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, test } from 'node:test'

const require = createRequire(import.meta.url)
const q = require('../dist/stock/quantity')

describe('Точная арифметика склада', () => {
  test('норма на порцию = количество на партию / выход партии', () => {
    assert.equal(q.perPortion(2000, 10).toString(), '200')
    assert.equal(q.perPortion(1000, 3).toString(), '333.333')
  })

  test('потребность в единицах закупки: граммы → кг, мл → л, шт. без пересчёта', () => {
    assert.equal(q.requiredStock(2000, 10, 5, 'kg').toString(), '1')
    assert.equal(q.requiredStock(150, 1, 3, 'l').toString(), '0.45')
    assert.equal(q.requiredStock(1, 2, 3, 'pcs').toString(), '1.5')
  })

  test('нет ошибок округления float', () => {
    assert.equal(q.dec('0.1').add(q.dec('0.2')).toString(), '0.3')
    assert.equal(q.lineCost(100, 'kg', '0.7').mul(3).toString(), '0.21')
  })

  test('себестоимость порции из партии', () => {
    const cost = q.portionCost(
      [
        { quantity: 1000, unit: 'kg', unitCost: 800 },
        { quantity: 800, unit: 'kg', unitCost: 3500 },
      ],
      10,
    )
    assert.equal(cost.toString(), '360')
  })

  test('средняя закупочная цена взвешивается по количеству', () => {
    assert.equal(q.averageCost(0.5, 1000, 0.5, 2000).toString(), '1500')
    assert.equal(q.averageCost(0, 1000, 2, 700).toString(), '700')
    assert.equal(q.averageCost(1, 100, 2, 101).toString(), '100.67')
  })

  test('проверка единиц', () => {
    assert.ok(q.isUnit('kg') && q.isUnit('l') && q.isUnit('pcs'))
    assert.ok(!q.isUnit('g') && !q.isUnit('ml'))
  })
})
