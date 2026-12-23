// First layouts for new projects: how a floor is divided, and what stands in each room.
import { boundsOf, edges, holesIn, rect, stairPlan, WALL, SLAB, worldPoints } from './geometry'
import { addOpening, fitsIn, footprint, levelName } from './plan'
import {
  surface,
  type Category,
  type Kind,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Surface,
  type Units,
} from './scene'

// kind, x, z, rotation, and for things off the floor the height. The back of the room is at -W/2.
type Item = [kind: Kind, x: number, z: number, rotation?: number, y?: number, color?: string]
type Layout = (L: number, W: number) => Item[]

const grid = (L: number, zFrom: number, zTo: number, cellX: number, cellZ: number) => {
  const nx = Math.floor(L / cellX),
    nz = Math.floor((zTo - zFrom) / cellZ),
    out: [number, number, number][] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) out.push([(i - (nx - 1) / 2) * (L / nx), zFrom + ((j + 0.5) * (zTo - zFrom)) / nz, j])
  return out
}
const LAYOUTS = {
  bedroom: (L, W) => [
    ['bed', 0, -W / 2 + 1.15],
    ['rug', 0, -W / 2 + 2.1],
    ['nightstand', -1.25, -W / 2 + 0.3],
    ['nightstand', 1.25, -W / 2 + 0.3],
    ['art', 0, -W / 2, 0, 1.75],
    ['wardrobe', L / 2 - 0.33, -W / 2 + 1.45, -90],
    ['plant', -L / 2 + 0.4, W / 2 - 0.45],
  ],
  living: (L, W) => [
    ['sofa', 0, -W / 2 + 0.55],
    ['art', 0, -W / 2, 0, 1.75],
    ['rug', 0, -W / 2 + 1.75],
    ['coffeetable', 0, -W / 2 + 1.7],
    ['armchair', -L / 2 + 0.75, -W / 2 + 1.9, 70],
    ['tv', 0, W / 2 - 0.3, 180],
    ['plant', L / 2 - 0.45, -W / 2 + 0.45],
    ['lamp', -1.5, -W / 2 + 0.35],
    ['shelf', L / 2 - 0.25, 0.4, -90],
  ],
  guest: (L, W) => [
    ['bed', -0.3, -W / 2 + 1.15],
    ['nightstand', -1.55, -W / 2 + 0.3],
    ['nightstand', 0.95, -W / 2 + 0.3],
    ['art', -0.3, -W / 2, 0, 1.75],
    ['rug', -0.3, -W / 2 + 2.3],
    ['desk', L / 2 - 0.65, W / 2 - 1.1, -90],
    ['armchair', -L / 2 + 0.65, W / 2 - 0.8, 120],
    ['wardrobe', L / 2 - 0.4, -W / 2 + 1.1, -90],
    ['lamp', -L / 2 + 0.35, -W / 2 + 0.35],
  ],
  cafe: (L, W) => {
    const out: Item[] = [
      ['counter', -L / 2 + 2.1, -W / 2 + 1.25],
      ['shelf', -L / 2 + 1.4, -W / 2 + 0.2],
      ['shelf', -L / 2 + 2.6, -W / 2 + 0.2],
      ['art', L / 2 - 1.6, -W / 2, 0, 1.7],
      ['plant', L / 2 - 0.45, -W / 2 + 0.45],
    ]
    for (const [x, z, row] of grid(L - 0.6, -W / 2 + 2.15, W / 2 - 0.2, 2.15, 1.3)) {
      out.push(['cafeset', x, z])
      if (row === 1) out.push(['pendant', x, z])
    }
    return out
  },
  restaurant: (L, W) => {
    const out: Item[] = [
      ['counter', L / 2 - 2, -W / 2 + 0.6, 0, 0, '#254a47'],
      ['plant', -L / 2 + 0.45, -W / 2 + 0.45],
      ['plant', -L / 2 + 0.45, W / 2 - 0.45],
      ['art', -2.6, -W / 2, 0, 1.8, '#c98645'],
      ['art', -0.9, -W / 2, 0, 1.8, '#254a47'],
    ]
    for (const [x, z] of grid(L - 1, -W / 2 + 1.5, W / 2 - 0.3, 2.9, 2.4)) out.push(['dining', x, z], ['pendant', x, z])
    return out
  },
  office: (L, W) => {
    const out: Item[] = [
      ['shelf', -L / 2 + 0.8, -W / 2 + 0.2],
      ['shelf', -L / 2 + 1.95, -W / 2 + 0.2],
      ['plant', L / 2 - 0.45, -W / 2 + 0.45],
      ['sofa', L / 2 - 2.4, -W / 2 + 0.55, 0, 0, '#3d5a56'],
      ['art', L / 2 - 2.4, -W / 2, 0, 1.75, '#c98645'],
      ['lamp', L / 2 - 1, -W / 2 + 0.35],
    ]
    for (const [x, z] of grid(L - 0.8, -W / 2 + 1.7, W / 2 - 0.4, 1.75, 1.9)) out.push(['desk', x, z])
    return out
  },
  study: (L, W) => [
    ['desk', 0, -W / 2 + 0.75],
    ['art', 0, -W / 2, 0, 1.75, '#c98645'],
    ['shelf', -L / 2 + 0.25, 0, 90],
    ['loungechair', L / 2 - 0.7, W / 2 - 0.75, -140],
    ['plant', L / 2 - 0.4, -W / 2 + 0.4],
  ],
  dining: (L, W) => [
    ['dining', 0, -W / 2 + 1.6],
    ['pendant', 0, -W / 2 + 1.6],
    ['art', 0, -W / 2, 0, 1.75, '#c98645'],
    ['shelf', -L / 2 + 0.25, 0, 90],
    ['plant', L / 2 - 0.4, -W / 2 + 0.4],
  ],
  reception: (L, W) => [
    ['counter', 0, -W / 2 + 1.2],
    ['art', 0, -W / 2, 0, 1.75],
    ['plant', -L / 2 + 0.4, -W / 2 + 0.4],
    ['loungechair', -L / 2 + 0.7, W / 2 - 0.8, 120],
    ['loungechair', L / 2 - 0.7, W / 2 - 0.8, -120],
  ],
  empty: () => [],
} satisfies Record<string, Layout>
type LayoutKey = keyof typeof LAYOUTS

