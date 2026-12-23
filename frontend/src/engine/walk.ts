// Where a person can go in a design. Walls, inside walls and furniture stop them; open doors between rooms and stairs
// let them through. Points are in metres in the building, and heights are those of the feet.
import {
  boundsOf,
  dist,
  edges,
  elevation,
  holesIn,
  holesInFloor,
  inside,
  offsetOutline,
  PARTITION,
  partitionHoles,
  riseOf,
  SLAB,
  sharedWith,
  stairPlan,
  TREAD,
  WALL,
  worldPoints,
  type Box,
  type Hole,
} from './geometry'
import { footprint } from './plan'
import { KINDS, offFloor, sizeOf, type Point, type Scene } from './scene'

export const EYE = 1.6
/** Half the width of a person */
export const BODY = 0.22
const HEAD = 1.75,
  STEP = 0.42 // the highest thing that is stepped onto, or down from

interface Solid {
  /** One line for a wall, a closed outline for furniture */
  lines: [Point, Point][]
  outline?: Point[]
  thick: number
  y0: number
  y1: number
  box: Box
}
interface Ground {
  room: string
  /** The height of the ground here, or null where this ground is not */
  at: (p: Point) => number | null
}
export interface Walkable {
  solids: Solid[]
  grounds: Ground[]
}
export interface Place {
  x: number
  y: number
  z: number
  room: string
}

export const passable = (h: Hole) => h.opening.kind !== 'window' && h.bottom < 0.3 && h.top > 1.7
/** What is left of a line of `length` once the doors are taken out */
function between(length: number, doors: Hole[]): [number, number][] {
  const out: [number, number][] = []
  let at = 0
  for (const d of doors) {
    if (d.from > at) out.push([at, d.from])
    at = Math.max(at, d.to)
  }
  if (at < length) out.push([at, length])
  return out
}

export function walkable(scene: Scene): Walkable {
  const solids: Solid[] = [],
    add = (s: Omit<Solid, 'box'>) => {
      if (s.lines.length) solids.push({ ...s, box: boundsOf(s.lines.flat()) })
    },
    grounds: Ground[] = []
  for (const room of scene.rooms) {
    const y0 = elevation(scene, room.level),
      y1 = y0 + room.height,
      outline = worldPoints(room)
    edges(outline).forEach((e, i) => {
      const next = sharedWith(scene.rooms, room, i),
        // a door to the outside stays shut
        doors = holesIn(scene, room, i).filter(
          (h) => passable(h) && next.some((n) => n.from <= (h.from + h.to) / 2 && n.to >= (h.from + h.to) / 2),
        ),
        at = (d: number): Point => [e.a[0] + e.dir[0] * d, e.a[1] + e.dir[1] * d]
      add({ lines: between(e.length, doors).map(([a, b]) => [at(a), at(b)]), thick: 0, y0, y1 })
    })
    for (const p of scene.partitions.filter((x) => x.room_id === room.id)) {
      const a: Point = [p.a[0] + room.x, p.a[1] + room.z],
        length = dist(p.a, p.b),
        dir: Point = [(p.b[0] - p.a[0]) / length, (p.b[1] - p.a[1]) / length],
        at = (d: number): Point => [a[0] + dir[0] * d, a[1] + dir[1] * d],
        doors = partitionHoles(scene, p, room.height).filter(passable)
      add({
        lines: between(length, doors).map(([f, t]) => [at(f), at(t)]),
        thick: PARTITION / 2,
        y0,
        y1,
      })
    }
    for (const o of scene.objects) {
      // curtains give way, and what lies flat or hangs is not in the way
      if (o.room_id !== room.id || offFloor(o.kind) || o.y > 0.1 || o.kind === 'curtain' || o.kind === 'sheer') continue
      const h = sizeOf(o).h
      if (h < 0.12 || KINDS[o.kind].place === 'flat') continue
      const f = footprint(o).map(([x, z]): Point => [x + room.x, z + room.z])
      add({ lines: edges(f).map((e) => [e.a, e.b]), outline: f, thick: 0, y0, y1: y0 + h })
    }
    // reaches to the middle of the wall, so that two rooms meet in the doorway
    const reach = offsetOutline(outline, WALL / 2 + 0.01),
      gaps = holesInFloor(scene, room)
    grounds.push({ room: room.id, at: (p) => (inside(p, reach) && !gaps.some((g) => inside(p, g)) ? y0 : null) })
  }
  for (const s of scene.stairs) {
    const room = scene.rooms.find((r) => r.id === s.room_id)
    if (!room) continue
    const rise = riseOf(scene, room),
      { steps, first, w, d } = stairPlan(s, rise),
      up = rise / steps,
      base = elevation(scene, room.level),
      a = (s.rotation * Math.PI) / 180,
      height = (k: number) => base + Math.min(rise, Math.max(0, k + 0.5) * up)
    grounds.push({
      room: room.id,
      at: ([wx, wz]) => {
        const dx = wx - room.x - s.x,
          dz = wz - room.z - s.z,
          x = dx * Math.cos(a) - dz * Math.sin(a),
          z = dx * Math.sin(a) + dz * Math.cos(a)
        if (Math.abs(x) > w / 2 || Math.abs(z) > d / 2) return null
        if (s.shape === 'straight') return height((d / 2 - z) / TREAD)
        const landing = -d / 2 + s.width
        if (z < landing) return base + first * up
        if (x < -w / 2 + s.width) return Math.min(base + first * up, height((d / 2 - z) / TREAD))
        return x > w / 2 - s.width ? height(first + (z - landing) / TREAD) : null
      },
    })
  }
  return { solids, grounds }
}

