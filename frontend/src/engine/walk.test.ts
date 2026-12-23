import { expect, test } from 'vitest'
import { edges, elevation, holesIn, inside, rect, sharedWith, stairOutline, worldPoints } from './geometry'
import * as plan from './plan'
import { buildScene, starterScene } from './starters'
import type { Point, Scene } from './scene'
import { BODY, clear, groundAt, placeIn, walkable, walkBy, type Place } from './walk'

const bare = (s: Scene): Scene => ({ ...s, objects: [] })
/** Walks straight towards a point, as far as that goes */
const to = (w: ReturnType<typeof walkable>, p: Place, [x, z]: Point) => walkBy(w, p, x - p.x, z - p.z)

test('walls and furniture stop a person, who slides along them', () => {
  const s = bare(starterScene('room')),
    r = s.rooms[0],
    [lx, lz] = [4.5, 4],
    w = walkable(s),
    mid = placeIn(w, s, r.id)!
  const right = to(w, mid, [mid.x + 20, mid.z])
  expect(right.x - mid.x).toBeCloseTo(lx / 2 - BODY, 1)
  const along = to(w, mid, [mid.x + 20, mid.z + 20])
  expect([along.x - mid.x, along.z - mid.z].map((v) => +v.toFixed(1))).toEqual(
    [lx / 2 - BODY, lz / 2 - BODY].map((v) => +v.toFixed(1)),
  )

  // furniture: whichever way one walks, nobody ends up inside it
  const full = starterScene('cafe'),
    f = walkable(full)
  let at = placeIn(f, full, full.rooms[0].id)!
  for (let k = 0; k < 400; k++) {
    at = walkBy(f, at, Math.cos(k * 2.4) * 0.7, Math.sin(k * 2.4) * 0.7)
    expect(clear(f, [at.x, at.z], at.y)).toBe(true)
  }
})

test('open doors lead to the next room, other walls do not, and outside doors are shut', () => {
  const [two] = plan.addRoomBeside(bare(starterScene('room')), 0),
    [a, b] = two.rooms
  const i = a.points.findIndex((_, k) => sharedWith(two.rooms, a, k).length),
    e = edges(worldPoints(a))[i],
    n = sharedWith(two.rooms, a, i)[0]
  const across = (s: Scene, d: number) => {
    const p = (away: number): Point => [
        e.a[0] + e.dir[0] * d + e.out[0] * away,
        e.a[1] + e.dir[1] * d + e.out[1] * away,
      ],
      [x, z] = p(-1)
    return to(walkable(s), { x, y: 0, z, room: a.id }, p(1.2)).room
  }
  const none = { ...two, openings: [] },
    middle = (n.from + n.to) / 2
  expect(across(none, middle)).toBe(a.id)
  const door = {
    ...none,
    openings: [{ ...two.openings.find((o) => o.kind === 'door')!, host: a.id, wall: i, offset: middle }],
  }
  expect(across(door, middle)).toBe(b.id)

  const one = starterScene('room'),
    r = one.rooms[0],
    k = r.points.findIndex((_, q) => holesIn(one, r, q).some((h) => h.opening.kind === 'door')),
    out = edges(worldPoints(r))[k],
    h = holesIn(one, r, k).find((x) => x.opening.kind === 'door')!,
    m = (h.from + h.to) / 2,
    at = (away: number): Point => [
      out.a[0] + out.dir[0] * m + out.out[0] * away,
      out.a[1] + out.dir[1] * m + out.out[1] * away,
    ]
  const end = to(walkable(bare(one)), { x: at(-1)[0], y: 0, z: at(-1)[1], room: r.id }, at(3))
  expect(inside([end.x, end.z], worldPoints(r))).toBe(true)
})

