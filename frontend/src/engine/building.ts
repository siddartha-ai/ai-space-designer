// Looks at a building the way a careful friend would: can people get everywhere, is there daylight and fresh air, do
// doors and windows work, is there space around the furniture. The numbers are common rules of thumb. They are not
// building rules, and nothing here says that a design is approved.
import {
  area,
  boundsOf,
  dist,
  edges,
  elevation,
  holesIn,
  inside,
  overlap,
  problems,
  sharedWith,
  worldEdge,
  worldPoints,
  type Hole,
} from './geometry'
import { addOpening, doorways, footprint } from './plan'
import {
  formatLength,
  KINDS,
  sizeOf,
  type Category,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
} from './scene'
import { called, has, roleOf, spaceOf, stands, purposeOf } from './use'
import { clear, passable, walkable } from './walk'

export const NOT_A_RULING =
  'These checks use common rules of thumb. They are not an approval, and rules differ from place to place. Before you build, ask a qualified architect, engineer or electrician, and the building authority, above all about load-bearing walls, stairs, escape routes, wiring, gas and water.'

export type Topic = 'rooms' | 'ways' | 'doors' | 'space' | 'light' | 'air' | 'use'
export const TOPICS: Record<Topic, string> = {
  rooms: 'How rooms connect',
  ways: 'Getting around',
  doors: 'Doors and windows',
  space: 'Space around furniture',
  light: 'Daylight',
  air: 'Fresh air',
  use: 'Use of space',
}
export interface Finding {
  id: string
  topic: Topic
  /** problem: it will not work like this. look: worth a second look. */
  level: 'problem' | 'look'
  room?: string
  title: string
  why: string
  /** One that a professional has to decide */
  expert?: boolean
  /** Something the program can do about it */
  fix?: { name: string; make: (s: Scene) => Scene | null }
}

/* ---------- where people can walk ---------- */
/** Chairs are pushed aside, so they do not count. */
const without = (s: Scene, skip: (o: SceneObject) => boolean): Scene => ({
  ...s,
  objects: s.objects.filter((o) => !skip(o)),
})
const seat = (o: SceneObject) => ['chair', 'stool'].includes(roleOf(o.kind) ?? '') || /chair$/.test(o.kind)
export interface Reach {
  /** Square metres of each part of the floor that hangs together, the largest first */
  parts: number[]
  /** In which part one arrives through each door, in the order of `doorways`. -1: something stands there */
  doors: number[]
}
/** The floor of a room that somebody who needs `width` metres can use. */
export function reach(s: Scene, room: Room, width = 0.6): Reach {
  const w = walkable(without(s, (o) => o.room_id !== room.id || seat(o))),
    b = boundsOf(worldPoints(room)),
    outline = worldPoints(room),
    y = elevation(s, room.level),
    step = Math.max(0.12, Math.sqrt(((b.x1 - b.x0) * (b.z1 - b.z0)) / 8000)),
    nx = Math.ceil((b.x1 - b.x0) / step),
    nz = Math.ceil((b.z1 - b.z0) / step),
    part = new Int32Array(nx * nz).fill(-2)
  const at = (i: number, j: number): Point => [b.x0 + (i + 0.5) * step, b.z0 + (j + 0.5) * step]
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const p = at(i, j)
      if (inside(p, outline) && clear(w, p, y, width / 2)) part[i * nz + j] = -1
    }
  const sizes: { n: number; id: number }[] = []
  for (let k = 0; k < part.length; k++) {
    if (part[k] !== -1) continue
    const id = sizes.length,
      todo = [k]
    let n = 0
    part[k] = id
    while (todo.length) {
      const c = todo.pop()!,
        [i, j] = [Math.floor(c / nz), c % nz]
      n++
      for (const [p, q] of [
        [i + 1, j],
        [i - 1, j],
        [i, j + 1],
        [i, j - 1],
      ])
        if (p >= 0 && q >= 0 && p < nx && q < nz && part[p * nz + q] === -1) {
          part[p * nz + q] = id
          todo.push(p * nz + q)
        }
    }
    sizes.push({ n, id })
  }
  sizes.sort((p, q) => q.n - p.n)
  const rank = new Map(sizes.map((x, i) => [x.id, i]))
  return {
    parts: sizes.map((x) => x.n * step * step),
    doors: doorways(s, room).map((d) => {
      // just inside the door, a step in
      const mid: Point = [(d[2][0] + d[3][0]) / 2 + room.x, (d[2][1] + d[3][1]) / 2 + room.z]
      let best = -1,
        near = 0.55
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const v = part[i * nz + j],
            away = dist(at(i, j), mid)
          if (v >= 0 && away < near) [near, best] = [away, v]
        }
      return best < 0 ? -1 : rank.get(best)!
    }),
  }
}