interface Starter {
  room: string
  layout: LayoutKey
  size: [length: number, width: number, height: number]
  floor: Surface
  walls: Surface
  many: boolean
}
const S = (
  room: string,
  layout: LayoutKey,
  size: Starter['size'],
  floor: Surface,
  walls: Surface,
  many = false,
): Starter => ({ room, layout, size, floor, walls, many })
/** `many` marks kinds whose sizes describe a whole floor and not one room. */
export const STARTERS: Record<Category, Starter> = {
  room: S('Bedroom', 'bedroom', [4.5, 4, 2.7], surface('wood', '#c79a6b'), surface('paint', '#e3c4bd')),
  home: S('Living room', 'living', [5.5, 4.5, 2.8], surface('herringbone'), surface('paint', '#efe3d8'), true),
  apartment: S('Living room', 'living', [6, 4.5, 2.7], surface('wood', '#b98d5e'), surface('paint', '#e9e1d6'), true),
  cafe: S('Cafe', 'cafe', [8, 6, 3.2], surface('marble'), surface('paint', '#efe5d8')),
  restaurant: S('Dining room', 'restaurant', [10, 7, 3.4], surface('checker'), surface('panel', '#7a4b30')),
  hotel: S('Guest room', 'guest', [5.5, 4.2, 2.8], surface('carpet', '#a78f86'), surface('paint', '#e6d5cb'), true),
  office: S('Workspace', 'office', [8, 6, 3], surface('concrete'), surface('paint', '#dfe0da'), true),
  commercial: S('Main hall', 'empty', [15, 10, 4], surface('granite', '#b9b5b0'), surface('paint', '#efece8'), true),
  building: S('Main space', 'empty', [12, 9, 3.5], surface('concrete'), surface('paint', '#f1ebe6'), true),
}
/** Sizes offered for a whole floor with several rooms. */
export const FLOOR_SIZE: Partial<Record<Category, Starter['size']>> = {
  home: [12, 9, 2.8],
  apartment: [11, 8, 2.7],
  hotel: [18, 11, 2.8],
  office: [16, 11, 3],
  commercial: [24, 14, 4],
  building: [16, 11, 3.2],
}

