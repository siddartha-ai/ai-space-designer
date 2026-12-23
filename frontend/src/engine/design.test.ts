import { expect, test } from 'vitest'
import { arrange } from './arrange'
import { buildPlan, readBrief, readPlan } from './brief'
import { area, overlap, problems } from './geometry'
import { doorways, fitsIn, footprint } from './plan'
import { applyReading, partsIn, readColours, readReading, type Choice, type Reading } from './reading'
import { KINDS, offFloor, type Scene } from './scene'
import { SHOWROOMS } from './showrooms'
import { starterScene } from './starters'

/** Everything stands inside its room, off other furniture and clear of the doors */
function sound(scene: Scene) {
  expect(problems(scene)).toEqual([])
  for (const room of scene.rooms) {
    const here = scene.objects.filter((o) => o.room_id === room.id),
      solid = here.filter((o) => !offFloor(o.kind) && o.y < 0.1)
    for (const o of here) expect(fitsIn(room.points, o), `${o.kind} is inside`).toBe(true)
    for (const [i, a] of solid.entries()) {
      for (const way of doorways(scene, room)) expect(overlap(footprint(a), way), `${a.kind} in a doorway`).toBe(false)
      for (const b of solid.slice(i + 1)) {
        // chairs go under tables, stools under counters
        if (/chair|stool/.test(a.kind + b.kind)) continue
        expect(overlap(footprint(a), footprint(b)), `${a.kind} and ${b.kind}`).toBe(false)
      }
    }
  }
}
const kinds = (s: Scene) => s.objects.map((o) => o.kind)

const reading: Reading = readReading({
  space: 'Bedroom',
  style: 'Oak and marble',
  style_sure: 'sure',
  palette: ['#b99772', '#e6ddd2'],
  floor: { text: 'Oak boards', sample: 'Oak planks', color: null, sure: 'likely' },
  walls: { text: 'Oak panels', sample: 'Oak wall panels', color: null, sure: 'sure' },
  accent: { text: 'Marble', sample: 'White marble', color: null, sure: 'sure' },
  ceiling: null,
  cove: true,
  downlights: null,
  light: { text: 'Low sun', preset: 'golden', sure: 'sure' },
  furniture: [
    { text: 'Wide bed', kind: 'channelbed', count: 1, spot: 'back', sure: 'sure' },
    { text: 'Cabinets', kind: 'floatnight', count: 2, sure: 'sure' },
    { text: 'A chair', kind: 'armchair', count: 1, sure: 'guess' },
    { text: 'A sculpture', kind: null, count: 1, sure: 'likely' },
  ],
  unclear: ['The side behind the camera'],
})
const all: Choice = { parts: partsIn(reading), without: [], clear: true, variant: 0 }

test('a picture is fitted to the real room, only with the chosen parts', () => {
  const was = starterScene('room'),
    copy = structuredClone(was),
    room = was.rooms[0]
  const { scene, left } = applyReading(was, room.id, reading, all)
  expect(was).toEqual(copy)
  expect(left).toEqual([])
  expect(scene.rooms[0].points).toEqual(room.points)
  expect(scene.openings).toEqual(was.openings)
  expect(scene.lighting.preset).toBe('golden')
  expect(Object.keys(scene.rooms[0].own_walls ?? {})).toHaveLength(1)
  expect(kinds(scene).sort()).toEqual(['armchair', 'channelbed', 'floatnight', 'floatnight'])
  sound(scene)

  const floor = applyReading(was, room.id, reading, { ...all, parts: ['floor'] }).scene
  expect(floor.rooms[0].floor).toEqual(scene.rooms[0].floor)
  expect({ ...floor.rooms[0], floor: null }).toEqual({ ...room, floor: null })
  expect([floor.objects, floor.lighting]).toEqual([was.objects, was.lighting])

  const some = applyReading(was, room.id, reading, { ...all, parts: ['furniture'], without: [2] }).scene
  expect(kinds(some)).not.toContain('armchair')
  expect(some.rooms).toEqual(was.rooms)
})

