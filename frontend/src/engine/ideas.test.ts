import { expect, test } from 'vitest'
import { advise, better, readTips, tried } from './advice'
import { checkBuilding, NOT_A_RULING, reach } from './building'
import { overlap, problems } from './geometry'
import * as plan from './plan'
import { propose } from './proposals'
import { readRequest } from './reader'
import { CATEGORY_KEYS, KINDS, type Category, type Kind, type Scene, type SceneObject } from './scene'
import { SHOWROOMS } from './showrooms'
import { buildScene, starterScene } from './starters'
import { ALL_PARTS, clashes, restyle, STYLE_KEYS, STYLES } from './styles'
import { stands, purposeOf } from './use'

const bare = (s: Scene): Scene => ({ ...s, objects: [] }),
  first = (s: Scene) => s.rooms[0].id,
  piece = (s: Scene, kind: Kind, x: number, z: number, rotation = 0, more: Partial<SceneObject> = {}): Scene => ({
    ...s,
    objects: [
      ...s.objects,
      { id: `${kind}${s.objects.length}`, kind, room_id: first(s), x, y: 0, z, rotation, color: null, ...more },
    ],
  }),
  titles = (s: Scene, c: Category = 'room') => advise(s, first(s), c).map((a) => a.title),
  found = (s: Scene, c: Category = 'room') => checkBuilding(s, c).map((f) => f.title)
/** Rooms, walls, doors, windows and stairs, which no idea may touch */
const shell = (s: Scene) => ({
  rooms: s.rooms.map(({ id, name, x, z, points, height, level }) => ({ id, name, x, z, points, height, level })),
  openings: s.openings,
  partitions: s.partitions,
  stairs: s.stairs,
})
const samples: [string, Scene, Category][] = [
  ...CATEGORY_KEYS.map((c): [string, Scene, Category] => [c, starterScene(c), c]),
  ['blue', SHOWROOMS.blue(), 'room'],
  ['oak', SHOWROOMS.oak(), 'room'],
]

test('ten styles keep the building, the pieces and what is locked', () => {
  expect(STYLE_KEYS).toHaveLength(10)
  for (const [name, s, c] of samples)
    for (const key of STYLE_KEYS) {
      const locked = s.objects[0] && { ...s.objects[0], locked: true },
        from = locked ? { ...s, objects: [locked, ...s.objects.slice(1)] } : s,
        { scene } = restyle(from, [first(s)], key, ALL_PARTS),
        room = scene.rooms[0]
      expect(shell(scene), `${name} ${key}`).toEqual(shell(from))
      expect(problems(scene)).toEqual([])
      expect(scene.objects.map((o) => o.id)).toEqual(from.objects.map((o) => o.id))
      if (locked) expect(scene.objects[0]).toBe(locked)
      expect(scene.lighting.preset).toBe(STYLES[key].light)
      for (const o of scene.objects.filter((x) => x.room_id === room.id)) {
        const was = from.objects.find((x) => x.id === o.id)!
        expect(clashes(scene, o), `${name} ${key} ${o.kind}`).toBeLessThanOrEqual(clashes(from, was))
        // it stays where it was: a bedside table may give way to a wider bed
        expect(Math.hypot(o.x - was.x, o.z - was.z)).toBeLessThan(0.8)
      }
      expect(purposeOf(scene, room, c)).toBe(purposeOf(from, from.rooms[0], c))
    }
  const s = starterScene('room'),
    only = restyle(s, [first(s)], 'japandi', { surfaces: true, colours: false, furniture: false, light: false }).scene
  expect(only.objects).toEqual(s.objects)
  expect(only.lighting).toEqual(s.lighting)
  expect(only.rooms[0].floor).not.toEqual(s.rooms[0].floor)
})

test('a style keeps wood out of a wet room, and the chat knows the new styles too', () => {
  const s = bare(starterScene('room'))
  s.rooms = [{ ...s.rooms[0], name: 'Bathroom' }]
  expect(restyle(s, [first(s)], 'rustic', ALL_PARTS).scene.rooms[0].floor.material).toBe('tile')
  for (const [words, key] of [
    ['make it japandi', 'japandi'],
    ['traditional Indian style', 'indian'],
    ['art deco please', 'artdeco'],
    ['a rustic look', 'rustic'],
    ['mediterranean style', 'mediterranean'],
  ] as const)
    // prettier-ignore
    expect(readRequest({ message: words, scene: s, room: first(s) }).commands[0]).toMatchObject({
      op: 'finish',
      sample: STYLES[key].floor,
    })
})