const COLOURS = ['#efe3d8', '#e3c4bd', '#dfe0da', '#e6d5cb', '#d8dfd6']
/** Name, furniture and finishes of room number i (from 0) on a floor. */
function programme(
  c: Category,
  level: number,
  i: number,
): { name: string; layout: LayoutKey; floor?: Surface; walls?: Surface } {
  const n = i + 1,
    tint = surface('paint', COLOURS[i % COLOURS.length])
  if (c === 'home' || c === 'apartment') {
    if (level === 0 && i === 0) return { name: 'Living room', layout: 'living' }
    if (level === 0 && i === 1) return { name: 'Dining room', layout: 'dining', floor: surface('tile'), walls: tint }
    const k = level === 0 ? i - 1 : n
    return k === 3
      ? { name: 'Study', layout: 'study', walls: tint }
      : { name: `Bedroom ${k > 3 ? k - 1 : k}`, layout: 'bedroom', floor: surface('wood', '#c79a6b'), walls: tint }
  }
  if (c === 'hotel')
    return level === 0 && i === 0
      ? { name: 'Reception', layout: 'reception', floor: surface('marble') }
      : { name: `Room ${(level + 1) * 100 + n - (level === 0 ? 1 : 0)}`, layout: 'guest' }
  if (c === 'office')
    return i === 0
      ? { name: 'Open office', layout: 'office' }
      : i === 1
        ? { name: 'Meeting room', layout: 'dining' }
        : { name: `Office ${n - 2}`, layout: 'study' }
  if (c === 'cafe' || c === 'restaurant')
    return level === 0 && i === 0
      ? { name: STARTERS[c].room, layout: STARTERS[c].layout }
      : { name: n === 2 && level === 0 ? 'Kitchen' : `Room ${n}`, layout: 'empty', floor: surface('tile') }
  return { name: c === 'commercial' ? `Unit ${n}` : `Room ${n}`, layout: 'empty' }
}

export interface Brief {
  category: Category
  units: Units
  length: number
  width: number
  height: number
  rooms: number
  floors: number
}
const HALL = 1.4,
  STAIR_W = 0.95,
  SMALLEST = 1.8