test('coloured bands of the old walls do not stay behind', () => {
  const s = SHOWROOMS.blue(),
    old = s.rooms[0].trim!,
    now = applyReading(s, s.rooms[0].id, reading, { ...all, parts: ['walls'] }).scene.rooms[0].trim!
  expect(now.skirting.color).not.toBe(old.skirting.color)
  expect(now.beam!.color).not.toBe(old.beam!.color)
})

test('furniture that stays is worked around, and what does not fit is said', () => {
  const s = starterScene('room'),
    id = s.rooms[0].id
  const kept = arrange(s, id, [{ kind: 'armchair', count: 1 }])
  expect(kept.scene.objects.slice(0, s.objects.length)).toEqual(s.objects)
  const full = arrange(s, id, [{ kind: 'channelbed', count: 6 }], { clear: true })
  expect(full.left.length + full.scene.objects.length).toBe(6)
  expect(full.left.length).toBeGreaterThan(0)
  sound(full.scene)
})

test('a reading with wrong names or values is cleaned or refused', () => {
  const r = readReading({
    ...reading,
    floor: { text: 'Lava', sample: 'Lava', color: null, sure: 'sure' },
    palette: ['red', '#b99772'],
    furniture: [{ text: 'A thing', kind: 'constructor', count: 1, sure: 'sure' }],
  })
  expect(r.floor).toBeNull()
  expect(r.palette).toEqual(['#b99772'])
  expect(r.furniture.every((f) => f.kind === null)).toBe(true)
  expect(() => readReading(null)).toThrow()
})

test('without AI only colours are read, and all of it is called a guess', () => {
  const w = 40,
    h = 30,
    px: number[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px.push(...(y < 6 ? [250, 250, 248] : y < 20 ? [44, 58, 85] : [190, 150, 105]), 255)
  const r = readColours(px, w, h)
  expect([r.floor!.sure, r.walls!.sure, r.ceiling!.sure]).toEqual(['guess', 'guess', 'guess'])
  expect(r.furniture).toEqual([])
  expect(r.unclear.length).toBeGreaterThan(0)
  expect(r.palette.length).toBeGreaterThanOrEqual(3)
  sound(applyReading(starterScene('room'), starterScene('room').rooms[0].id, r, { ...all, parts: [] }).scene)
})

test('the cafe from the brief: size, finishes, counter, tables and large windows', () => {
  const plan = readBrief(
    'Design a modern 40 × 30 ft café with white marble flooring, beige walls, wooden tables, warm lighting, a reception counter and large glass windows.',
  )
  expect([plan.category, plan.units]).toEqual(['cafe', 'ft'])
  const { scene, error } = buildPlan(plan)
  expect(error).toBeFalsy()
  const s = scene!
  expect(area(s.rooms[0].points)).toBeCloseTo(40 * 30 * 0.3048 ** 2, 1)
  expect(s.rooms[0].floor.material).toBe('marble')
  expect(s.openings.some((o) => o.style === 'full')).toBe(true)
  expect(s.objects.some((o) => /counter/i.test(KINDS[o.kind].name))).toBe(true)
  const tables = s.objects.filter((o) => /table/.test(o.kind)).length
  expect(tables).toBeGreaterThan(5)
  sound(s)
})

test.each([
  ['A cosy bedroom of 5 × 4 m with an oak herringbone floor and navy walls', 'm'],
  ['A Scandinavian living room, 6 by 5 metres', 'm'],
  ['a restaurant 12 x 9 m with 8 tables', 'm'],
  ['small office', 'm'],
] as const)('every layout of "%s" can be used', (words, units) => {
  const plan = readBrief(words, units)
  expect(() => readPlan(JSON.parse(JSON.stringify(plan)))).not.toThrow()
  for (const v of [0, 1, 2]) sound(buildPlan(plan, v).scene!)
})

test('a plan with wrong values is refused', () => {
  const plan = readBrief('a cafe 10 x 8 m')
  for (const wrong of [
    { length: 900 },
    { category: 'castle' },
    { light: 'constructor' },
    { rooms: [] },
    { rooms: [{ ...plan.rooms[0], furniture: [{ kind: 'dragon', count: 1 }] }] },
    { rooms: [{ ...plan.rooms[0], floor: { sample: 'Lava' } }] },
  ])
    expect(() => readPlan({ ...plan, ...wrong }), JSON.stringify(wrong)).toThrow('not valid')
})
