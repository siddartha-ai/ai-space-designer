// Changes to a design. Every function returns a new scene, or the same one when the change is not possible.
import {
  boundsOf,
  dist,
  edges,
  inside,
  levelHeight,
  offsetOutline,
  panelsOf,
  rect,
  rectSize,
  sharedWith,
  stairOutline,
  validShape,
  WALL,
  worldEdge,
  worldPoints,
  holesIn,
  partitionHoles,
  crosses,
  stairPlan,
  riseOf,
} from './geometry'
import {
  KINDS,
  newId,
  surface,
  type Opening,
  type OpeningKind,
  type Partition,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Stairs,
} from './scene'

const round = (v: number) => Math.round(v * 1000) / 1000
const roomOf = (s: Scene, id: string) => s.rooms.find((r) => r.id === id)
export const editRoom = (s: Scene, id: string, part: Partial<Room>): Scene => ({
  ...s,
  rooms: s.rooms.map((r) => (r.id === id ? { ...r, ...part } : r)),
})

/** Half extents of an object's footprint after rotation. */
export function halfExtents(o: Pick<SceneObject, 'kind' | 'rotation'>): [number, number] {
  const k = KINDS[o.kind],
    a = (o.rotation * Math.PI) / 180,
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a))
  return [(k.w * c + k.d * s) / 2, (k.w * s + k.d * c) / 2]
}
export function footprint(o: SceneObject): Point[] {
  const [a, b] = halfExtents(o)
  return rect(a * 2, b * 2).map(([x, z]) => [x + o.x, z + o.z])
}
export const fitsIn = (points: Point[], o: SceneObject) => {
  const slack = offsetOutline(points, 0.01),
    f = footprint(o)
  return (
    f.every((p) => inside(p, slack)) && !edges(f).some((e) => edges(slack).some((g) => crosses(e.a, e.b, g.a, g.b)))
  )
}

/** Moves furniture back inside its room, and doors and windows back onto their walls. */
function settle(s: Scene, roomIds: string[]): Scene {
  const ids = new Set(roomIds)
  const objects = s.objects.map((o) => {
    if (!ids.has(o.room_id) || o.kind === 'art') return o
    const room = roomOf(s, o.room_id)!
    if (fitsIn(room.points, o)) return o
    const b = boundsOf(room.points),
      cx = (b.x0 + b.x1) / 2,
      cz = (b.z0 + b.z1) / 2
    // slide in from each side first, then towards the middle
    const [hw, hd] = halfExtents(o),
      clamp = (v: number, a: number, c: number) => (a > c ? (a + c) / 2 : Math.min(c, Math.max(a, v)))
    const slid = { ...o, x: round(clamp(o.x, b.x0 + hw, b.x1 - hw)), z: round(clamp(o.z, b.z0 + hd, b.z1 - hd)) }
    for (let t = 0; t <= 1; t += 0.1) {
      const c = { ...slid, x: round(slid.x + (cx - slid.x) * t), z: round(slid.z + (cz - slid.z) * t) }
      if (fitsIn(room.points, c)) return c
    }
    return slid
  })
  const parts = new Map(s.partitions.map((p) => [p.id, p]))
  const openings = s.openings.flatMap((o) => {
    const room = roomOf(s, o.host),
      part = parts.get(o.host)
    if (room ? !ids.has(room.id) : !part || !ids.has(part.room_id)) return room || part ? [o] : []
    const length = room
      ? dist(room.points[o.wall], room.points[(o.wall + 1) % room.points.length])
      : dist(part!.a, part!.b)
    const tall = (room ?? roomOf(s, part!.room_id)!).height
    const width = Math.min(o.width, length),
      height = Math.min(o.height, tall)
    if (width < 0.3) return []
    return [
      {
        ...o,
        width: round(width),
        height: round(height),
        sill: round(Math.max(0, Math.min(o.sill, tall - height))),
        offset: round(Math.min(length - width / 2, Math.max(width / 2, o.offset))),
      },
    ]
  })
  return { ...s, objects, openings }
}