/** The ground under a point for somebody who stands at height y, or null when they cannot go there */
export function groundAt(w: Walkable, p: Point, y: number): { y: number; room: string } | null {
  let best: { y: number; room: string } | null = null
  for (const g of w.grounds) {
    const h = g.at(p)
    if (h === null) continue
    if (h > y + STEP) {
      // too high to step on, and in the way of the head
      if (h - SLAB < y + HEAD) return null
      continue
    }
    if (!best || h > best.y) best = { y: h, room: g.room }
  }
  return best && best.y >= y - STEP ? best : null
}
function nearest(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    l = dx * dx + dz * dz,
    t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)) : 0
  return [a[0] + dx * t, a[1] + dz * t]
}
/** Whether a solid is close enough to matter to somebody at p */
const inWay = (s: Solid, [x, z]: Point, y: number) =>
  s.y0 < y + HEAD &&
  s.y1 > y + 0.3 &&
  x > s.box.x0 - 0.5 &&
  x < s.box.x1 + 0.5 &&
  z > s.box.z0 - 0.5 &&
  z < s.box.z1 + 0.5

/** Whether somebody can stand here without touching anything */
export function clear(w: Walkable, p: Point, y: number, room = BODY): boolean {
  return (
    !!groundAt(w, p, y) &&
    !w.solids.some(
      (s) =>
        inWay(s, p, y) &&
        ((s.outline && inside(p, s.outline)) ||
          s.lines.some(([a, b]) => dist(p, nearest(p, a, b)) < room + s.thick - 0.004)),
    )
  )
}
/** Pushes a point out of what it touches, which makes people slide along walls. */
function pushed(w: Walkable, p: Point, y: number): Point {
  let [x, z] = p
  for (let k = 0; k < 6; k++) {
    let moved = false
    for (const s of w.solids) {
      if (!inWay(s, [x, z], y)) continue
      for (const [a, b] of s.lines) {
        const n = nearest([x, z], a, b),
          d = dist([x, z], n),
          r = BODY + s.thick
        if (d >= r || d < 1e-6) continue
        x += ((x - n[0]) / d) * (r - d)
        z += ((z - n[1]) / d) * (r - d)
        moved = true
      }
    }
    if (!moved) break
  }
  return [x, z]
}
/** Walks by (dx, dz) as far as possible. */
export function walkBy(w: Walkable, from: Place, dx: number, dz: number): Place {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.06))
  let at = from
  for (let i = 0; i < n; i++) {
    const go = [
      [dx / n, dz / n],
      [dx / n, 0],
      [0, dz / n],
    ]
    let next: Place | null = null
    for (const [mx, mz] of go) {
      if (!mx && !mz) continue
      const p = pushed(w, [at.x + mx, at.z + mz], at.y),
        g = groundAt(w, p, at.y)
      if (g && clear(w, p, g.y)) {
        next = { x: p[0], z: p[1], ...g }
        break
      }
    }
    if (!next) break
    at = next
  }
  return at
}
/** A free place to stand in a room, as close as possible to `wanted`. Null when the room is full. */
export function placeIn(w: Walkable, scene: Scene, id: string, wanted?: Point): Place | null {
  const room = scene.rooms.find((r) => r.id === id)
  if (!room) return null
  const outline = worldPoints(room),
    b = boundsOf(outline),
    y = elevation(scene, room.level),
    want: Point = wanted ?? [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2],
    spots: Point[] = [want]
  const gap = Math.max(0.15, Math.sqrt(((b.x1 - b.x0) * (b.z1 - b.z0)) / 2500))
  for (let x = b.x0 + BODY + 0.03; x < b.x1; x += gap)
    for (let z = b.z0 + BODY + 0.03; z < b.z1; z += gap) spots.push([x, z])
  spots.sort((p, q) => dist(p, want) - dist(q, want))
  const p = spots.find((s) => inside(s, outline) && groundAt(w, s, y)?.y === y && clear(w, s, y))
  return p ? { x: p[0], y, z: p[1], room: id } : null
}