/* ---------- doors and windows of a room ---------- */
interface Way extends Hole {
  wall: number
  /** The room on the other side, or null when it leads outside */
  next: Room | null
}
export const waysOf = (s: Scene, room: Room): Way[] =>
  room.points.flatMap((_, i) => {
    const all = sharedWith(s.rooms, room, i)
    return holesIn(s, room, i).map((h): Way => {
      const mid = (h.from + h.to) / 2
      return { ...h, wall: i, next: all.find((n) => n.from <= mid && n.to >= mid)?.room ?? null }
    })
  })
const size = (h: Hole) => (h.to - h.from) * (h.top - Math.max(0, h.bottom))
const glass = (h: Hole) => h.opening.kind === 'window' || h.opening.style === 'glass' || h.opening.style === 'sliding'
/** The longest stretch of outside wall without a door or window, for a new one. */
function freeWall(s: Scene, room: Room, width: number) {
  let best: { wall: number; at: number; length: number; free: number } | null = null
  room.points.forEach((_, i) => {
    const length = worldEdge(room, i).length,
      taken = [
        ...sharedWith(s.rooms, room, i).map((n): [number, number] => [n.from, n.to]),
        ...holesIn(s, room, i).map((h): [number, number] => [h.from, h.to]),
      ].sort((a, b) => a[0] - b[0])
    let from = 0
    for (const [a, b] of [...taken, [length, length] as [number, number]]) {
      if (a - from > width + 0.3 && a - from > (best?.free ?? 0))
        best = { wall: i, at: (from + a) / 2, length, free: a - from }
      from = Math.max(from, b)
    }
  })
  return best as { wall: number; at: number; length: number; free: number } | null
}
/** Rooms side by side on one floor with this one, and how long their shared wall is. */
const beside = (s: Scene, room: Room) =>
  room.points
    .flatMap((_, i) => sharedWith(s.rooms, room, i).map((n) => ({ ...n, mine: i })))
    .sort((a, b) => b.to - b.from - (a.to - a.from))

const doorWidth = 0.8
/** A new door for a room that has none: to the neighbour with the longest shared wall, or else outside. */
function addDoor(s: Scene, id: string): Scene | null {
  const room = s.rooms.find((r) => r.id === id)!,
    spot = (wall: number, offset: number) => ({
      host: id,
      wall,
      offset,
      length: worldEdge(room, wall).length,
      height: room.height,
    })
  for (const n of beside(s, room))
    if (n.to - n.from > 1.1) {
      const [next, made] = addOpening(s, 'door', spot(n.mine, (n.from + n.to) / 2))
      if (made) return next
    }
  const wall = room.level === 0 ? freeWall(s, room, 0.9) : null
  return wall ? addOpening(s, 'door', spot(wall.wall, wall.at))[0] : null
}
function addWindow(s: Scene, id: string): Scene | null {
  const room = s.rooms.find((r) => r.id === id)!,
    w = freeWall(s, room, 1.4)
  if (!w) return null
  const [next, made] = addOpening(s, 'window', { host: id, wall: w.wall, offset: w.at, length: w.length, height: room.height }) // prettier-ignore
  return made ? next : null
}

