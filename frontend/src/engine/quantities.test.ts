import { expect, test } from 'vitest'
import { PLAIN_BUDGET } from './budget'
import { area, holesInFloor, rect } from './geometry'
import { addPartition } from './plan'
import { keptPrice, linesOf, measure, rowsOf, shownPrice, shownQuantity, toCsv, totals } from './quantities'
import { surface, type Scene } from './scene'
import { buildScene, starterScene } from './starters'

/** A room of 5 by 4 by 2.5 metres with one door of 0.9 by 2.1 and one window of 1.5 by 1.2 */
function plain(): Scene {
  const s = starterScene('room'),
    r = s.rooms[0]
  return {
    ...s,
    rooms: [
      {
        ...r,
        x: 0,
        z: 0,
        points: rect(5, 4),
        height: 2.5,
        floor: surface('marble', '#f1efec'),
        walls: surface('paint', '#ecd2c7'),
        ceiling: surface('paint', '#ffffff'),
        own_walls: {},
      },
    ],
    partitions: [],
    objects: [],
    openings: [
      { id: 'd', kind: 'door', host: r.id, wall: 0, offset: 1, width: 0.9, height: 2.1, sill: 0 },
      { id: 'w', kind: 'window', host: r.id, wall: 1, offset: 2, width: 1.5, height: 1.2, sill: 0.9 },
    ],
  }
}

test('areas leave out doors and windows, and skirting leaves out doors', () => {
  const s = plain(),
    m = measure(s, s.rooms[0])
  expect(m.floor).toBeCloseTo(20)
  expect(m.ceiling).toBeCloseTo(20)
  expect(m.wall).toBeCloseTo(18 * 2.5 - 0.9 * 2.1 - 1.5 * 1.2)
  expect(m.skirting).toBeCloseTo(18 - 0.9)
})

test('both sides of an inside wall are counted', () => {
  const s = plain(),
    [next, id] = addPartition(s, 0, [-1, -1], [1, -1])
  expect(id).toBeTruthy()
  const p = next.partitions[0],
    long = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])
  expect(measure(next, next.rooms[0]).wall - measure(s, s.rooms[0]).wall).toBeCloseTo(2 * long * 2.5)
})

test('stairs leave a hole in the floor above and in the ceiling below', () => {
  const s = buildScene({ category: 'home', units: 'm', length: 12, width: 9, height: 2.8, rooms: 5, floors: 2 }).scene!
  const under = s.rooms.find((r) => s.stairs.some((x) => x.room_id === r.id))!,
    over = s.rooms.find((r) => r.level === 1 && holesInFloor(s, r).length)!,
    hole = area(holesInFloor(s, over)[0])
  expect(hole).toBeGreaterThan(2)
  expect(measure(s, over).floor).toBeCloseTo(area(over.points) - hole)
  expect(measure(s, under).ceiling).toBeCloseTo(area(under.points) - hole)
})

test('tiles, paint and wallpaper, with wastage', () => {
  const s = plain(),
    find = (x: Scene, group: string, a = PLAIN_BUDGET) => linesOf(x, a).find((l) => l.group === group)!
  const floor = find(s, 'floors')
  expect([floor.quantity, floor.unit]).toEqual([22, 'm2'])
  expect(floor.note).toBe('About 62 tiles of 60 × 60 cm') // 22 / 0.36 = 61.1
  // 41.31 m² × 1.05 × 2 coats / 10 m² = 8.68 litres
  expect(find(s, 'walls')).toMatchObject({ quantity: 9, unit: 'litre' })
  expect(find(s, 'walls', { ...PLAIN_BUDGET, coats: 1 }).quantity).toBe(4.5)
  const papered = { ...s, rooms: [{ ...s.rooms[0], walls: surface('stripe') }] }
  // 41.31 × 1.15 / 5.33 = 8.9 rolls
  expect(find(papered, 'walls')).toMatchObject({ quantity: 9, unit: 'roll' })
  const own = { ...s, rooms: [{ ...s.rooms[0], own_walls: { 2: surface('brick') } }] }
  expect(linesOf(own, PLAIN_BUDGET).filter((l) => l.group === 'walls')).toHaveLength(2)
})

test('same pieces share a line; other sizes and colours do not', () => {
  const s = starterScene('cafe'),
    o = s.objects[0],
    more: Scene = { ...s, objects: [o, { ...o, id: 'b' }, { ...o, id: 'c', scale: [1.2, 1, 1] }, { ...o, id: 'd', color: '#123456' }] } // prettier-ignore
  const lines = linesOf(more, PLAIN_BUDGET).filter((l) => l.key.startsWith('object'))
  expect(lines.map((l) => l.quantity).sort()).toEqual([1, 1, 2])
})

test('prices start empty; own prices and quantities add up by category', () => {
  const s = plain(),
    empty = rowsOf(s, PLAIN_BUDGET)
  expect(empty.every((r) => r.price === null && r.total === null)).toBe(true)
  expect(totals(empty)).toMatchObject({ total: 0, open: empty.length })
  const [floor, wall] = empty
  const rows = rowsOf(s, {
    ...PLAIN_BUDGET,
    lines: { [floor.key]: { price: 100 }, [wall.key]: { price: 10, quantity: 3 } },
    extras: [{ id: 'x', name: 'Delivery', quantity: 2, price: 25 }],
  })
  const t = totals(rows)
  expect(t.total).toBeCloseTo(2200 + 30 + 50)
  expect(t.groups.find((g) => g.group === 'other')).toMatchObject({ total: 50, open: 0 })
  expect(t.open).toBe(empty.length - 2)
})

test('feet show the same cost as metres', () => {
  const price = shownPrice(100, 'm2', 'ft'),
    quantity = shownQuantity(22, 'm2', 'ft')
  expect(price).toBeCloseTo(9.29)
  expect(quantity).toBeCloseTo(236.8)
  expect(keptPrice(price, 'm2', 'ft')).toBeCloseTo(100, 0)
  expect(shownPrice(5, 'litre', 'ft')).toBe(5)
})

test('the spreadsheet cannot run what somebody typed', () => {
  const rows = rowsOf(plain(), {
    ...PLAIN_BUDGET,
    extras: [{ id: 'x', name: '=HYPERLINK("http://x","a, b")', quantity: 1, price: 5 }],
  })
  const text = toCsv(rows, 'm', '₹'),
    last = text.trimEnd().split('\r\n').at(-1)!
  expect(text.startsWith('\uFEFFGroup,Item,')).toBe(true)
  expect(text).toContain('Price (₹)')
  expect(last).toContain(`"'=HYPERLINK(""http://x"",""a, b"")"`)
  expect(last).toContain(',5,5.00,')
})
