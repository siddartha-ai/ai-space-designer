import { expect, test } from 'vitest'
import {
  area,
  boundsOf,
  dist,
  elevation,
  holesIn,
  overlap,
  panelsOf,
  problems,
  rect,
  rectSize,
  sharedWith,
  validShape,
  WALL,
  worldPoints,
} from './geometry'
import * as plan from './plan'
import { CATEGORY_KEYS, formatLength, parseLength, type Scene } from './scene'
import { buildScene, FLOOR_SIZE, starterScene, STARTERS } from './starters'

const empty = (): Scene => ({ ...starterScene('building'), objects: [], openings: [], rooms: [] })
/** Two 4 x 3 rooms standing back to back, the first on the left. */
function pair() {
  const [s, a] = plan.addRoom(empty(), { x0: 0, x1: 4, z0: 0, z1: 3 }, 0)
  const [t, b] = plan.addRoom(s, { x0: 4 + WALL, x1: 8 + WALL, z0: 0, z1: 3 }, 0)
  return { s: t, a, b }
}
const room = (s: Scene, id: string) => s.rooms.find((r) => r.id === id)!
const size = (s: Scene, id: string) => rectSize(room(s, id).points)
const at = (s: Scene, host: string, wall: number, offset: number) => ({
  host,
  wall,
  offset,
  length: dist(room(s, host).points[wall], room(s, host).points[(wall + 1) % 4]),
  height: 2.8,
})

test('lengths can be typed the way people write them', () => {
  expect(parseLength('4.2', 'm')).toBeCloseTo(4.2)
  expect(parseLength('4,2 m', 'ft')).toBeCloseTo(4.2)
  expect(parseLength('420cm', 'm')).toBeCloseTo(4.2)
  expect(parseLength('10', 'ft')).toBeCloseTo(3.048)
  expect(parseLength('12\' 6"', 'm')).toBeCloseTo(3.81)
  expect(parseLength('12 ft 6 in', 'm')).toBeCloseTo(3.81)
  expect(parseLength('120', 'in')).toBeCloseTo(3.048)
  for (const bad of ['', 'abc', '-3', '3 bananas']) expect(parseLength(bad, 'm')).toBeNull()
  expect([formatLength(3.048, 'm'), formatLength(3.048, 'ft'), formatLength(3.048, 'in')]).toEqual([
    '3.05 m',
    '10 ft',
    '120 in',
  ])
})

test('room outlines are checked', () => {
  expect(area(rect(4, 3))).toBe(12)
  expect(validShape(rect(4, 3))).toBe(true)
  expect(validShape([...rect(4, 3)].reverse())).toBe(false)
  expect(
    validShape([
      [0, 0],
      [4, 0],
      [4, 4],
      [1, -1],
      [-3, 4],
    ]),
  ).toBe(false)
  expect(
    overlap(
      rect(4, 3),
      rect(4, 3).map(([x, z]) => [x + 4, z]),
    ),
  ).toBe(false)
  expect(
    overlap(
      rect(4, 3),
      rect(4, 3).map(([x, z]) => [x + 3.9, z]),
    ),
  ).toBe(true)
  expect(overlap(rect(4, 4), rect(1, 1))).toBe(true)
})

test('a wall with holes is cut into the pieces around them', () => {
  const { s, a } = pair()
  const t = plan.addOpening(s, 'window', at(s, a, 0, 2), { width: 1, height: 1, sill: 1 })[0]
  const pieces = panelsOf(4, 2.8, holesIn(t, room(t, a), 0))
  expect(pieces).toEqual([
    { from: 0, to: 1.5, bottom: 0, top: 2.8 },
    { from: 1.5, to: 2.5, bottom: 0, top: 1 },
    { from: 1.5, to: 2.5, bottom: 2, top: 2.8 },
    { from: 2.5, to: 4, bottom: 0, top: 2.8 },
  ])
  expect(pieces.reduce((n, p) => n + (p.to - p.from) * (p.top - p.bottom), 0)).toBeCloseTo(4 * 2.8 - 1)
})