export function checkBuilding(s: Scene, category: Category): Finding[] {
  const out: Finding[] = [],
    ways = new Map(s.rooms.map((r) => [r.id, waysOf(s, r)]))
  problems(s).forEach((p, i) =>
    out.push({
      id: `shape|${i}|${p.text}`,
      topic: 'rooms',
      level: 'problem',
      room: p.room,
      title: p.text,
      why: 'It cannot be built like this. Move or resize the rooms until this line goes away.',
      expert: /stairs/.test(p.text),
    }),
  )
  connections(s, category, ways, out)
  for (const room of s.rooms) inRoom(s, category, room, ways.get(room.id)!, out)
  return out.sort((a, b) => Number(a.level === 'look') - Number(b.level === 'look'))
}

/* ---------- from room to room ---------- */
function connections(s: Scene, category: Category, ways: Map<string, Way[]>, out: Finding[]) {
  const links = new Map(s.rooms.map((r) => [r.id, new Set<string>()])),
    entries = new Set<string>(),
    open = (r: Room) => ways.get(r.id)!.filter(passable)
  for (const r of s.rooms)
    for (const w of open(r)) {
      if (!w.next) {
        if (r.level === 0) entries.add(r.id)
        else
          out.push({
            id: `fall|${w.id}`,
            topic: 'rooms',
            level: 'problem',
            room: r.id,
            title: `A door of ${r.name} leads outside above the ground`,
            why: 'There is nothing to step onto. It needs a balcony or stairs outside, or a window in its place.',
            expert: true,
          })
      } else {
        links.get(r.id)!.add(w.next.id)
        links.get(w.next.id)!.add(r.id)
      }
    }
  for (const x of s.stairs) {
    const from = s.rooms.find((r) => r.id === x.room_id)!,
      up = s.rooms.find((r) => r.level === from.level + 1 && inside([from.x + x.x, from.z + x.z], worldPoints(r)))
    if (!up) continue
    links.get(from.id)!.add(up.id)
    links.get(up.id)!.add(from.id)
  }
  /** Every room that can be reached from outside, without going through some of them */
  const arrive = (not = new Set<string>()) => {
    const seen = new Set([...entries].filter((r) => !not.has(r))),
      todo = [...seen]
    while (todo.length)
      for (const n of links.get(todo.pop()!)!)
        if (!seen.has(n) && !not.has(n)) {
          seen.add(n)
          todo.push(n)
        }
    return seen
  }
  const reached = arrive(),
    shut = s.rooms.filter((r) => !links.get(r.id)!.size && !entries.has(r.id))
  for (const r of shut)
    out.push({
      id: `door|${r.id}`,
      topic: 'rooms',
      level: 'problem',
      room: r.id,
      title: `${r.name} has no door`,
      why: 'Nobody can get in. A door to the room beside it, or to the outside, solves this.',
      fix: { name: 'Add a door', make: (x) => addDoor(x, r.id) },
    })
  if (!entries.size && s.rooms.some((r) => r.level === 0 && !shut.includes(r)))
    out.push({
      id: 'entrance',
      topic: 'rooms',
      level: 'problem',
      title: 'There is no way in from outside',
      why: 'All doors lead from room to room. The building needs an entrance on the ground floor.',
    })
  const lost = new Set(s.rooms.filter((r) => entries.size && !reached.has(r.id) && !shut.includes(r)).map((r) => r.id))
  s.levels.forEach((l, n) => {
    const here = s.rooms.filter((r) => r.level === n)
    if (!n || !here.length || here.some((r) => reached.has(r.id)) || !entries.size) return
    here.forEach((r) => lost.delete(r.id))
    out.push({
      id: `level|${n}`,
      topic: 'rooms',
      level: 'problem',
      room: here[0].id,
      title: `No stairs lead to ${l.name}`,
      why: 'Draw stairs in a room on the floor below. They must arrive inside one room above.',
      expert: true,
    })
  })
  for (const r of s.rooms.filter((x) => lost.has(x.id)))
    out.push({
      id: `lost|${r.id}`,
      topic: 'rooms',
      level: 'problem',
      room: r.id,
      title: `${r.name} cannot be reached from the entrance`,
      why: 'Its doors lead only to rooms that are cut off too.',
      fix: { name: 'Add a door', make: (x) => addDoor(x, r.id) },
    })
  // private rooms should not be a passage
  for (const r of s.rooms.filter((x) => purposeOf(s, x, category) === 'bedroom')) {
    const other = arrive(new Set([r.id])),
      behind = s.rooms.filter(
        (x) => x.id !== r.id && reached.has(x.id) && !other.has(x.id) && purposeOf(s, x, category) !== 'wet',
      )
    if (behind.length)
      out.push({
        id: `through|${r.id}`,
        topic: 'rooms',
        level: 'look',
        room: r.id,
        title: `The only way to ${behind.map((x) => x.name).join(' and ')} is through ${r.name}`,
        why: 'Whoever sleeps there has no quiet. A hallway, or a door to another room, keeps it private.',
      })
  }
  for (const r of s.rooms.filter((x) => purposeOf(s, x, category) === 'wet'))
    for (const w of open(r))
      if (w.next && ['kitchen', 'eating'].includes(purposeOf(s, w.next, category)))
        out.push({
          id: `wet|${w.id}`,
          topic: 'rooms',
          level: 'look',
          room: r.id,
          title: `${r.name} opens straight into ${w.next.name}`,
          why: 'Smells and sounds come through, and many places want a small lobby between a toilet and food.',
          expert: true,
        })
  const all = s.rooms.reduce((n, r) => n + area(r.points), 0),
    exits = s.rooms.flatMap((r) => (r.level === 0 ? open(r).filter((w) => !w.next) : []))
  if (/cafe|restaurant|hotel|office|commercial/.test(category) && exits.length === 1 && all > 60)
    out.push({
      id: 'escape',
      topic: 'rooms',
      level: 'look',
      title: 'There is one way out for everybody',
      why: `If a fire blocks it, nobody can leave another way. A place of ${Math.round(all)} m² where guests or staff come together often needs a second exit.`,
      expert: true,
    })
  const pane = s.openings.find((o) => o.style === 'full' || o.style === 'glass' || (o.kind === 'door' && o.style === 'sliding')) // prettier-ignore
  if (pane)
    out.push({
      id: 'glass',
      topic: 'doors',
      level: 'look',
      title: 'Glass down to the floor',
      why: 'People walk into it or fall against it. It usually has to be safety glass, with a mark at eye height.',
      expert: true,
    })
}