test('every tip has a reason and works by itself', () => {
  for (const [name, s, c] of samples) {
    const list = advise(s, first(s), c)
    expect(new Set(list.map((a) => a.id)).size).toBe(list.length)
    for (const a of list) {
      const after = tried(s, a.commands)
      expect(after, `${name}: ${a.title}`).not.toBeNull()
      expect(a.why.length).toBeGreaterThan(20)
      expect(shell(after!)).toEqual(shell(s))
      // it does not come back once it was accepted
      expect(
        advise(after!, first(s), c).map((x) => x.id),
        `${name}: ${a.title}`,
      ).not.toContain(a.id)
    }
  }
})

test('tips for furniture that is in the way', () => {
  const s = bare(starterScene('room')),
    room = s.rooms[0],
    [d] = plan.doorways(s, room),
    [x, z] = [(d[0][0] + d[2][0]) / 2, (d[0][1] + d[2][1]) / 2]
  const shut = piece(s, 'armchair', x, z),
    tip = advise(shut, room.id, 'room').find((a) => /away from the door/.test(a.title))!
  expect(tip.commands[0]).toMatchObject({ op: 'move', object: 'armchair0' })
  const after = tried(shut, tip.commands)!
  expect(plan.doorways(after, room).some((w) => overlap(w, plan.footprint(after.objects[0])))).toBe(false)
  expect(found(shut)).toContain(`Something stands in a doorway of ${room.name}`)
  expect(found(after)).not.toContain(`Something stands in a doorway of ${room.name}`)
  // locked pieces are left alone
  expect(titles(piece(s, 'armchair', x, z, 0, { locked: true })).join()).not.toMatch(/away from the door/)
  expect(better(piece(s, 'armchair', x, z, 0, { locked: true }), { ...shut.objects[0], locked: true })).toBeNull()

  const twice = piece(piece(s, 'bed', 0, -0.8), 'armchair', 0, 0)
  expect(titles(twice)).toContain('Give the armchair a place of its own')
})

test('tips about light, colour, floor and matching pieces', () => {
  const s = bare(starterScene('home')),
    id = first(s),
    lamp = { on: null, level: 1, kelvin: 6000 }
  s.rooms[0] = { ...s.rooms[0], floor: { material: 'marble', color: '#f1efec', tile_cm: 60 } }
  const living = piece(piece(s, 'sofa', 0, -1.7), 'lamp', 2, -1.5, 0, { lamp })
  expect(titles(living, 'home')).toEqual(
    expect.arrayContaining(['Make the lamps warmer', 'Lay a rug under the seats', 'Add small spots in the ceiling']),
  )
  const cafe = starterScene('cafe')
  cafe.rooms[0] = { ...cafe.rooms[0], floor: { material: 'marble', color: '#f1efec', tile_cm: 60, rough: 0.1, polish: 0.8 } } // prettier-ignore
  expect(titles(cafe, 'cafe')).toContain('Take a less shiny floor')
  let mixed = s
  for (const [i, k] of (['chair', 'chair', 'chair', 'woodchair'] as const).entries())
    mixed = piece(mixed, k, i - 1.5, 0)
  const same = advise(mixed, id, 'home').find((a) => a.subject === 'style')!
  expect(same.commands).toEqual([{ op: 'replace', objects: ['woodchair3'], kind: 'chair' }])
})

test('tips from an AI are only shown when they work here', () => {
  const s = starterScene('room'),
    ok = { subject: 'light', title: 'Spots', why: 'It is dark.', commands: [{ op: 'trim', rooms: [first(s)], downlights: true }] } // prettier-ignore
  const read = readTips(
    { tips: [ok, { ...ok, commands: [] }, { ...ok, subject: 'magic' }, { ...ok, commands: [{ op: 'remove', objects: ['none'] }] }] }, // prettier-ignore
    s,
  )
  expect(read).toHaveLength(1)
  expect(read[0]).toMatchObject(ok)
  expect(() => readTips({ reply: 'hello' }, s)).toThrow()
})