/* ---------- rooms ---------- */
export function addRoom(
  s: Scene,
  box: { x0: number; x1: number; z0: number; z1: number },
  level: number,
  use: Room['use'] = 'room',
): [Scene, string] {
  const like = [...s.rooms].reverse().find((r) => r.level === level) ?? s.rooms.at(-1),
    id = newId('r')
  const base = use === 'hallway' ? 'Hallway' : 'Room',
    names = new Set(s.rooms.map((r) => r.name))
  let n = use === 'hallway' ? 1 : s.rooms.length + 1
  const label = () => (use === 'hallway' && n === 1 ? base : `${base} ${n}`)
  while (names.has(label())) n++
  const room: Room = {
    id,
    name: label(),
    use,
    level,
    x: round((box.x0 + box.x1) / 2),
    z: round((box.z0 + box.z1) / 2),
    points: rect(round(box.x1 - box.x0), round(box.z1 - box.z0)),
    height: like?.height ?? 2.8,
    floor: like?.floor ?? surface('wood'),
    walls: like?.walls ?? surface('paint', '#efe3d8'),
    ceiling: like?.ceiling ?? surface('paint', '#faf5f1'),
  }
  return [{ ...s, rooms: [...s.rooms, room] }, id]
}
/** A new room to the right of everything on the floor, back to back with it. */
export function addRoomBeside(s: Scene, level: number): [Scene, string] {
  const own = s.rooms.filter((r) => r.level === level),
    all = own.length ? own : s.rooms
  if (!all.length) return addRoom(s, { x0: -2, x1: 2, z0: -1.75, z1: 1.75 }, level)
  const b = boundsOf(all.flatMap(worldPoints)),
    x0 = own.length ? b.x1 + WALL : b.x0
  return addRoom(s, { x0, x1: x0 + 4, z0: b.z0, z1: b.z0 + 3.5 }, level)
}
export function removeRooms(s: Scene, ids: string[]): Scene {
  if (s.rooms.every((r) => ids.includes(r.id))) return s // a design always has one room
  const gone = new Set(ids),
    partitions = s.partitions.filter((p) => !gone.has(p.room_id))
  const hosts = new Set([...s.rooms.filter((r) => !gone.has(r.id)).map((r) => r.id), ...partitions.map((p) => p.id)])
  return {
    ...s,
    partitions,
    rooms: s.rooms.filter((r) => !gone.has(r.id)),
    openings: s.openings.filter((o) => hosts.has(o.host)),
    stairs: s.stairs.filter((x) => !gone.has(x.room_id)),
    objects: s.objects.filter((o) => !gone.has(o.room_id)),
  }
}
function copyRooms(s: Scene, rooms: Room[], change: (r: Room) => Partial<Room>): [Scene, string[]] {
  const out = {
      ...s,
      rooms: [...s.rooms],
      partitions: [...s.partitions],
      openings: [...s.openings],
      objects: [...s.objects],
    },
    ids: string[] = []
  for (const r of rooms) {
    const id = newId('r'),
      hosts = new Map([[r.id, id]])
    ids.push(id)
    out.rooms.push({ ...r, ...change(r), id })
    for (const p of s.partitions)
      if (p.room_id === r.id) {
        const q = newId('p')
        hosts.set(p.id, q)
        out.partitions.push({ ...p, id: q, room_id: id })
      }
    for (const o of s.openings)
      if (hosts.has(o.host)) out.openings.push({ ...o, id: newId('w'), host: hosts.get(o.host)! })
    for (const o of s.objects) if (o.room_id === r.id) out.objects.push({ ...o, id: newId('o'), room_id: id })
  }
  return [out, ids]
}
export function duplicateRoom(s: Scene, id: string): [Scene, string] {
  const r = roomOf(s, id)!,
    b = boundsOf(s.rooms.filter((o) => o.level === r.level).flatMap(worldPoints)),
    own = boundsOf(worldPoints(r))
  const [out, [copy]] = copyRooms(s, [r], () => ({
    name: `${r.name} copy`.slice(0, 80),
    x: round(r.x + b.x1 - own.x0 + WALL),
  }))
  return [out, copy]
}
/** Turns a room and everything in it a quarter turn clockwise. */
export function turnRoom(s: Scene, id: string): Scene {
  const q = ([x, z]: Point): Point => [round(-z), round(x)],
    at = <T extends { x: number; z: number }>(o: T) => {
      const [x, z] = q([o.x, o.z])
      return { ...o, x, z }
    }
  const less = (r: number) => (((r - 90) % 360) + 360) % 360
  return {
    ...s,
    rooms: s.rooms.map((r) => (r.id === id ? { ...r, points: r.points.map(q) } : r)),
    partitions: s.partitions.map((p) => (p.room_id === id ? { ...p, a: q(p.a), b: q(p.b) } : p)),
    objects: s.objects.map((o) => (o.room_id === id ? { ...at(o), rotation: less(o.rotation) } : o)),
    stairs: s.stairs.map((x) =>
      x.room_id === id ? { ...at(x), rotation: less(x.rotation) as Stairs['rotation'] } : x,
    ),
  }
}

