import type { Opening, Partition, Point, Room, Scene, Stairs } from './scene'

export const WALL = 0.15 // thickness of a wall, and the gap between two rooms that share one
export const PARTITION = 0.1
export const SLAB = 0.25 // thickness of the structure between floors
export const EPS = 0.03

export const dist = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]

export interface Edge {
  a: Point
  b: Point
  length: number
  /** Unit vector from a to b */
  dir: Point
  /** Unit vector pointing out of the room */
  out: Point
}
export function edgeOf(a: Point, b: Point): Edge {
  const length = dist(a, b) || 1e-9
  const dir: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  return { a, b, length, dir, out: [dir[1], -dir[0]] }
}
export const worldPoints = (r: Room): Point[] => r.points.map((p) => add(p, [r.x, r.z]))
export const edges = (points: Point[]): Edge[] => points.map((p, i) => edgeOf(p, points[(i + 1) % points.length]))
export const worldEdge = (r: Room, i: number): Edge =>
  edgeOf(add(r.points[i], [r.x, r.z]), add(r.points[(i + 1) % r.points.length], [r.x, r.z]))

export function area(points: Point[]): number {
  return (
    points.reduce((s, p, i) => {
      const q = points[(i + 1) % points.length]
      return s + p[0] * q[1] - q[0] * p[1]
    }, 0) / 2
  )
}
export interface Box {
  x0: number
  x1: number
  z0: number
  z1: number
}
export function boundsOf(points: Point[]): Box {
  const xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1])
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
}
export const rect = (length: number, width: number): Point[] => [
  [-length / 2, -width / 2],
  [length / 2, -width / 2],
  [length / 2, width / 2],
  [-length / 2, width / 2],
]
/** The two sides when the room is a plain rectangle in line with the axes, otherwise null. */
export function rectSize(points: Point[]): { length: number; width: number } | null {
  const { x0, x1, z0, z1 } = boundsOf(points),
    near = (a: number, b: number) => Math.abs(a - b) < 0.001
  const ok =
    points.length === 4 && points.every(([x, z]) => (near(x, x0) || near(x, x1)) && (near(z, z0) || near(z, z1)))
  return ok ? { length: x1 - x0, width: z1 - z0 } : null
}

export function inside(p: Point, poly: Point[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j]
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c
  }
  return c
}
const side = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
export const crosses = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9

/** A usable room outline: clockwise, no crossing walls, no tiny walls. */
export function validShape(p: Point[], minWall = 0.3): boolean {
  const n = p.length
  if (n < 3 || area(p) < 0.5 || p.some((q, i) => dist(q, p[(i + 1) % n]) < minWall)) return false
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++)
      if (!(i === 0 && j === n - 1) && crosses(p[i], p[i + 1], p[j], p[(j + 1) % n])) return false
  return true
}
/** True when two outlines cover some of the same ground (touching does not count). */
export function overlap(a: Point[], b: Point[]): boolean {
  const A = boundsOf(a),
    B = boundsOf(b)
  if (A.x1 - B.x0 < 0.01 || B.x1 - A.x0 < 0.01 || A.z1 - B.z0 < 0.01 || B.z1 - A.z0 < 0.01) return false
  // shrink one slightly so that shared borders are not counted
  const s = offsetOutline(a, -0.01)
  if (edges(s).some((e) => edges(b).some((f) => crosses(e.a, e.b, f.a, f.b)))) return true
  return inside(s[0], b) || inside(b[0], s)
}
/** The outline moved outwards by t, with square corners. */
export function offsetOutline(p: Point[], t: number): Point[] {
  const e = edges(p)
  return p.map((q, i) => {
    const a = e[(i + p.length - 1) % p.length].out,
      b = e[i].out,
      k = t / Math.max(0.25, 1 + dot(a, b))
    return [q[0] + (a[0] + b[0]) * k, q[1] + (a[1] + b[1]) * k]
  })
}

/* ---------- walls shared by two rooms ---------- */
export interface Shared {
  room: Room
  wall: number
  from: number
  to: number
}
/** Walls of other rooms that stand back to back with wall i. from and to are distances along wall i. */
export function sharedWith(rooms: Room[], room: Room, i: number): Shared[] {
  const e = worldEdge(room, i),
    out: Shared[] = []
  for (const r of rooms) {
    if (r.id === room.id || r.level !== room.level) continue
    r.points.forEach((_, j) => {
      const f = worldEdge(r, j)
      if (dot(e.dir, f.dir) > -0.999) return
      const v: Point = [f.a[0] - e.a[0], f.a[1] - e.a[1]]
      if (Math.abs(dot(v, e.out) - WALL) > EPS) return
      const to = Math.min(e.length, dot(v, e.dir)),
        from = Math.max(0, dot([f.b[0] - e.a[0], f.b[1] - e.a[1]], e.dir))
      if (to - from > 0.05) out.push({ room: r, wall: j, from, to })
    })
  }
  return out
}