/** Divides every floor and furnishes it. `error` says why a brief cannot work. */
export function buildScene(b: Brief): { scene: Scene; error: null } | { scene: null; error: string } {
  const start = STARTERS[b.category],
    { length: L, width: W, height: H } = b,
    T = WALL
  const stair = stairPlan({ shape: 'u', width: STAIR_W }, H + SLAB),
    climbs = b.floors > 1,
    well = climbs ? stair.w + 0.1 : 0
  if (climbs && W < stair.d + 1.1)
    return {
      scene: null,
      error: `Stairs need a width of at least ${(stair.d + 1.1).toFixed(1)} m. Make it wider, or choose one floor.`,
    }
  const x0 = climbs ? well + T : 0,
    len = L - x0
  const across = (k: number) => (len - (k - 1) * T) / k
  // a hallway through the middle when the floor is deep enough, otherwise rooms in a row
  const hallZ = Math.max((W - HALL) / 2, climbs ? stair.d + 0.05 : 0),
    top = Math.ceil(b.rooms / 2)
  const hall = b.rooms >= 3 && hallZ - T >= 2.2 && W - hallZ - HALL - T >= 2.2 && across(top) >= SMALLEST
  if (!hall && across(b.rooms) < SMALLEST)
    return {
      scene: null,
      error: `${b.rooms} rooms do not fit on a floor of this size. Choose fewer rooms or a bigger floor.`,
    }

  let s: Scene = {
    version: 2,
    units: b.units,
    levels: [],
    rooms: [],
    partitions: [],
    openings: [],
    stairs: [],
    objects: [],
    lighting: { preset: 'day' },
  }
  const plans: { id: string; layout: LayoutKey; flip: boolean }[] = []
  for (let level = 0; level < b.floors; level++) {
    s.levels.push({ name: levelName(level) })
    const put = (key: string, name: string, bx: [number, number, number, number], extra: Partial<Room> = {}) => {
      const [a, c, d, e] = bx,
        room: Room = {
          id: `f${level}-${key}`,
          name,
          use: 'room',
          level,
          x: +((a + c - L) / 2).toFixed(3),
          z: +((d + e - W) / 2).toFixed(3),
          points: rect(+(c - a).toFixed(3), +(e - d).toFixed(3)),
          height: H,
          floor: { ...start.floor },
          walls: { ...start.walls },
          ceiling: surface('paint', '#fdfbf8'),
          ...extra,
        }
      s.rooms.push(room)
      return room.id
    }
    const door = (host: string, wall: number, offset: number, width = 0.9) => {
      const e = edges(s.rooms.find((r) => r.id === host)!.points)[wall]
      s = addOpening(
        s,
        'door',
        { host, wall, length: e.length, height: H, offset: offset < 0 ? e.length + offset : offset },
        { width: Math.min(width, e.length - 0.2), height: 2.1, sill: 0 },
      )[0]
    }
    if (climbs) {
      const id = put('stairs', 'Stairs', [0, well, 0, W], { use: 'hallway', walls: surface('paint', '#efe9e2') })
      if (level < b.floors - 1)
        s.stairs.push({
          id: `f${level}-up`,
          room_id: id,
          shape: 'u',
          x: 0,
          z: +(-W / 2 + stair.d / 2).toFixed(3),
          rotation: 0,
          width: STAIR_W,
        })
    }
    const single = b.rooms === 1
    if (hall) {
      const id = put('hall', 'Hallway', [x0, L, hallZ, hallZ + HALL], {
        use: 'hallway',
        walls: surface('paint', '#efe9e2'),
      })
      if (climbs) door(id, 3, HALL / 2)
      if (level === 0) door(id, 1, HALL / 2, 1)
    }
    for (let i = 0; i < b.rooms; i++) {
      const p = single && level === 0 ? { name: start.room, layout: start.layout } : programme(b.category, level, i)
      const upper = !hall || i < top,
        k = hall ? (upper ? top : b.rooms - top) : b.rooms,
        j = hall && !upper ? i - top : i,
        w = across(k),
        a = x0 + j * (w + T)
      const z: [number, number] = !hall ? [0, W] : upper ? [0, hallZ - T] : [hallZ + HALL + T, W]
      const id = put(`r${i + 1}`, p.name, [a, a + w, ...z], {
        ...('floor' in p && p.floor && { floor: p.floor }),
        ...('walls' in p && p.walls && { walls: p.walls }),
      })
      plans.push({ id, layout: p.layout, flip: hall && !upper })
      if (hall) door(id, upper ? 2 : 0, 0.75)
      else if (i > 0 || climbs) door(id, 3, 0.65)
    }
  }
  for (const p of plans) furnish(s, p.id, p.layout, p.flip)
  if (!hall) s = entrance(s, `f0-r${b.rooms}`)
  s = windows(s)
  return { scene: { ...s, objects: clearDoors(s) }, error: null }
}

const FLAT = new Set<Kind>(['rug', 'pendant', 'art'])
const hits = (a: Point[], b: Point[], gap = 0) => {
  const p = boundsOf(a),
    q = boundsOf(b)
  return p.x0 < q.x1 + gap && q.x0 < p.x1 + gap && p.z0 < q.z1 + gap && q.z0 < p.z1 + gap
}