/* ---------- snapping ---------- */
export interface SnapLines {
  x: number[]
  z: number[]
}
/** Lines a wall can snap to: back to back with another room, or level with it. */
export function snapLines(s: Scene, level: number, skip: Set<string>): SnapLines {
  const out: SnapLines = { x: [], z: [] }
  for (const r of s.rooms)
    if (r.level === level && !skip.has(r.id))
      for (const e of edges(worldPoints(r))) {
        if (Math.abs(e.dir[0]) < 0.001) out.x.push(e.a[0], e.a[0] + e.out[0] * WALL)
        if (Math.abs(e.dir[1]) < 0.001) out.z.push(e.a[1], e.a[1] + e.out[1] * WALL)
      }
  return out
}
export function snapValue(v: number, lines: number[], grid: number, reach: number): number {
  let best = grid > 0 ? Math.round(v / grid) * grid : v,
    d = reach
  for (const l of lines)
    if (Math.abs(l - v) < d) {
      d = Math.abs(l - v)
      best = l
    }
  return round(best)
}
/** Moves a room to x, z, snapping its sides to its neighbours or its corner to the grid. */
export function moveRoom(s: Scene, id: string, x: number, z: number, grid: number, reach: number): Scene {
  const r = roomOf(s, id)!,
    b = boundsOf(r.points)
  // near sides line up with near sides or stand behind far sides, and the other way round
  const near: Point[] = [],
    far: Point[] = []
  for (const q of s.rooms)
    if (q.level === r.level && q.id !== id) {
      const o = boundsOf(worldPoints(q))
      near.push([o.x0, o.z0], [o.x1 + WALL, o.z1 + WALL])
      far.push([o.x1, o.z1], [o.x0 - WALL, o.z0 - WALL])
    }
  const axis = (v: number, lo: number, hi: number, i: 0 | 1) => {
    let best = grid > 0 ? Math.round((v + lo) / grid) * grid - lo : v,
      d = reach
    for (const [side, lines] of [
      [lo, near],
      [hi, far],
    ] as const)
      for (const l of lines)
        if (Math.abs(v + side - l[i]) < d) {
          d = Math.abs(v + side - l[i])
          best = l[i] - side
        }
    return round(best)
  }
  return editRoom(s, id, { x: axis(x, b.x0, b.x1, 0), z: axis(z, b.z0, b.z1, 1) })
}