export interface Hole {
  id: string
  from: number
  to: number
  bottom: number
  top: number
  opening: Opening
  own: boolean
}
/** Every hole in wall i of a room, counting doors and windows placed from the room on the other side. */
export function holesIn(scene: Scene, room: Room, i: number): Hole[] {
  const e = worldEdge(room, i)
  const holes: Hole[] = scene.openings
    .filter((o) => o.host === room.id && o.wall === i)
    .map((o) => hole(o, o.offset, true))
  for (const s of sharedWith(scene.rooms, room, i)) {
    const f = worldEdge(s.room, s.wall)
    for (const o of scene.openings)
      if (o.host === s.room.id && o.wall === s.wall) {
        const at: Point = [f.a[0] + f.dir[0] * o.offset - e.a[0], f.a[1] + f.dir[1] * o.offset - e.a[1]]
        const h = hole(o, dot(at, e.dir), false)
        h.from = Math.max(0, h.from)
        h.to = Math.min(e.length, h.to)
        if (h.to - h.from > 0.02) holes.push(h)
      }
  }
  return tidy(holes, room.height)
}
const hole = (o: Opening, at: number, own: boolean): Hole => ({
  id: o.id,
  from: at - o.width / 2,
  to: at + o.width / 2,
  bottom: o.sill,
  top: o.sill + o.height,
  opening: o,
  own,
})
function tidy(holes: Hole[], height: number): Hole[] {
  let end = 0
  return holes
    .sort((a, b) => a.from - b.from)
    .filter((h) => {
      if (h.from < end - 0.001) return false
      h.top = Math.min(h.top, height)
      end = h.to
      return true
    })
}
export const partitionHoles = (scene: Scene, p: Partition, height: number) =>
  tidy(
    scene.openings.filter((o) => o.host === p.id).map((o) => hole(o, o.offset, true)),
    height,
  )

export interface Panel {
  from: number
  to: number
  bottom: number
  top: number
}
/** The solid pieces left of a wall once its holes are cut out. */
export function panelsOf(length: number, height: number, holes: Hole[]): Panel[] {
  const out: Panel[] = [],
    put = (from: number, to: number, bottom: number, top: number) => {
      if (to - from > 0.001 && top - bottom > 0.001) out.push({ from, to, bottom, top })
    }
  let at = 0
  for (const h of holes) {
    if (h.bottom >= height) continue
    put(at, h.from, 0, height)
    put(h.from, h.to, 0, h.bottom)
    put(h.from, h.to, h.top, height)
    at = h.to
  }
  put(at, length, 0, height)
  return out
}

/* ---------- floors and stairs ---------- */
export const levelHeight = (s: Scene, level: number) =>
  s.rooms.reduce((h, r) => (r.level === level ? Math.max(h, r.height) : h), 0) || 2.8
export function elevation(s: Scene, level: number): number {
  let y = 0
  for (let i = 0; i < level; i++) y += levelHeight(s, i) + SLAB
  return y
}
export const TREAD = 0.27
/** Steps and footprint of a staircase that climbs `rise` metres. w is across, d is along the flights. */
export function stairPlan(s: Pick<Stairs, 'shape' | 'width'>, rise: number) {
  const steps = Math.max(2, Math.ceil(rise / 0.18))
  if (s.shape === 'straight') return { steps, first: steps, w: s.width, d: steps * TREAD }
  const first = Math.ceil(steps / 2) // the last of these is the landing
  return { steps, first, w: s.width * 2 + 0.1, d: (first - 1) * TREAD + s.width }
}
export const riseOf = (scene: Scene, room: Room) => levelHeight(scene, room.level) + SLAB
/** The four corners of the stairs on the plan, in building coordinates. */
export function stairOutline(scene: Scene, s: Stairs): Point[] {
  const room = scene.rooms.find((r) => r.id === s.room_id)!
  const { w, d } = stairPlan(s, riseOf(scene, room)),
    turned = s.rotation % 180 !== 0
  return rect(turned ? d : w, turned ? w : d).map((p) => add(p, [room.x + s.x, room.z + s.z]))
}
export const contains = (outer: Point[], inner: Point[]) => {
  const slack = offsetOutline(outer, 0.005)
  return (
    inner.every((p) => inside(p, slack)) &&
    !edges(inner).some((e) => edges(slack).some((f) => crosses(e.a, e.b, f.a, f.b)))
  )
}
/** Stairs that come up through the floor of a room. */
export const holesInFloor = (scene: Scene, room: Room): Point[][] =>
  scene.stairs
    .filter((s) => scene.rooms.find((r) => r.id === s.room_id)?.level === room.level - 1)
    .map((s) => stairOutline(scene, s))
    .filter((o) => contains(worldPoints(room), o))

/** Things in the plan that need the person's attention. */
export function problems(scene: Scene): { room?: string; text: string }[] {
  const out: { room?: string; text: string }[] = []
  scene.rooms.forEach((a, i) =>
    scene.rooms.slice(i + 1).forEach((b) => {
      if (a.level === b.level && overlap(worldPoints(a), worldPoints(b)))
        out.push({ room: b.id, text: `${a.name} and ${b.name} overlap.` })
    }),
  )
  for (const s of scene.stairs) {
    const room = scene.rooms.find((r) => r.id === s.room_id)!,
      o = stairOutline(scene, s)
    if (!contains(worldPoints(room), o)) out.push({ room: room.id, text: `The stairs do not fit in ${room.name}.` })
    else if (room.level + 1 >= scene.levels.length)
      out.push({ room: room.id, text: `The stairs in ${room.name} lead to a floor that does not exist yet.` })
    else if (!scene.rooms.some((r) => r.level === room.level + 1 && contains(worldPoints(r), o)))
      out.push({ room: room.id, text: `The stairs in ${room.name} need one room above them to arrive in.` })
  }
  return out
}