/** Adds what fits; later pieces give way to earlier ones. */
function furnish(s: Scene, id: string, layout: LayoutKey, flip: boolean) {
  const room = s.rooms.find((r) => r.id === id)!,
    { x0, x1, z0, z1 } = boundsOf(room.points),
    placed: SceneObject[] = []
  for (const [kind, x, z, rotation = 0, y = 0, color] of (LAYOUTS[layout] as Layout)(x1 - x0, z1 - z0)) {
    const o: SceneObject = {
      id: `${id}-${placed.length + 1}`,
      kind,
      room_id: id,
      x: +(flip ? -x : x).toFixed(3),
      y,
      z: +(flip ? -z : z).toFixed(3),
      rotation: flip ? (rotation + 180) % 360 : rotation,
      color: color ?? null,
    }
    if (kind === 'art' ? Math.abs(x) + 0.5 > (x1 - x0) / 2 : !fitsIn(room.points, o)) continue
    if (!FLAT.has(kind) && placed.some((q) => !FLAT.has(q.kind) && hits(footprint(o), footprint(q), -0.02))) continue
    placed.push(o)
  }
  s.objects.push(...placed)
}
/** The floor in front of each door, on both sides, in room coordinates. */
function doorways(s: Scene, room: Room): Point[][] {
  return room.points.flatMap((_, i) =>
    holesIn(s, room, i)
      .filter((h) => h.opening.kind !== 'window')
      .map((h) => {
        const e = edges(room.points)[i],
          at = (d: number, n: number): Point => [
            e.a[0] + e.dir[0] * d - e.out[0] * n,
            e.a[1] + e.dir[1] * d - e.out[1] * n,
          ]
        return [at(h.from, 0), at(h.to, 0), at(h.to, 0.85), at(h.from, 0.85)]
      }),
  )
}
function clearDoors(s: Scene): SceneObject[] {
  const ways = new Map(s.rooms.map((r) => [r.id, doorways(s, r)]))
  return s.objects.filter((o) => FLAT.has(o.kind) || !ways.get(o.room_id)!.some((d) => hits(footprint(o), d)))
}
/** A door to the outside, in the outer wall where it is least in the way of the furniture. */
function entrance(s: Scene, id: string): Scene {
  const room = s.rooms.find((r) => r.id === id)!,
    e = edges(room.points)
  let best: { s: Scene; lost: number } | null = null
  for (const wall of [1, 2, 0])
    for (const t of [0.75, -0.75]) {
      const next = addOpening(
        s,
        'door',
        { host: id, wall, length: e[wall].length, height: room.height, offset: t < 0 ? e[wall].length + t : t },
        { width: 0.9, height: 2.1, sill: 0 },
      )[0]
      const lost = s.objects.length - clearDoors(next).length
      if (!best || lost < best.lost) best = { s: next, lost }
    }
  return best!.s
}
function windows(s: Scene): Scene {
  const all = boundsOf(s.rooms.flatMap(worldPoints)),
    alone = s.rooms.length === 1
  for (const r of s.rooms) {
    if (r.use === 'hallway') continue
    const w = worldPoints(r),
      outside = [
        Math.abs(w[0][1] - all.z0) < 0.01,
        Math.abs(w[1][0] - all.x1) < 0.01,
        Math.abs(w[2][1] - all.z1) < 0.01,
        Math.abs(w[3][0] - all.x0) < 0.01,
      ]
    // one room: the left wall. Several: the two long walls, so every room has daylight.
    for (const i of alone ? [3] : [0, 2])
      if (outside[i]) {
        const e = edges(r.points)[i],
          width = Math.min(2.4, e.length * 0.45),
          height = Math.min(1.5, r.height - 1.3)
        if (e.length > 1.2)
          s = addOpening(
            s,
            'window',
            { host: r.id, wall: i, length: e.length, height: r.height, offset: e.length / 2 },
            { width, height, sill: 0.9 },
          )[0]
      }
  }
  // pictures give way to windows
  const objects = s.objects.filter((o) => {
    if (o.kind !== 'art') return true
    const r = s.rooms.find((x) => x.id === o.room_id)!
    return !r.points.some((_, i) =>
      holesIn(s, r, i).some((h) => {
        const e = edges(r.points)[i],
          d = (o.x - e.a[0]) * e.dir[0] + (o.z - e.a[1]) * e.dir[1]
        return (
          Math.abs((o.x - e.a[0]) * e.out[0] + (o.z - e.a[1]) * e.out[1]) < 0.05 && d + 0.5 > h.from && d - 0.5 < h.to
        )
      }),
    )
  })
  return { ...s, objects }
}

/** One furnished room of a sensible size. */
export function starterScene(category: Category, units: Units = 'm'): Scene {
  const [length, width, height] = STARTERS[category].size
  return buildScene({ category, units, length, width, height, rooms: 1, floors: 1 }).scene!
}