/* ---------- inside one room ---------- */
/** A strip of floor beside a piece: in front of it, or along one of its sides. From `a` to `b` of its length. */
function strip(o: SceneObject, side: 'front' | 'back' | 'left' | 'right', deep: number, a = 0, b = 1): Point[] {
  const { w, d } = sizeOf(o),
    r = (o.rotation * Math.PI) / 180,
    at = (x: number, z: number): Point => [
      o.x + x * Math.cos(r) + z * Math.sin(r),
      o.z - x * Math.sin(r) + z * Math.cos(r),
    ]
  const box = (x0: number, x1: number, z0: number, z1: number) => [at(x0, z0), at(x1, z0), at(x1, z1), at(x0, z1)]
  const along = (l: number) => [(a - 0.5) * l + 0.02, (b - 0.5) * l - 0.02] as const
  if (side === 'front') return box(...along(w), d / 2 + 0.02, d / 2 + deep)
  if (side === 'back') return box(...along(w), -d / 2 - deep, -d / 2 - 0.02)
  return side === 'left' ? box(-w / 2 - deep, -w / 2 - 0.02, ...along(d)) : box(w / 2 + 0.02, w / 2 + deep, ...along(d))
}
/** Whether a strip lies in the room with nothing on it. Chairs do not count. */
function free(s: Scene, room: Room, o: SceneObject, f: Point[]) {
  const inner = f.map(([x, z]): Point => {
    // a hair smaller, so that a wall that is touched is not crossed
    const cx = (f[0][0] + f[2][0]) / 2,
      cz = (f[0][1] + f[2][1]) / 2
    return [cx + (x - cx) * 0.98, cz + (z - cz) * 0.98]
  })
  return (
    inner.every((p) => inside(p, room.points)) &&
    !s.objects.some(
      (q) => q.id !== o.id && q.room_id === room.id && stands(q) && !seat(q) && overlap(footprint(q), inner),
    )
  )
}