test('a door between two rooms is a hole on both sides', () => {
  const { s, a, b } = pair()
  expect(sharedWith(s.rooms, room(s, a), 1).map((x) => [x.room.id, x.wall])).toEqual([[b, 3]])
  const [t] = plan.addOpening(s, 'door', at(s, a, 1, 1))
  const [mine] = holesIn(t, room(t, a), 1),
    [theirs] = holesIn(t, room(t, b), 3)
  expect([mine.from, mine.to]).toEqual([0.55, 1.45])
  expect(theirs.from).toBeCloseTo(3 - 1.45)
  expect(theirs.own).toBe(false)
  // another door put in from the other side is kept clear of it
  const [u, id] = plan.addOpening(t, 'door', at(t, b, 3, 2))
  const o = u.openings.find((x) => x.id === id)!
  expect(o.offset + 0.45).toBeLessThanOrEqual(1.551)
})

test('moving a shared wall changes both rooms and keeps them together', () => {
  const { s, a, b } = pair(),
    t = plan.moveWall(s, a, 1, 0.5)
  expect([size(t, a)?.length, size(t, b)?.length]).toEqual([4.5, 3.5])
  expect(sharedWith(t.rooms, room(t, a), 1)).toHaveLength(1)
  expect(plan.moveWall(s, a, 1, 3.9)).toBe(s) // would squash the second room
})

test('typed sizes and wall lengths are exact', () => {
  const { s, a } = pair()
  expect(size(plan.setRoomSize(s, a, { length: 5.25, width: 3.4 }), a)).toEqual({ length: 5.25, width: 3.4 })
  expect(size(plan.setWallLength(s, a, 3, 2.2), a)?.width).toBeCloseTo(2.2)
})

test('doors and windows stay on their wall, and in place, when a side wall moves', () => {
  const { s, a } = pair(),
    [t, id] = plan.addOpening(s, 'window', at(s, a, 0, 3))
  const x = (q: Scene) => {
    const o = q.openings.find((w) => w.id === id)!,
      h = plan.hostOf(q, o)
    return h.a[0] + o.offset
  }
  expect(x(t)).toBeCloseTo(3)
  expect(x(plan.moveWall(t, a, 3, 1))).toBeCloseTo(3) // left wall out: the window does not slide
  const small = plan.moveWall(t, a, 1, -1.5).openings[0]
  expect(small.offset + small.width / 2).toBeLessThanOrEqual(2.501)
})

test('furniture is moved back inside when a room shrinks', () => {
  const s = starterScene('home'),
    id = s.rooms[0].id,
    t = plan.setRoomSize(s, id, { length: 4.2, width: 3.8 })
  expect(size(t, id)).toEqual({ length: 4.2, width: 3.8 })
  for (const o of t.objects) if (o.kind !== 'art') expect(plan.fitsIn(room(t, id).points, o), o.kind).toBe(true)
})

test('a step makes an L shape and keeps the doors', () => {
  const { s, a } = pair(),
    t = plan.addOpening(s, 'window', at(s, a, 0, 3), { width: 0.8, height: 1, sill: 1 })[0],
    u = plan.stepWall(t, a, 0)
  expect(room(u, a).points).toHaveLength(6)
  expect(area(room(u, a).points)).toBeCloseTo(12 + 2)
  expect(u.openings[0]).toMatchObject({ wall: 2, offset: 1 })
  expect(plan.linkedWalls(u, a, 3)[0]).toEqual([a, 3])
})

test('rooms snap back to back', () => {
  const { s, b } = pair(),
    far = plan.editRoom(s, b, { x: 12, z: 5 })
  const t = plan.moveRoom(far, b, 6.28, 1.6, 0.1, 0.25)
  expect(boundsOf(worldPoints(room(t, b))).x0).toBeCloseTo(4 + WALL)
  expect(boundsOf(worldPoints(room(t, b))).z0).toBeCloseTo(0)
  expect(problems(t)).toEqual([])
})

test('four quarter turns bring a room back', () => {
  let s = starterScene('hotel')
  const first = s,
    id = s.rooms[0].id
  for (let i = 0; i < 4; i++) s = plan.turnRoom(s, id)
  expect(s.rooms[0].points.map((p) => p.map((v) => v + 0))).toEqual(first.rooms[0].points)
  expect(s.objects.map((o) => [o.x + 0, o.z + 0, (o.rotation + 360) % 360])).toEqual(
    first.objects.map((o) => [o.x, o.z, (o.rotation + 360) % 360]),
  )
})