/* ---------- walls ---------- */
/** All walls that must move together with this one, because they stand back to back. */
export function linkedWalls(s: Scene, id: string, wall: number): [string, number][] {
  const seen = new Map<string, [string, number]>(),
    todo: [string, number][] = [[id, wall]]
  while (todo.length) {
    const w = todo.pop()!,
      key = w.join('/')
    if (seen.has(key)) continue
    seen.set(key, w)
    for (const o of sharedWith(s.rooms, roomOf(s, w[0])!, w[1])) todo.push([o.room.id, o.wall])
  }
  return [...seen.values()]
}
/** Moves a wall by `by` metres outwards (inwards when negative), with the walls behind it. */
export function moveWall(s: Scene, id: string, wall: number, by: number): Scene {
  if (Math.abs(by) < 1e-6) return s
  const out = worldEdge(roomOf(s, id)!, wall).out,
    v: Point = [out[0] * by, out[1] * by],
    links = linkedWalls(s, id, wall)
  const shapes = new Map<string, Point[]>()
  for (const [r, i] of links) {
    const p = shapes.get(r) ?? roomOf(s, r)!.points.map((q): Point => [...q]),
      n = p.length
    for (const k of [i, (i + 1) % n]) p[k] = [round(p[k][0] + v[0]), round(p[k][1] + v[1])]
    shapes.set(r, p)
  }
  if (![...shapes.values()].every((p) => validShape(p))) return s
  // pictures hang on the wall, so they go with it
  const objects = s.objects.map((o) => {
    if (o.kind !== 'art') return o
    const on = links.some(([r, i]) => r === o.room_id && onEdge(roomOf(s, r)!, i, [o.x, o.z]))
    return on ? { ...o, x: round(o.x + v[0]), z: round(o.z + v[1]) } : o
  })
  // keep doors and windows of the side walls where they were, by moving their offsets with the corner
  const openings = s.openings.map((o) => {
    const p = shapes.get(o.host),
      room = p && roomOf(s, o.host)!
    if (!p || !room) return o
    const [a, b] = [room.points[o.wall], p[o.wall]]
    if (links.some(([r, i]) => r === o.host && i === o.wall)) return o
    const e = edges(room.points)[o.wall]
    return { ...o, offset: Math.max(0, round(o.offset - ((b[0] - a[0]) * e.dir[0] + (b[1] - a[1]) * e.dir[1]))) }
  })
  return settle(
    {
      ...s,
      objects,
      openings,
      rooms: s.rooms.map((r) => (shapes.has(r.id) ? { ...r, points: shapes.get(r.id)! } : r)),
    },
    [...shapes.keys()],
  )
}
function onEdge(r: Room, i: number, p: Point) {
  const e = edges(r.points)[i],
    v: Point = [p[0] - e.a[0], p[1] - e.a[1]],
    along = v[0] * e.dir[0] + v[1] * e.dir[1]
  return Math.abs(v[0] * e.out[0] + v[1] * e.out[1]) < 0.06 && along > -0.01 && along < e.length + 0.01
}
/** Changes a wall's length by moving the wall at its far end. */
export function setWallLength(s: Scene, id: string, wall: number, length: number): Scene {
  const r = roomOf(s, id)!,
    e = edges(r.points),
    next = (wall + 1) % r.points.length,
    k = e[wall].dir[0] * e[next].out[0] + e[wall].dir[1] * e[next].out[1]
  return Math.abs(k) < 0.05 ? s : moveWall(s, id, next, (length - e[wall].length) * k)
}
export function setRoomSize(s: Scene, id: string, size: { length?: number; width?: number }): Scene {
  const now = rectSize(roomOf(s, id)!.points)
  if (!now) return s
  if (size.length) s = moveWall(s, id, wallFacing(s, id, [1, 0]), size.length - now.length)
  if (size.width) s = moveWall(s, id, wallFacing(s, id, [0, 1]), size.width - now.width)
  return s
}
const wallFacing = (s: Scene, id: string, d: Point) =>
  edges(roomOf(s, id)!.points).findIndex((e) => e.out[0] * d[0] + e.out[1] * d[1] > 0.99)