test.each(['straight', 'u'] as const)('%s stairs lead up and down again', (shape) => {
  let s = bare(starterScene('room'))
  s = { ...s, rooms: [{ ...s.rooms[0], points: rect(8, 8) }], openings: [] }
  const r = s.rooms[0]
  s = { ...s, levels: [...s.levels, { name: 'First floor' }], rooms: [r, { ...r, id: 'above', level: 1 }] }
  for (const rotation of [0, 90, 180, 270] as const) {
    const t: Scene = { ...s, stairs: [{ id: 's', room_id: r.id, x: 0, z: 0, rotation, shape, width: 1 }] }
    const w = walkable(t),
      up = elevation(t, 1)
    // the way in the stairs' own directions, turned with them
    const a = (rotation * Math.PI) / 180,
      world = ([x, z]: Point): Point => [
        r.x + x * Math.cos(a) + z * Math.sin(a),
        r.z - x * Math.sin(a) + z * Math.cos(a),
      ],
      o = stairOutline(t, t.stairs[0]),
      half = Math.max(...o.map((p) => Math.abs(rotation % 180 ? p[0] - r.x : p[1] - r.z)))
    const way: Point[] =
      shape === 'straight'
        ? [[0, half + 0.6], [0, -half - 0.6]]
        : [[-0.55, half + 0.6], [-0.55, -half + 0.5], [0.55, -half + 0.5], [0.55, half + 0.6]] // prettier-ignore
    const [first, ...rest] = way.map(world)
    let p: Place = { x: first[0], y: 0, z: first[1], room: r.id }
    for (const q of rest) p = to(w, p, q)
    expect([p.room, p.y]).toEqual(['above', up])
    for (const q of [...rest.slice(0, -1).reverse(), first]) p = to(w, p, q)
    expect([p.room, p.y]).toEqual([r.id, 0])
    // nobody falls into the hole or climbs onto the stairs from the side
    const side = world([2.5, 0]),
      from = (y: number, room: string) => to(w, { x: side[0], y, z: side[1], room }, world([-2.5, 0]))
    expect(dry(from(up, 'above'), world([-2.5, 0]))).toBe(true)
    expect(from(up, 'above').y).toBe(up)
  }
})
const dry = (p: Place, q: Point) => Math.hypot(p.x - q[0], p.z - q[1]) > 1

test('a room without free space says so', () => {
  const s = starterScene('room'),
    r = s.rooms[0],
    o = s.objects.find((x) => x.kind === 'bed') ?? s.objects[0]
  const full = { ...s, objects: [{ ...o, x: 0, z: 0, y: 0, scale: [5, 1, 5] as [number, number, number] }] }
  expect(placeIn(walkable(full), full, r.id)).toBeNull()
  expect(placeIn(walkable(s), s, r.id)).not.toBeNull()
})

/** Every room that can be reached on foot, looked for in steps of 15 cm */
function reach(s: Scene): Set<string> {
  const w = walkable(s),
    start = placeIn(w, s, s.rooms[0].id)!,
    seen = new Set<string>(),
    rooms = new Set<string>(),
    todo = [{ i: 0, k: 0, y: start.y }]
  while (todo.length) {
    const { i, k, y } = todo.pop()!,
      p: Point = [start.x + i * 0.15, start.z + k * 0.15],
      g = groundAt(w, p, y)
    if (!g) continue
    const key = `${i} ${k} ${g.y.toFixed(1)}`
    if (seen.has(key) || !clear(w, p, g.y)) continue
    seen.add(key)
    rooms.add(g.room)
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) todo.push({ i: i + a, k: k + b, y: g.y }) // prettier-ignore
  }
  return rooms
}
test.each([
  ['home', 4, 2],
  ['hotel', 6, 3],
  ['office', 3, 1],
] as const)('every room of a furnished %s can be reached on foot', (category, rooms, floors) => {
  const s = buildScene({ category, units: 'm', length: 14, width: 10, height: 2.8, rooms, floors }).scene!
  const found = reach(s)
  expect(s.rooms.filter((r) => !found.has(r.id)).map((r) => `${r.name} ${r.level}`)).toEqual([])
})
