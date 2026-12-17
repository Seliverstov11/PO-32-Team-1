import { Prisma } from '../generated/prisma/client'

export const UNITS = ['kg', 'l', 'pcs'] as const
export type Unit = (typeof UNITS)[number]

export const BASE_UNIT: Record<Unit, string> = { kg: 'г', l: 'мл', pcs: 'шт.' }
export const UNIT_TITLE: Record<Unit, string> = { kg: 'кг', l: 'л', pcs: 'шт.' }

const SCALE: Record<Unit, number> = { kg: 1000, l: 1000, pcs: 1 }

export type Dec = Prisma.Decimal
export type DecInput = Prisma.Decimal | number | string

const D = Prisma.Decimal
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP

export const ZERO = new D(0)

export function dec(v: DecInput): Dec {
  return v instanceof D ? v : new D(v)
}

export function qty3(v: DecInput): Dec {
  return dec(v).toDecimalPlaces(3, HALF_UP)
}

export function money2(v: DecInput): Dec {
  return dec(v).toDecimalPlaces(2, HALF_UP)
}

export function isUnit(u: string): u is Unit {
  return (UNITS as readonly string[]).includes(u)
}

export function toPurchase(base: DecInput, unit: Unit): Dec {
  return dec(base).div(SCALE[unit])
}

export function perPortion(batchQty: DecInput, batchPortions: number): Dec {
  return qty3(dec(batchQty).div(batchPortions))
}

export function requiredStock(batchQty: DecInput, batchPortions: number, portions: number, unit: Unit): Dec {
  return qty3(toPurchase(dec(batchQty).mul(portions).div(batchPortions), unit))
}

export function lineCost(batchQty: DecInput, unit: Unit, unitCost: DecInput): Dec {
  return toPurchase(batchQty, unit).mul(dec(unitCost))
}

export function portionCost(lines: { quantity: DecInput; unit: Unit; unitCost: DecInput }[], batchPortions: number): Dec {
  const total = lines.reduce((sum, l) => sum.add(lineCost(l.quantity, l.unit, l.unitCost)), ZERO)
  return money2(total.div(batchPortions))
}

export function averageCost(stock: DecInput, cost: DecInput, received: DecInput, price: DecInput): Dec {
  const s = dec(stock)
  const r = dec(received)
  const total = s.add(r)
  if (total.lte(0)) return money2(price)
  if (s.lte(0)) return money2(price)
  return money2(s.mul(dec(cost)).add(r.mul(dec(price))).div(total))
}

export function num(v: DecInput | null | undefined): number | null {
  return v === null || v === undefined ? null : dec(v).toNumber()
}
