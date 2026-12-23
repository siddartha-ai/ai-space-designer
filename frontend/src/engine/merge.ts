// Puts the work of two people together. Both started from `base`: whatever only one of them changed is kept,
// and where both changed the same thing, `mine` wins and the clash is named.
import type { Budget } from './budget'
import { settle } from './plan'
import {
  KINDS,
  PLAIN_LAMP,
  PLAIN_TRIM,
  type Opening,
  type Partition,
  type Room,
  type Scene,
  type SceneObject,
  type Stairs,
  type Surface,
} from './scene'

export interface Merged {
  scene: Scene
  /** What both of them changed. The other person's change to it is lost. */
  clashes: string[]
}
type Item = { id: string }
type Json = unknown

export function same(a: Json, b: Json): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const x = Object.keys(a),
    y = Object.keys(b)
  return (
    x.length === y.length &&
    x.every((k) => k in b && same((a as Record<string, Json>)[k], (b as Record<string, Json>)[k]))
  )
}

/* The server writes out what the editor leaves out, so the same thing can look different. See scene.py. */
const surface = (s: Surface) => ({ ...s, rough: s.rough ?? null, polish: s.polish ?? 0, scale: s.scale ?? 1 })
const FULL = {
  rooms: (r: Room) => ({
    ...r,
    floor: surface(r.floor),
    walls: surface(r.walls),
    ceiling: surface(r.ceiling),
    own_walls: Object.fromEntries(Object.entries(r.own_walls ?? {}).map(([k, s]) => [k, surface(s)])),
    trim: { beam: null, cove: false, downlights: false, ...(r.trim ?? PLAIN_TRIM) },
  }),
  partitions: (p: Partition) => p,
  openings: (o: Opening) => ({ ...o, style: o.style ?? 'standard', frame: o.frame ?? null, bar: o.bar ?? null }),
  stairs: (s: Stairs) => s,
  objects: (o: SceneObject) => ({
    ...o,
    scale: o.scale ?? [1, 1, 1],
    rough: o.rough ?? null,
    polish: o.polish ?? 0,
    lamp: o.lamp ? { ...PLAIN_LAMP, ...o.lamp } : null,
    locked: o.locked ?? false,
  }),
}
const light = (s: Scene) => ({ sun: 1, ambient: 1, turn: null, height: null, ...s.lighting })
type ListName = keyof typeof FULL

/** Fields that only make sense together */
const TOGETHER: Record<ListName, string[]> = {
  rooms: ['points', 'x', 'z', 'level'],
  partitions: ['room_id', 'a', 'b'],
  openings: ['host', 'wall', 'offset', 'width', 'height', 'sill'],
  stairs: ['room_id', 'x', 'z', 'rotation', 'shape', 'width'],
  objects: ['room_id', 'x', 'z'],
}

/** Merges one thing, field by field. */
function fields<T extends object>(base: T, mine: T, theirs: T, together: string[], clash: () => void): T {
  const out = { ...theirs } as Record<string, Json>,
    [b, m, t] = [base, mine, theirs] as Record<string, Json>[]
  const pick = (keys: string[]) => {
    if (keys.every((k) => same(m[k], b[k]))) return
    if (!keys.every((k) => same(t[k], b[k]) || same(t[k], m[k]))) clash()
    for (const k of keys) out[k] = m[k]
  }
  pick(together)
  for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) if (!together.includes(k)) pick([k])
  return out as T
}

/**
 * Prepares taking over what somebody else changed, and returns a function that does it to a design.
 * It gives null when the two cannot be put together safely: then a person has to choose.
 */
