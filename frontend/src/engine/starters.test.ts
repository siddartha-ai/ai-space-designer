import { expect, test } from 'vitest'
import { CATEGORY_KEYS, FLOORS, formatLength, KINDS, WALLS } from './scene'
import { halfExtents, starterScene } from './starters'
import { mix } from './surfaces'

test.each(CATEGORY_KEYS)('the %s starter is valid and fits its room', (c) => {
  const s = starterScene(c),
    room = s.rooms[0]
  expect(FLOORS).toContain(room.floor.material)
  expect(WALLS).toContain(room.walls.material)
  expect(new Set(s.objects.map((o) => o.id)).size).toBe(s.objects.length)
  for (const o of s.objects) {
    const [a, b] = o.kind === 'art' ? [0, 0] : halfExtents(o)
    expect(Math.abs(o.x) + a, `${o.kind} ${o.id} along the length`).toBeLessThanOrEqual(room.size.length / 2 + 0.001)
    expect(Math.abs(o.z) + b, `${o.kind} ${o.id} along the width`).toBeLessThanOrEqual(room.size.width / 2 + 0.001)
  }
})

test.each(CATEGORY_KEYS)('furniture in the %s starter does not overlap', (c) => {
  const flat = ['rug', 'pendant', 'art']
  const items = starterScene(c).objects.filter((o) => !flat.includes(o.kind) && o.rotation % 90 === 0)
  for (let i = 0; i < items.length; i++)
    for (const b of items.slice(i + 1)) {
      const a = items[i],
        [aw, ad] = halfExtents(a),
        [bw, bd] = halfExtents(b)
      const clear = Math.abs(a.x - b.x) >= aw + bw - 0.02 || Math.abs(a.z - b.z) >= ad + bd - 0.02
      expect(clear, `${KINDS[a.kind].name} and ${KINDS[b.kind].name}`).toBe(true)
    }
})

test('lengths are shown in the chosen unit', () => {
  expect([formatLength(3.048, 'm'), formatLength(3.048, 'ft'), formatLength(3.048, 'in')]).toEqual([
    '3.05 m',
    '10 ft',
    '120 in',
  ])
})

test('mix goes from the first colour to the second', () => {
  expect([mix('#000000', '#ffffff', 0), mix('#000000', '#ffffff', 0.5), mix('#102030', '#ffffff', 1)]).toEqual([
    '#000000',
    '#808080',
    '#ffffff',
  ])
})