export const setRoomHeight = (s: Scene, id: string, height: number) =>
  settle(editRoom(s, id, { height: round(Math.min(20, Math.max(2, height))) }), [id])
export function moveCorner(s: Scene, id: string, corner: number, to: Point): Scene {
  const r = roomOf(s, id)!,
    points = r.points.map((p, i): Point => (i === corner ? [round(to[0] - r.x), round(to[1] - r.z)] : p))
  return validShape(points) ? settle(editRoom(s, id, { points }), [id]) : s
}
/** Pushes half of a wall out, which turns a rectangle into an L. */
export function stepWall(s: Scene, id: string, wall: number, by = 1): Scene {
  const r = roomOf(s, id)!,
    e = edges(r.points)[wall],
    n = r.points.length
  if (e.length < 1) return s
  const push = (p: Point): Point => [round(p[0] + e.out[0] * by), round(p[1] + e.out[1] * by)]
  const mid: Point = [round((e.a[0] + e.b[0]) / 2), round((e.a[1] + e.b[1]) / 2)]
  const points = r.points.map((p, i): Point => (i === (wall + 1) % n ? push(p) : p))
  points.splice(wall + 1, 0, mid, push(mid))
  if (!validShape(points)) return s
  const half = e.length / 2
  const openings = s.openings.map((o) => {
    if (o.host !== id || o.wall < wall) return o
    if (o.wall > wall) return { ...o, wall: o.wall + 2 }
    return o.offset <= half ? o : { ...o, wall: wall + 2, offset: round(o.offset - half) }
  })
  return settle({ ...editRoom(s, id, { points }), openings }, [id])
}