/** Tall furniture that stands in front of a window */
export function covering(s: Scene, room: Room): { o: SceneObject; window: string }[] {
  return edges(room.points).flatMap((e, i) =>
    holesIn(s, room, i)
      .filter((h) => h.opening.kind === 'window')
      .flatMap((h) => {
        const at = (d: number, n: number): Point => [e.a[0] + e.dir[0] * d - e.out[0] * n, e.a[1] + e.dir[1] * d - e.out[1] * n], // prettier-ignore
          before = [at(h.from + 0.1, 0.02), at(h.to - 0.1, 0.02), at(h.to - 0.1, 0.45), at(h.from + 0.1, 0.45)]
        return s.objects
          .filter(
            (o) =>
              o.room_id === room.id &&
              stands(o) &&
              sizeOf(o).h > Math.max(0.6, h.bottom) + 0.35 &&
              KINDS[o.kind].group === 'Storage' &&
              overlap(footprint(o), before),
          )
          .map((o) => ({ o, window: h.id }))
      }),
  )
}

function inRoom(s: Scene, category: Category, room: Room, ways: Way[], out: Finding[]) {
  const use = purposeOf(s, room, category),
    here = s.objects.filter((o) => o.room_id === room.id),
    solid = here.filter(stands),
    m2 = area(room.points),
    b = boundsOf(room.points),
    [short, long] = [b.x1 - b.x0, b.z1 - b.z0].sort((p, q) => p - q),
    len = (m: number) => formatLength(m, s.units),
    guests = /cafe|restaurant|hotel|commercial/.test(category)
  const add = (
    key: string,
    topic: Topic,
    level: Finding['level'],
    title: string,
    why: string,
    more: Partial<Finding> = {},
  ) =>
    // prettier-ignore
    out.push({ id: `${key}|${room.id}`, topic, level, room: room.id, title, why, ...more })

  /* getting around */
  const doors = ways.filter((w) => w.opening.kind !== 'window')
  if (doors.length) {
    const r = reach(s, room),
      shut = r.doors.filter((d) => d < 0).length,
      met = new Set(r.doors.filter((d) => d >= 0)),
      cut = r.parts.filter((p, i) => p > 1.2 && !met.has(i))
    if (shut)
      add('behind', 'ways', 'problem', `One cannot walk in through ${doors.length > 1 ? 'one of the doors' : 'the door'} of ${room.name}`, `Furniture leaves less than ${len(0.6)} behind it. Move that away from the door.`) // prettier-ignore
    if (met.size > 1)
      add('across', 'ways', 'problem', `No way from one door of ${room.name} to the other`, `Furniture leaves less than ${len(0.6)} to walk through. Open up one path between the doors.`) // prettier-ignore
    if (cut.length)
      add('cut', 'ways', 'look', `Part of ${room.name} is cut off`, `About ${cut.reduce((x, y) => x + y, 0).toFixed(1)} m² of floor cannot be reached, because the gaps are narrower than ${len(0.6)}.`) // prettier-ignore
    if (guests && !shut && met.size === 1 && !cut.length) {
      const wide = reach(s, room, 0.9)
      if (wide.doors.some((d) => d < 0) || new Set(wide.doors).size > 1 || wide.parts.slice(1).some((p) => p > 2))
        add('wide', 'ways', 'look', `Tight for a wheelchair or a pram in ${room.name}`, `Some ways between the furniture are narrower than ${len(0.9)}. Guests, and staff with trays, need more. Accessible routes are often required.`, { expert: true }) // prettier-ignore
    }
  }
  if (use === 'hall' && short < 0.9)
    add('hall', 'ways', 'look', `${room.name} is narrow`, `It is ${len(short)} wide. Two people pass each other from about ${len(1.1)}, and ${len(0.9)} is the least that feels comfortable.`) // prettier-ignore

  /* doors and windows */
  for (const w of doors)
    if (w.to - w.from < doorWidth - 0.01 && (!w.next || w.next.id > room.id))
      add(`narrow|${w.id}`, 'doors', 'look', `A narrow door in ${room.name}`, `It is ${len(w.to - w.from)} wide. From ${len(doorWidth)} a wheelchair and most furniture get through.`, { expert: guests }) // prettier-ignore
  const hinged = doors.filter((w) => w.opening.kind === 'door' && w.opening.style !== 'sliding'),
    swings = hinged.map((w) => {
      const e = edges(room.points)[w.wall],
        // a double door has two leaves of half the width
        deep = (w.to - w.from) / (w.opening.style === 'double' ? 2 : 1),
        at = (d: number, n: number): Point => [e.a[0] + e.dir[0] * d - e.out[0] * n, e.a[1] + e.dir[1] * d - e.out[1] * n] // prettier-ignore
      return [at(w.from, 0.01), at(w.to, 0.01), at(w.to, deep), at(w.from, deep)]
    })
  if (use !== 'hall' && swings.some((p, i) => swings.slice(i + 1).some((q) => overlap(p, q))))
    add('swing', 'doors', 'look', `Two doors of ${room.name} can hit each other`, 'Both open into the same corner. Move one, let it open the other way, or make it a sliding door.') // prettier-ignore
  const blocks = solid.filter((o) => doorways(s, room).some((d) => overlap(d, footprint(o))))
  if (blocks.length)
    add('blocks', 'doors', 'problem', `Something stands in a doorway of ${room.name}`, `The ${called(blocks[0])} is in the way of the door.`) // prettier-ignore
  const hidden = covering(s, room)
  if (hidden.length)
    add('hidden', 'doors', 'look', `A window of ${room.name} is partly covered`, `The ${called(hidden[0].o)} stands in front of it. That takes daylight, and the window is hard to open and clean.`) // prettier-ignore
  const low = ways.find((w) => w.opening.kind === 'window' && !w.next && room.level > 0 && w.bottom < 0.8)
  if (low)
    add('rail', 'doors', 'look', `A low window above the ground in ${room.name}`, `It starts ${len(Math.max(0, low.bottom))} above the floor. Somebody could fall out, so it usually needs a rail, or glass that cannot be opened.`, { expert: true }) // prettier-ignore

  /* space around furniture */
  const tight = (o: SceneObject, side: 'front' | 'back' | 'left' | 'right', deep: number, a?: number, z?: number) =>
    !free(s, room, o, strip(o, side, deep, a, z))
  for (const o of has(solid, 'bed', 'single')) {
    // the head end is where the bedside tables are
    const shut = (['left', 'right'] as const).filter((x) => tight(o, x, 0.55, 0.35, 1)).length
    if (shut === 2 || (shut === 1 && roleOf(o.kind) === 'bed'))
      add(`bed|${o.id}`, 'space', shut === 2 ? 'problem' : 'look', shut === 2 ? `One cannot get into the ${called(o)}` : `The ${called(o)} is free on one side only`, `Keep about ${len(0.6)} beside a bed${shut === 1 ? ', on both sides when two people sleep in it' : ''}.`) // prettier-ignore
  }
  const reachIn = has(solid, 'wardrobe', 'drawers').filter((o) => tight(o, 'front', 0.6))
  if (reachIn.length)
    add('store', 'space', 'look', `Little space in front of the ${called(reachIn[0])} in ${room.name}`, `Doors and drawers need about ${len(0.6)} in front of them, and ${len(0.9)} is comfortable.`) // prettier-ignore
  const tables = has(solid, 'table', 'set'),
    packed = tables.filter((o) => {
      // chairs of a set are part of it already
      const deep = roleOf(o.kind) === 'set' ? 0.3 : 0.6
      return (['front', 'back'] as const).some((x) => tight(o, x, deep))
    })
  if (packed.length)
    add('table', 'space', 'look', `${packed.length > 1 ? `${packed.length} tables stand` : 'A table stands'} close to something in ${room.name}`, 'Somebody who sits down has to push the chair back, and others want to pass behind it.') // prettier-ignore

  /* daylight */
  const outside = ways.filter((w) => !w.next && glass(w)),
    pane = outside.reduce((n, w) => n + size(w), 0),
    lived = ['bedroom', 'living', 'eating', 'work'].includes(use),
    more = freeWall(s, room, 1.4) ? { fix: { name: 'Add a window', make: (x: Scene) => addWindow(x, room.id) } } : {}
  if (lived && !outside.length)
    add('dark', 'light', use === 'bedroom' || use === 'living' ? 'problem' : 'look', `${room.name} has no daylight`, 'People feel better with a window, and in many places a room to live or sleep in must have one.', { expert: true, ...more }) // prettier-ignore
  else if (lived && pane / m2 < 0.1)
    add('dim', 'light', 'look', `Little daylight in ${room.name}`, `Its windows are ${pane.toFixed(1)} m² for ${m2.toFixed(1)} m² of floor. A common rule of thumb is a tenth of the floor, here ${(m2 / 10).toFixed(1)} m².`, more) // prettier-ignore
  else if (lived) {
    const top = Math.max(...outside.map((w) => w.top)),
      far = Math.max(
        ...room.points.map((p) =>
          Math.min(
            ...outside.map((w) => {
              const e = edges(room.points)[w.wall]
              return Math.abs((p[0] - e.a[0]) * e.out[0] + (p[1] - e.a[1]) * e.out[1])
            }),
          ),
        ),
      )
    if (far > top * 2.5 + 0.1)
      add('deep', 'light', 'look', `The back of ${room.name} is far from the windows`, `Daylight reaches in about two and a half times the height of the window, here ${len(top * 2.5)}. The far end is ${len(far)} away, so plan lamps there.`) // prettier-ignore
  }

  /* fresh air */
  const opens = ways.filter((w) => !w.next && (w.opening.kind === 'window' ? w.opening.style !== 'full' : glass(w))),
    air = opens.reduce((n, w) => n + size(w) / 2, 0)
  if ((use === 'wet' || use === 'kitchen') && !opens.length)
    add('fan', 'air', 'look', `${room.name} has no window that opens`, 'Steam and smells need another way out. Plan a fan that blows outside.', { expert: true }) // prettier-ignore
  else if (lived && !opens.length)
    add('stale', 'air', 'look', `No window opens in ${room.name}`, 'Large fixed panes do not let air in. Make one a window that opens, or plan ventilation.', { expert: true, ...more }) // prettier-ignore
  else if (lived && air / m2 < 0.04)
    add('air', 'air', 'look', `Little fresh air in ${room.name}`, `About ${air.toFixed(1)} m² can be opened, if half of each window opens. A common rule of thumb is a twenty-fifth of the floor, here ${(m2 / 25).toFixed(1)} m².`, more) // prettier-ignore
  if (/cafe|restaurant/.test(category) && use === 'eating' && m2 > 30)
    add('crowd', 'air', 'look', `Many people in ${room.name}`, 'Windows alone are rarely enough for a full room and a kitchen. Ask an engineer about ventilation and heating.', { expert: true }) // prettier-ignore

  /* use of space */
  const taken = solid.reduce((n, o) => n + spaceOf(o), 0) / m2
  if (taken > 0.5)
    add('full', 'use', 'look', `${room.name} is very full`, `Furniture takes ${Math.round(taken * 100)}% of the floor. Up to about 40% still feels easy to walk in.`) // prettier-ignore
  else if (here.length && taken < 0.07 && m2 > 20 && use !== 'hall')
    add('empty', 'use', 'look', `A lot of ${room.name} is not used`, `Furniture takes ${Math.round(taken * 100)}% of ${m2.toFixed(0)} m². There is space for another corner to sit, work or store things.`) // prettier-ignore
  if (use !== 'hall' && long / short > 3 && short < 3)
    add('long', 'use', 'look', `${room.name} is long and narrow`, `It is ${len(long)} by ${len(short)}. Furniture along one side only, or two zones one after the other, work best.`) // prettier-ignore
  if (use === 'bedroom' && m2 < 7)
    add('small', 'use', 'look', `${room.name} is small for a bedroom`, `It has ${m2.toFixed(1)} m². About 7 m² is often the least for one person.`, { expert: true }) // prettier-ignore
  if (room.height < 2.3)
    add('ceiling', 'use', 'look', `The ceiling of ${room.name} is low`, `It is ${len(room.height)} high. Rooms that people live in are usually ${len(2.4)} or more.`, { expert: true }) // prettier-ignore
}