test('partitions stay inside a room and can hold a door', () => {
  const { s, a } = pair()
  expect(plan.addPartition(s, 0, [2, 0], [9, 0.5])[1]).toBeNull()
  const [t, id] = plan.addPartition(s, 0, [2, 0], [2, 2])
  expect(t.partitions[0].room_id).toBe(a)
  const spot = plan.nearestWall(t, 0, [2.05, 1], 0.4)!
  expect([spot.host, spot.length]).toEqual([id, 2])
  const [u] = plan.addOpening(t, 'door', spot)
  expect(plan.removeItem(u, id!).openings).toEqual([])
})

test('floors can be copied and removed', () => {
  const { s } = pair(),
    t = plan.copyLevel(plan.addOpening(s, 'door', at(s, s.rooms[0].id, 1, 1))[0], 0)
  expect([t.levels.length, t.rooms.length, t.openings.length]).toEqual([2, 4, 2])
  expect(new Set(t.rooms.map((r) => r.id)).size).toBe(4)
  expect(elevation(t, 1)).toBeCloseTo(3.05)
  const u = plan.removeLevel(t, 0)
  expect([u.levels.length, u.rooms.map((r) => r.level)]).toEqual([1, [0, 0]])
  expect(plan.removeLevel(u, 0)).toBe(u)
})

const flat = ['rug', 'pendant', 'art']
function check(s: Scene) {
  expect(problems(s)).toEqual([])
  const ids = [...s.rooms, ...s.openings, ...s.stairs, ...s.objects].map((x) => x.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const r of s.rooms) {
    expect(
      r.points.some((_, i) => holesIn(s, r, i).some((h) => h.opening.kind === 'door')),
      `${r.name} has a door`,
    ).toBe(true)
    const items = s.objects.filter((o) => o.room_id === r.id && !flat.includes(o.kind) && o.rotation % 90 === 0)
    for (const o of items) expect(plan.fitsIn(r.points, o), `${o.kind} in ${r.name}`).toBe(true)
    items.forEach((a, i) =>
      items.slice(i + 1).forEach((b) => {
        const p = boundsOf(plan.footprint(a)),
          q = boundsOf(plan.footprint(b))
        expect(
          p.x0 < q.x1 - 0.03 && q.x0 < p.x1 - 0.03 && p.z0 < q.z1 - 0.03 && q.z0 < p.z1 - 0.03,
          `${a.kind} on ${b.kind} in ${r.name}`,
        ).toBe(false)
      }),
    )
  }
}
test.each(CATEGORY_KEYS)('the %s starter is a sound design', (c) => {
  const s = starterScene(c)
  check(s)
  expect(s.openings.some((o) => o.kind === 'window')).toBe(true)
  if (STARTERS[c].layout !== 'empty') expect(s.objects.length).toBeGreaterThan(5)
})
test.each(CATEGORY_KEYS)('%s buildings of many sizes are sound', (category) => {
  const [length, width, height] = FLOOR_SIZE[category] ?? [14, 9, 3]
  let built = 0
  for (const rooms of [1, 2, 3, 5, 8])
    for (const floors of [1, 3])
      for (const k of [0.7, 1, 1.6]) {
        const { scene } = buildScene({
          category,
          units: 'm',
          length: length * k,
          width: width * k,
          height,
          rooms,
          floors,
        })
        if (!scene) continue
        built++
        check(scene)
        expect(scene.levels).toHaveLength(floors)
        expect(scene.stairs).toHaveLength(floors - 1)
      }
  expect(built).toBeGreaterThan(15)
})
test('a brief that cannot work says why', () => {
  expect(
    buildScene({ category: 'home', units: 'm', length: 4, width: 4, height: 2.7, rooms: 9, floors: 1 }).error,
  ).toMatch(/do not fit/)
  expect(
    buildScene({ category: 'home', units: 'm', length: 9, width: 3, height: 2.7, rooms: 1, floors: 2 }).error,
  ).toMatch(/Stairs need/)
})