test('three designs differ from each other and from today, and leave the building alone', () => {
  for (const [name, s, c] of samples)
    for (const round of [0, 1, 2]) {
      const before = structuredClone(s),
        list = propose(s, first(s), c, round)
      expect(s).toEqual(before)
      expect(list).toHaveLength(3)
      expect(new Set(list.map((p) => p.style)).size).toBe(3)
      expect(new Set(list.map((p) => p.light.name)).size).toBe(3)
      const where = [s, ...list.map((p) => p.scene)].map((x) =>
        x.objects.filter((o) => o.room_id === first(s) && stands(o)).map((o) => [KINDS[o.kind].group, o.x, o.z]),
      )
      if (where[0].length > 1) expect(new Set(where.map((w) => JSON.stringify(w))).size, name).toBe(4)
      for (const p of list) {
        expect(shell(p.scene)).toEqual(shell(s))
        expect(p.scene.objects.filter((o) => o.room_id !== first(s))).toEqual(
          s.objects.filter((o) => o.room_id !== first(s)),
        )
        for (const o of p.scene.objects.filter((x) => x.room_id === first(s))) {
          expect(plan.fitsIn(p.scene.rooms[0].points, o), `${name} ${p.name} ${o.kind}`).toBe(true)
          if (!/chair|stool/.test(o.kind)) {
            const others = p.scene.objects.filter((q) => q.id !== o.id && q.room_id === o.room_id && stands(q) && !/chair|stool/.test(q.kind)) // prettier-ignore
            if (stands(o)) for (const q of others) expect(overlap(plan.footprint(o), plan.footprint(q)), `${name} ${p.name} ${o.kind} ${q.kind}`).toBe(false) // prettier-ignore
          }
        }
      }
    }
})

test('the building check: doors, ways through, stairs', () => {
  const s = starterScene('room')
  expect(found({ ...s, openings: s.openings.filter((o) => o.kind === 'window') })).toEqual([
    `${s.rooms[0].name} has no door`,
  ])
  const house = bare(buildScene({ category: 'home', units: 'm', length: 14, width: 10, height: 2.8, rooms: 4, floors: 2 }).scene!) // prettier-ignore
  const level = (x: Scene) => checkBuilding(x, 'home').filter((f) => f.level === 'problem')
  expect(level(house)).toEqual([])
  expect(level({ ...house, stairs: [] }).map((f) => f.id)).toEqual(['level|1'])
  // a room that lost its door gets a new one from the check
  const lost = house.rooms.find((r) => r.level === 1 && r.use !== 'hallway')!,
    ids = checkDoors(house, lost.id),
    shut = { ...house, openings: house.openings.filter((o) => !ids.includes(o.id)) },
    f = level(shut).find((x) => x.id === `door|${lost.id}`)!
  expect(level(f.fix!.make(shut)!)).toEqual([])
  expect(NOT_A_RULING).toMatch(/not an approval/)
})
const checkDoors = (s: Scene, id: string) => {
  // every opening that is not a window and touches this room, from whichever side it was placed
  return s.openings.filter((o) => o.kind !== 'window' && !doorless({ ...s, openings: [o] }, id)).map((o) => o.id)
}
/** Whether a room still has no door in this design */
const doorless = (s: Scene, id: string) => checkBuilding(s, 'home').some((f) => f.id === `door|${id}`)

test('the building check: a row of cabinets cuts the room in two', () => {
  const s = bare(starterScene('room')),
    room = s.rooms[0],
    xs = room.points.map((p) => p[0])
  expect(reach(s, room).parts).toHaveLength(1)
  let wall = s
  for (let x = Math.min(...xs) + 0.65; x < Math.max(...xs); x += 1.3) wall = piece(wall, 'wardrobe', x, 0)
  expect(reach(wall, room).parts.length).toBeGreaterThan(1)
  expect(found(wall)).toContain(`Part of ${room.name} is cut off`)
})

test('the building check: daylight, fresh air and space, with a window from the check', () => {
  const s = starterScene('home'),
    dark = { ...s, openings: s.openings.filter((o) => o.kind !== 'window') },
    f = checkBuilding(dark, 'home').find((x) => x.topic === 'light')!
  expect(f).toMatchObject({ level: 'problem', expert: true, title: 'Living room has no daylight' })
  const lit = f.fix!.make(dark)!
  expect(lit.openings).toHaveLength(dark.openings.length + 1)
  expect(checkBuilding(lit, 'home').some((x) => /no daylight/.test(x.title))).toBe(false)
  const low = bare(starterScene('room'))
  low.rooms[0] = { ...low.rooms[0], height: 2.1 }
  expect(found(low).join()).toMatch(/ceiling of .* is low/)
})