/* ---------- doors, windows, walls inside rooms, stairs ---------- */
export const DEFAULT_OPENING = {
  door: { width: 0.9, height: 2.1, sill: 0 },
  window: { width: 1.4, height: 1.3, sill: 0.9 },
  opening: { width: 1.4, height: 2.2, sill: 0 },
} as const
export interface WallSpot {
  host: string
  wall: number
  length: number
  height: number
  offset: number
  distance: number
}
/** The wall closest to a point on the plan. */
export function nearestWall(s: Scene, level: number, p: Point, reach: number): WallSpot | null {
  let best: WallSpot | null = null
  const test = (host: string, wall: number, height: number, a: Point, b: Point, shift: number) => {
    const [e] = edges([a, b]),
      v: Point = [p[0] - a[0], p[1] - a[1]],
      offset = v[0] * e.dir[0] + v[1] * e.dir[1]
    const distance = Math.hypot(
      Math.abs(v[0] * e.out[0] + v[1] * e.out[1] - shift),
      Math.max(0, -offset, offset - e.length),
    )
    if (distance < reach && (!best || distance < best.distance - 1e-6))
      best = { host, wall, height, length: e.length, offset, distance }
  }
  for (const r of s.rooms)
    if (r.level === level) {
      worldPoints(r).forEach((a, i, all) => test(r.id, i, r.height, a, all[(i + 1) % all.length], WALL / 2))
      for (const q of s.partitions)
        if (q.room_id === r.id) test(q.id, 0, r.height, [q.a[0] + r.x, q.a[1] + r.z], [q.b[0] + r.x, q.b[1] + r.z], 0)
    }
  return best
}
/** The free stretches of a wall, leaving out one opening. */
function freeRuns(s: Scene, host: string, wall: number, length: number, skip?: string): [number, number][] {
  const room = roomOf(s, host),
    rest = { ...s, openings: s.openings.filter((o) => o.id !== skip) }
  const holes = room
    ? holesIn(rest, room, wall)
    : partitionHoles(
        rest,
        s.partitions.find((p) => p.id === host)!,
        20,
      )
  return panelsOf(
    length,
    1,
    holes.map((h) => ({ ...h, bottom: 0, top: 1 })),
  ).map((p) => [p.from, p.to])
}
/** Places an opening as close as it can be to `offset` without touching another one. */
export function placeOpening(
  s: Scene,
  spot: Omit<WallSpot, 'distance'>,
  o: Pick<Opening, 'width' | 'height' | 'sill'>,
  id?: string,
): Pick<Opening, 'host' | 'wall' | 'offset' | 'width' | 'height' | 'sill'> | null {
  const runs = freeRuns(s, spot.host, spot.wall, spot.length, id),
    height = Math.min(o.height, spot.height),
    sill = Math.min(o.sill, spot.height - height)
  for (const width of [o.width, Math.min(o.width, Math.max(0.6, ...runs.map(([a, b]) => b - a)))]) {
    const at = runs
      .filter(([a, b]) => b - a >= width - 0.001)
      .map(([a, b]) => Math.min(b - width / 2, Math.max(a + width / 2, spot.offset)))
      .sort((a, b) => Math.abs(a - spot.offset) - Math.abs(b - spot.offset))[0]
    if (at !== undefined)
      return {
        host: spot.host,
        wall: spot.wall,
        offset: round(at),
        width: round(width),
        height: round(height),
        sill: round(sill),
      }
  }
  return null
}
export function addOpening(
  s: Scene,
  kind: OpeningKind,
  spot: Omit<WallSpot, 'distance'>,
  size: Pick<Opening, 'width' | 'height' | 'sill'> = DEFAULT_OPENING[kind],
): [Scene, string | null] {
  const at = placeOpening(s, spot, size)
  if (!at) return [s, null]
  const id = newId('w')
  return [{ ...s, openings: [...s.openings, { id, kind, ...at }] }, id]
}
export function hostOf(
  s: Scene,
  o: Pick<Opening, 'host' | 'wall'>,
): { room: Room; a: Point; b: Point; length: number; height: number; partition: Partition | null } {
  const partition = s.partitions.find((p) => p.id === o.host) ?? null,
    room = roomOf(s, partition?.room_id ?? o.host)!
  const [p, q] = partition
    ? [partition.a, partition.b]
    : [room.points[o.wall], room.points[(o.wall + 1) % room.points.length]]
  return {
    room,
    partition,
    height: room.height,
    length: dist(p, q),
    a: [p[0] + room.x, p[1] + room.z],
    b: [q[0] + room.x, q[1] + room.z],
  }
}
export function editOpening(s: Scene, id: string, part: Partial<Opening>): Scene {
  const o = s.openings.find((x) => x.id === id)!,
    next = { ...o, ...part },
    h = hostOf(s, next)
  next.width = Math.min(Math.max(0.3, next.width), h.length)
  next.height = Math.min(Math.max(0.3, next.height), h.height)
  next.sill = Math.max(0, Math.min(next.sill, h.height - next.height))
  const at = placeOpening(
    s,
    { host: next.host, wall: next.wall, offset: next.offset, length: h.length, height: h.height },
    next,
    id,
  )
  return at ? { ...s, openings: s.openings.map((x) => (x.id === id ? { ...next, ...at } : x)) } : s
}
export function addPartition(s: Scene, level: number, a: Point, b: Point): [Scene, string | null] {
  const room = s.rooms.find((r) => r.level === level && inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], worldPoints(r)))
  if (!room || dist(a, b) < 0.3) return [s, null]
  const poly = offsetOutline(worldPoints(room), 0.02)
  if (![a, b].every((p) => inside(p, poly)) || edges(poly).some((e) => crosses(a, b, e.a, e.b))) return [s, null]
  const id = newId('p'),
    local = (p: Point): Point => [round(p[0] - room.x), round(p[1] - room.z)]
  return [{ ...s, partitions: [...s.partitions, { id, room_id: room.id, a: local(a), b: local(b) }] }, id]
}
export const movePartition = (s: Scene, id: string, part: Partial<Partition>): Scene => {
  const p = { ...s.partitions.find((x) => x.id === id)!, ...part },
    room = roomOf(s, p.room_id)!,
    poly = offsetOutline(room.points, 0.02)
  if (
    dist(p.a, p.b) < 0.3 ||
    ![p.a, p.b].every((q) => inside(q, poly)) ||
    edges(poly).some((e) => crosses(p.a, p.b, e.a, e.b))
  )
    return s
  return settle({ ...s, partitions: s.partitions.map((x) => (x.id === id ? p : x)) }, [room.id])
}
export function addStairs(s: Scene, level: number, at: Point): [Scene, string | null] {
  const room = s.rooms.find((r) => r.level === level && inside(at, worldPoints(r)))
  if (!room) return [s, null]
  const id = newId('s')
  let best: Stairs | null = null
  for (const shape of ['u', 'straight'] as const)
    for (const rotation of [0, 90] as const) {
      const st = seatStairs(s, {
        id,
        room_id: room.id,
        shape,
        x: at[0] - room.x,
        z: at[1] - room.z,
        rotation,
        width: 0.95,
      })
      if (
        !best &&
        offsetOutline(worldPoints(room), 0.02) &&
        stairOutline(s, st).every((p) => inside(p, offsetOutline(worldPoints(room), 0.02)))
      )
        best = st
    }
  return best ? [{ ...s, stairs: [...s.stairs, best] }, id] : [s, null]
}
/** Keeps stairs inside the box around their room. */
function seatStairs(s: Scene, st: Stairs): Stairs {
  const room = roomOf(s, st.room_id)!,
    b = boundsOf(room.points),
    { w, d } = stairPlan(st, riseOf(s, room)),
    [hw, hd] = st.rotation % 180 ? [d / 2, w / 2] : [w / 2, d / 2]
  const clamp = (v: number, a: number, c: number) => round(a > c ? (a + c) / 2 : Math.min(c, Math.max(a, v)))
  return { ...st, x: clamp(st.x, b.x0 + hw, b.x1 - hw), z: clamp(st.z, b.z0 + hd, b.z1 - hd) }
}
export const editStairs = (s: Scene, id: string, part: Partial<Stairs>): Scene => ({
  ...s,
  stairs: s.stairs.map((x) => (x.id === id ? seatStairs(s, { ...x, ...part }) : x)),
})
export function removeItem(s: Scene, id: string): Scene {
  if (roomOf(s, id)) return removeRooms(s, [id])
  return {
    ...s,
    partitions: s.partitions.filter((p) => p.id !== id),
    openings: s.openings.filter((o) => o.id !== id && o.host !== id),
    stairs: s.stairs.filter((x) => x.id !== id),
    objects: s.objects.filter((o) => o.id !== id),
  }
}