export function takeOver(base: Scene, theirs: Scene): (mine: Scene) => Merged | null {
  const full = <K extends ListName>(s: Scene, k: K) =>
    new Map((s[k] as Item[]).map((x) => [x.id, (FULL[k] as unknown as (x: Item) => Item)(x)]))
  const names = Object.keys(FULL) as ListName[],
    B = Object.fromEntries(names.map((k) => [k, full(base, k)])) as Record<ListName, Map<string, Item>>,
    T = Object.fromEntries(names.map((k) => [k, full(theirs, k)])) as Record<ListName, Map<string, Item>>

  return (mine) => {
    const clashes = new Set<string>(),
      lists = {} as Record<ListName, Item[]>
    const M = Object.fromEntries(names.map((k) => [k, full(mine, k)])) as typeof B
    const roomName = (id: string) =>
      (mine.rooms.find((r) => r.id === id) ?? theirs.rooms.find((r) => r.id === id))?.name

    // Rooms are tied to floors by number, so a removed floor moves the numbers of everything above it.
    const floors = [base, mine, theirs].map((s) => s.levels.length)
    if (floors[1] !== floors[0] && floors[2] !== floors[0]) return null
    if (floors[1] < floors[0] && !same([...T.rooms], [...B.rooms])) return null
    if (floors[2] < floors[0] && !same([...M.rooms], [...B.rooms])) return null

    /** Rooms in which one side changed or added something, so that they are not removed with that work in them */
    const touched = (S: typeof B) => {
      const rooms = new Set<string>()
      for (const k of ['partitions', 'stairs', 'objects'] as const)
        for (const [id, x] of S[k])
          if (!same(x, B[k].get(id) as Json)) rooms.add((x as Item & { room_id: string }).room_id)
      for (const [id, x] of S.openings)
        if (!same(x, B.openings.get(id) as Json)) {
          const { host } = x as Opening
          rooms.add((S.partitions.get(host) as Partition | undefined)?.room_id ?? host)
        }
      return rooms
    }
    const byMe = touched(M),
      byThem = touched(T)
    const label = (k: ListName, x: Item) => {
      if (k === 'rooms') return (x as Room).name
      if (k === 'objects') return KINDS[(x as SceneObject).kind]?.name ?? 'Furniture'
      if (k === 'stairs') return 'Stairs'
      if (k === 'partitions') return 'A wall inside a room'
      const o = x as Opening,
        where = roomName(o.host)
      return `A ${o.kind}${where ? ` in ${where}` : ''}`
    }
    for (const k of names) {
      const out: Item[] = []
      const add = (id: string) => {
        const b = B[k].get(id),
          m = M[k].get(id),
          t = T[k].get(id)
        if (m && t)
          out.push(b ? fields(b, m, t, TOGETHER[k], () => clashes.add(label(k, m))) : m) // the same new thing twice
        else if (!b) out.push((m ?? t)!)
        // one of them removed it: that counts, unless the other one worked on it
        else if (t && (!same(t, b) || (k === 'rooms' && byThem.has(id)))) out.push(t)
        else if (m && (!same(m, b) || (k === 'rooms' && byMe.has(id)))) out.push(m)
      }
      for (const id of T[k].keys()) add(id)
      for (const id of M[k].keys()) if (!T[k].has(id)) add(id)
      lists[k] = out
    }
    let scene = {
      ...theirs,
      units: same(mine.units, base.units) ? theirs.units : mine.units,
      levels: floors[1] !== floors[0] || !same(mine.levels, base.levels) ? mine.levels : theirs.levels,
      lighting: fields(light(base), light(mine), light(theirs), ['turn', 'height'], () => clashes.add('The light')),
      ...lists,
    } as unknown as Scene

    // Everything has to be somewhere: things go when their room or wall is gone.
    const rooms = new Map(scene.rooms.map((r) => [r.id, r]))
    if (scene.rooms.some((r) => r.level >= scene.levels.length)) return null
    const partitions = scene.partitions.filter((p) => rooms.has(p.room_id)),
      parts = new Set(partitions.map((p) => p.id))
    scene = {
      ...scene,
      rooms: scene.rooms.map((r) => ({
        ...r,
        own_walls: Object.fromEntries(Object.entries(r.own_walls ?? {}).filter(([i]) => Number(i) < r.points.length)),
      })),
      partitions,
      stairs: scene.stairs.filter((s) => rooms.has(s.room_id)),
      objects: scene.objects.filter((o) => rooms.has(o.room_id)),
      openings: scene.openings.filter((o) => parts.has(o.host) || o.wall < (rooms.get(o.host)?.points.length ?? 0)),
    }
    // A room that one made smaller may hold a chair that the other moved.
    const shape = (S: typeof B, id: string) => {
      const r = S.rooms.get(id) as Room | undefined
      return r && { points: r.points, height: r.height }
    }
    const reshaped = [...rooms.keys()].filter((id) => {
      const b = shape(B, id)
      return (!same(shape(M, id), b) && byThem.has(id)) || (!same(shape(T, id), b) && byMe.has(id))
    })
    return { scene: settle(scene, reshaped), clashes: [...clashes] }
  }
}

/** The same for the prices. Nobody has to choose here: the last one to type a price wins, for that price only. */
export function mergeBudget(base: Budget, mine: Budget, theirs: Budget): Budget {
  const nothing = () => {},
    lines: Budget['lines'] = {}
  for (const k of new Set([...Object.keys(mine.lines), ...Object.keys(theirs.lines)])) {
    const line = (b: Budget) => ({ price: null, quantity: null, ...b.lines[k] })
    lines[k] = fields(line(base), line(mine), line(theirs), [], nothing)
  }
  const find = (b: Budget, id: string) => b.extras.find((x) => x.id === id)
  const extras = [...theirs.extras, ...mine.extras.filter((x) => !find(theirs, x.id))].flatMap(({ id }) => {
    const b = find(base, id),
      m = find(mine, id),
      t = find(theirs, id)
    if (m && t) return [b ? fields(b, m, t, [], nothing) : m]
    const left = (m ?? t)!
    return b && same(left, b) ? [] : [left]
  })
  return { ...fields(base, mine, theirs, [], nothing), lines, extras }
}