/* ---------- floors ---------- */
const ORDINAL = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor']
export const levelName = (i: number) => ORDINAL[i] ?? `Floor ${i}`
export const addLevel = (s: Scene): Scene => ({ ...s, levels: [...s.levels, { name: levelName(s.levels.length) }] })
/** A new top floor with the same rooms, doors, windows and furniture as `level`. */
export function copyLevel(s: Scene, level: number): Scene {
  const top = s.levels.length
  return copyRooms(
    addLevel(s),
    s.rooms.filter((r) => r.level === level),
    () => ({ level: top }),
  )[0]
}
export function removeLevel(s: Scene, level: number): Scene {
  if (s.levels.length < 2 || s.rooms.every((r) => r.level === level)) return s
  const out = removeRooms(
    s,
    s.rooms.filter((r) => r.level === level).map((r) => r.id),
  )
  return {
    ...out,
    levels: s.levels.filter((_, i) => i !== level),
    rooms: out.rooms.map((r) => (r.level > level ? { ...r, level: r.level - 1 } : r)),
  }
}
export const renameLevel = (s: Scene, level: number, name: string): Scene => ({
  ...s,
  levels: s.levels.map((l, i) => (i === level ? { name } : l)),
})
export const topOf = (s: Scene, level: number) => levelHeight(s, level)
