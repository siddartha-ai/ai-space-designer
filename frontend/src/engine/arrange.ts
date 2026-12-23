// Places a list of furniture in a room the way a person would: the bed or sofa on the best wall, tables in rows, a rug
// under them, pictures above. Sizes come from the real room, so what does not fit is left out and reported.
import { boundsOf, edges, holesIn, overlap, stairOutline, type Edge } from './geometry'
import { doorways, fitsIn, footprint } from './plan'
import { hangs, KINDS, newId, offFloor, sizeOf, type Kind, type Point, type Scene, type SceneObject } from './scene'

/** Where something stands, seen by somebody who looks at the main wall */
export type Spot = 'back' | 'left' | 'right' | 'front' | 'centre'
export const SPOTS: Spot[] = ['back', 'left', 'right', 'front', 'centre']
export interface Wish {
  kind: Kind
  /** How many. For tables, 0 means as many as fit; for chairs and hanging lamps, what those tables need. */
  count: number
  spot?: Spot
  color?: string
}
const BED = /bed$/,
  NIGHT = /^(nightstand|drawerside|pinenight|floatnight|bedsideset)$/,
  SOFA = /^(sofa|velvetsofa|leathersofa|chesterfield|cornersofa|loveseat)$/,
  EASY = /^(armchair|leatherarmchair|buttonchair|loungechair|swivelchair)$/,
  LOW = /^(coffeetable|marblecoffee|roundcoffee|pouf|ottoman)$/,
  BARE = /^(diningtable|smalldining|roundtable|walnutround)$/,
  SET = /^(cafeset|dining)$/,
  SEAT = /^(chair|woodchair|shellchair|velvetchair)$/,
  STOOL = /^(stool|roundstool|metalstool)$/,
  ONTOP = /^(tablelamp|globelamp|turnlamp|lantern)$/,
  SCREEN = /^(tv|tvbench)$/,
  DRAPE = /^(curtain|sheer)$/,
  ART = /art$|^(frames|clock|mirror|roundmirror)$/,
  FLAME = /^(lamp|readinglamp)$/
const round = (v: number) => +v.toFixed(3)

export function arrange(
  s: Scene,
  roomId: string,
  wishes: Wish[],
  { clear = false, variant = 0 }: { clear?: boolean; variant?: number } = {},
): { scene: Scene; left: Kind[]; main: number } {
  const room = s.rooms.find((r) => r.id === roomId)!,
    walls = edges(room.points),
    b = boundsOf(room.points)
  if (clear) s = { ...s, objects: s.objects.filter((o) => o.room_id !== roomId || o.locked) }
  const old = s.objects.filter((o) => o.room_id === roomId),
    put: SceneObject[] = [],
    left: Kind[] = [],
    ways = doorways(s, room),
    stairs = s.stairs
      .filter((x) => x.room_id === roomId)
      .map((x) => stairOutline(s, x).map(([px, pz]): Point => [px - room.x, pz - room.z])),
    holes = walls.map((_, i) => holesIn(s, room, i))
  const solid = (o: SceneObject) => !offFloor(o.kind) && o.y < 0.1

  /* ---------- the walls ---------- */
  const score = (e: Edge, i: number) =>
    e.length -
    holes[i].reduce((n, h) => n + (h.opening.kind === 'window' ? (h.to - h.from) * 0.25 : 1.6 + (h.to - h.from)), 0)
  const order = walls.map((e, i) => ({ i, v: score(e, i) })).sort((p, q) => q.v - p.v),
    good = order.filter((w) => walls[w.i].length > 0.55 * walls[order[0].i].length),
    main = good[variant % good.length].i,
    m = walls[main]
  const towards = (x: number, z: number) =>
    walls.reduce(
      (best, e, i) => {
        const v = (e.out[0] * x + e.out[1] * z) * 10 + e.length * 0.1
        return v > best.v ? { i, v } : best
      },
      { i: 0, v: -Infinity },
    ).i
  const side: Record<Exclude<Spot, 'centre'>, number> = {
    back: main,
    front: towards(-m.out[0], -m.out[1]),
    right: towards(m.dir[0], m.dir[1]),
    left: towards(-m.dir[0], -m.dir[1]),
  }
  const inward = (i: number) => (((Math.atan2(-walls[i].out[0], -walls[i].out[1]) * 180) / Math.PI) % 360) + 0

  /* ---------- trying and placing ---------- */
  const make = (w: Pick<Wish, 'kind' | 'color'>, x: number, z: number, rotation = 0, y = 0): SceneObject => ({
    id: newId('o'),
    kind: w.kind,
    room_id: roomId,
    x: round(x),
    y: round(y),
    z: round(z),
    rotation: (Math.round(rotation * 10) / 10 + 720) % 360,
    color: w.color && KINDS[w.kind].tint ? w.color : null,
  })
  /** What curtains take of a wall with windows */
  const drape = wishes.find((w) => DRAPE.test(w.kind) && w.count > 0),
    folds = (i: number) => (drape && holes[i].some((h) => h.opening.kind === 'window') ? KINDS[drape.kind].d + 0.04 : 0)
  /** `depth` is from the wall to its middle, `t` along the wall. */
  const byWall = (w: Pick<Wish, 'kind' | 'color'>, i: number, t: number, depth?: number, y = 0, turn = 0) => {
    const e = walls[i],
      n = depth ?? (hangs(w.kind) ? 0 : KINDS[w.kind].d / 2 + 0.01 + folds(i))
    return make(w, e.a[0] + e.dir[0] * t - e.out[0] * n, e.a[1] + e.dir[1] * t - e.out[1] * n, inward(i) + turn, y)
  }
  const grown = (o: SceneObject, by: number): Point[] => {
    const f = footprint(o),
      cx = (f[0][0] + f[2][0]) / 2,
      cz = (f[0][1] + f[2][1]) / 2,
      { w, d } = sizeOf(o),
      a = (o.rotation * Math.PI) / 180,
      hw = w / 2 + by,
      hd = d / 2 + by
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([x, z]) => [cx + x * Math.cos(a) + z * Math.sin(a), cz - x * Math.sin(a) + z * Math.cos(a)])
  }
  const free = (o: SceneObject, gap = 0.02, besides: SceneObject[] = []) => {
    if (!fitsIn(room.points, o)) return false
    const f = grown(o, gap)
    return (
      ![...old, ...put].some((q) => solid(q) && !besides.includes(q) && overlap(f, footprint(q))) &&
      ![...ways, ...stairs].some((q) => overlap(footprint(o), q))
    )
  }
  const keep = (o: SceneObject | null | undefined, kind?: Kind) => {
    if (o) put.push(o)
    else if (kind) left.push(kind)
    return o ?? null
  }
  /** A window or door behind it that it would cover */
  const covers = (kind: Kind, i: number, t: number, from: number, to: number) =>
    holes[i].some(
      (h) =>
        t + KINDS[kind].w / 2 > h.from + 0.05 &&
        t - KINDS[kind].w / 2 < h.to - 0.05 &&
        to > h.bottom + 0.05 &&
        from < h.top,
    )
  /** The place along a wall that is nearest to `want` and free. */
  const along = (w: Pick<Wish, 'kind' | 'color'>, i: number, want: number, gap = 0.05, strict = true) => {
    const e = walls[i],
      half = KINDS[w.kind].w / 2 + 0.02
    if (e.length < half * 2) return null
    const at = Math.min(e.length - half, Math.max(half, want))
    for (let k = 0; k < e.length; k += 0.1)
      for (const t of k ? [at - k, at + k] : [at]) {
        if (t < half - 1e-6 || t > e.length - half + 1e-6) continue
        if (strict && covers(w.kind, i, t, 0, KINDS[w.kind].h)) continue
        const o = byWall(w, i, t)
        if (free(o, gap)) return o
      }
    return null
  }
  /** Against the wall that was asked for, or the next best one. */
  const against = (w: Wish, want = 0.5, first: Spot[] = []) => {
    const asked = w.spot && w.spot !== 'centre' ? [w.spot] : [],
      list = [...new Set([...asked, ...first].map((x) => side[x as 'back']).concat(order.map((x) => x.i)))]
    for (const strict of [true, false])
      for (const i of list) {
        const o = along(w, i, walls[i].length * want, 0.05, strict)
        if (o) return o
      }
    return null
  }
  /** Anywhere on the floor, close to a point. */
  const nearTo = (w: Pick<Wish, 'kind' | 'color'>, p: Point, turn = 0, gap = 0.1) => {
    const tries: Point[] = []
    for (let x = b.x0 + 0.15; x < b.x1; x += 0.2) for (let z = b.z0 + 0.15; z < b.z1; z += 0.2) tries.push([x, z])
    tries.sort((q, r) => Math.hypot(q[0] - p[0], q[1] - p[1]) - Math.hypot(r[0] - p[0], r[1] - p[1]))
    for (const [x, z] of tries) {
      const o = make(w, x, z, turn)
      if (free(o, gap)) return o
    }
    return null
  }
  const corner = (w: Wish) => {
    const { w: kw, d } = KINDS[w.kind],
      r = Math.max(kw, d) / 2 + 0.08
    const all = walls.map((e, i) => {
      const j = (i + walls.length - 1) % walls.length,
        f = walls[j],
        [p, q] = [r + folds(i), r + folds(j)]
      return { i, x: e.a[0] - e.out[0] * p - f.out[0] * q, z: e.a[1] - e.out[1] * p - f.out[1] * q }
    })
    // the corners beside the main wall first
    all.sort((p, q) => Math.min(Math.abs(p.i - main), 2) - Math.min(Math.abs(q.i - main), 2))
    for (const c of all) {
      const o = make(w, c.x, c.z, inward(main))
      if (free(o, 0.03)) return o
    }
    return null
  }
  const facing = (from: SceneObject | Point, to: SceneObject | Point) => {
    const [ax, az] = Array.isArray(from) ? from : [from.x, from.z],
      [cx, cz] = Array.isArray(to) ? to : [to.x, to.z]
    return (Math.atan2(cx - ax, cz - az) * 180) / Math.PI
  }
  /** A point beside (u) and in front of (v) something that stands at a wall */
  const from = (o: SceneObject, u: number, v: number): Point => {
    const a = (o.rotation * Math.PI) / 180
    return [o.x + u * Math.cos(a) + v * Math.sin(a), o.z - u * Math.sin(a) + v * Math.cos(a)]
  }

  /* ---------- in order of size and importance ---------- */
  const todo = wishes.filter((w) => w.count >= 0).map((w) => ({ ...w }))
  const take = (what: RegExp) => {
      const out: Wish[] = []
      for (const w of todo) if (what.test(w.kind)) for (; w.count > 0; w.count--) out.push({ ...w, count: 1 })
      return out
    },
    placed = (what: RegExp) => [...old, ...put].filter((o) => what.test(o.kind))

  // a counter stands free of the wall when there is space to work behind it
  for (const w of take(/^counter$/)) {
    const i = side[w.spot && w.spot !== 'centre' ? w.spot : 'back'],
      deep = Math.min(b.x1 - b.x0, b.z1 - b.z0) > 4.5,
      e = walls[i]
    let o: SceneObject | null = null
    if (deep)
      for (const t of [e.length * 0.5, 2.1, e.length - 2.1]) {
        const c = byWall(w, i, t, 1.15 + KINDS.counter.d / 2)
        if (!o && free(c, 0.5)) o = c
      }
    keep(o ?? against(w), w.kind)
  }
  for (const w of take(BED)) {
    const o = keep(against(w, 0.5, ['back']), w.kind)
    if (!o) continue
    const { w: bw, d: bd } = sizeOf(o),
      foot = take(/^bench$/).slice(0, 1)
    for (const k of [-1, 1]) {
      const n = todo.find((x) => NIGHT.test(x.kind) && x.count > 0)
      if (!n) break
      n.count--
      const u = k * (bw / 2 + KINDS[n.kind].w / 2 + 0.06),
        hung = hangs(n.kind),
        [x, z] = from(o, u, hung ? -bd / 2 - 0.01 : KINDS[n.kind].d / 2 - bd / 2),
        c = make(n, x, z, o.rotation, hung ? 0.45 : 0)
      if (hung ? fitsIn(room.points, c) : free(c, 0)) put.push(c)
      else left.push(n.kind)
    }
    for (const f of foot) {
      const c = make(f, ...from(o, 0, bd / 2 + 0.35), o.rotation)
      keep(free(c, 0.05) ? c : null, f.kind)
    }
  }
  for (const w of take(SOFA)) {
    const second = placed(SOFA)[0]
    // a second sofa looks at the first when there is space
    const c = second && make(w, ...from(second, 0, 2.9), second.rotation + 180)
    keep(c && free(c, 0.3) ? c : against(w, 0.5, placed(BED).length ? ['front', 'left', 'right'] : ['back']), w.kind)
  }
  const sofa = placed(SOFA)[0],
    bed = placed(BED)[0]
  for (const w of take(SCREEN)) {
    const look = sofa ?? bed
    const i = look ? walls.findIndex((_, k) => Math.abs(((inward(k) - look.rotation + 540) % 360) - 180) > 170) : -1
    let o: SceneObject | null = null
    if (look && i >= 0 && w.spot === undefined) {
      const e = walls[i]
      o = along(w, i, (look.x - e.a[0]) * e.dir[0] + (look.z - e.a[1]) * e.dir[1])
    }
    keep(o ?? against(w, 0.5, ['front']), w.kind)
  }
  for (const w of take(LOW)) {
    const o = sofa ?? placed(EASY)[0],
      mid = o && from(o, 0, sizeOf(o).d / 2 + 0.42 + KINDS[w.kind].d / 2),
      c = mid && make(w, ...mid, o.rotation)
    keep(c && free(c, 0.05) ? c : nearTo(w, mid ?? [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]), w.kind)
  }
  const low = placed(LOW)[0]
  let easy = 0
  for (const w of take(EASY)) {
    const k = easy++ % 2 ? 1 : -1
    let c: SceneObject | null = null
    if (sofa) {
      const reach = (low ? sizeOf(low).w / 2 : 0.4) + 0.95
      for (const v of [1.35, 1.7, 1])
        for (const j of [k, -k]) {
          const p = from(sofa, j * reach, v),
            o = make(w, ...p, sofa.rotation - j * 75)
          if (!c && free(o, 0.05)) c = o
        }
    }
    if (!c) {
      const at = corner(w),
        o = at && { ...at, rotation: round((facing(at, [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]) + 360) % 360) }
      c = o && free(o, 0.02) ? o : at
    }
    keep(c ?? nearTo(w, [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]), w.kind)
  }
  for (const w of take(/^(desk|desktable)$/)) keep(against(w, 0.5, bed ? ['front', 'right', 'left'] : ['back']), w.kind)

  tables()
  function tables() {
    const list = todo.filter((w) => SET.test(w.kind) || BARE.test(w.kind)),
      enough = todo.some((w) => SEAT.test(w.kind) && w.count === 0),
      seats = todo.filter((w) => SEAT.test(w.kind))
    if (enough) for (const w of seats) w.count = 999
    const wanted = list.reduce((n, w) => n + w.count, 0)
    for (const w of list) {
      const many = w.count || 60,
        bare = BARE.test(w.kind),
        room4 = bare && seats.length ? 0.55 : 0,
        { w: kw, d: kd } = KINDS[w.kind],
        across = Math.abs(m.dir[0]) > 0.7,
        L = across ? b.x1 - b.x0 : b.z1 - b.z0,
        W = across ? b.z1 - b.z0 : b.x1 - b.x0,
        cellX = kw + 2 * room4 + 0.65,
        cellZ = kd + 2 * room4 + 0.75
      const spots: SceneObject[] = [],
        nx = Math.max(1, Math.floor((L - 0.3) / cellX)),
        nz = Math.max(1, Math.floor((W - 0.3) / cellZ))
      // rows that start at the main wall or, when something stands there, further into the room
      const fill = (shift: number) => {
        const out: SceneObject[] = []
        for (let j = 0; j < nz + 1; j++)
          for (let i = 0; i < nx; i++) {
            const u = b[across ? 'x0' : 'z0'] + 0.15 + ((i + 0.5) * (L - 0.3)) / nx,
              v = 0.15 + shift + (j + 0.5) * Math.max(cellZ, nz * cellZ > W - 1 ? cellZ : (W - 0.3) / nz),
              back = across ? (m.out[1] < 0 ? b.z0 + v : b.z1 - v) : m.out[0] < 0 ? b.x0 + v : b.x1 - v
            const o = make(w, across ? u : back, across ? back : u, inward(main))
            if (free(o, 0.35 + room4)) out.push(o)
          }
        return out
      }
      for (const shift of [0, 0.4, 0.8, 1.2, 1.6]) {
        const out = fill(shift)
        if (out.length > spots.length) spots.splice(0, spots.length, ...out)
      }
      if (!spots.length) {
        const o = nearTo(w, [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2], inward(main), 0.2 + room4)
        if (o) spots.push(o)
      }
      const mid: Point = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
      if (many < 3 && spots.length > many)
        spots.sort((p, q) => Math.hypot(p.x - mid[0], p.z - mid[1]) - Math.hypot(q.x - mid[0], q.z - mid[1]))
      const n = Math.min(many, spots.length),
        chosen =
          many < 3 ? spots.slice(0, n) : Array.from({ length: n }, (_, i) => spots[Math.floor((i * spots.length) / n)])
      put.push(...chosen)
      for (let i = n; i < w.count; i++) left.push(w.kind)
      w.count = 0
      if (bare && seats.length)
        for (const t of chosen) {
          const all = seats.reduce((k, x) => k + x.count, 0),
            each = enough
              ? KINDS[t.kind].w > 1.2
                ? 4
                : 2
              : Math.min(6, Math.max(2, Math.ceil(all / Math.max(1, wanted, chosen.length))))
          around(t, each, seats)
        }
    }
    if (enough) for (const w of seats) w.count = 0
  }
  function around(t: SceneObject, n: number, seats: Wish[]) {
    const { w: tw, d: td } = sizeOf(t),
      ring = Math.abs(tw - td) < 0.1
    for (let i = 0; i < n; i++) {
      const w = seats.find((x) => x.count > 0)
      if (!w) return
      const out = KINDS[w.kind].d / 2 - 0.16
      let u: number, v: number
      if (ring)
        [u, v] = [Math.sin((i / n) * 2 * Math.PI), Math.cos((i / n) * 2 * Math.PI)].map((q) => q * (tw / 2 + out))
      else if (n > 4 && i >= n - 2) [u, v] = [(i % 2 ? 1 : -1) * (tw / 2 + out), 0]
      else {
        const row = Math.ceil((n > 4 ? n - 2 : n) / 2),
          k = Math.floor(i / 2)
        ;[u, v] = [((k + 0.5) / row - 0.5) * tw * 0.92, (i % 2 ? 1 : -1) * (td / 2 + out)]
      }
      const p = from(t, u, v),
        o = make(w, ...p, facing(p, ring ? t : from(t, Math.abs(v) > 0.01 ? u : 0, 0)))
      w.count--
      if (free(o, -0.03, [t])) put.push(o)
      else left.push(w.kind)
    }
  }

  // what stands at a wall, the widest first
  const wallKind = todo
    .filter((w) => KINDS[w.kind].place === 'wall' && !DRAPE.test(w.kind))
    .sort((p, q) => KINDS[q.kind].w - KINDS[p.kind].w)
  for (const w of wallKind)
    for (; w.count > 0; w.count--) keep(against(w, 0.5, ['right', 'left', 'front', 'back']), w.kind)
  const counter = placed(/^counter$/)[0]
  let stools = 0
  const bar = take(STOOL)
  for (const w of bar) {
    const gap = Math.min(0.75, 2.6 / Math.max(1, bar.length)),
      c =
        counter &&
        make(w, ...from(counter, (stools++ - (bar.length - 1) / 2) * gap, 0.375 + 0.42), counter.rotation + 180)
    keep(c && free(c, 0) ? c : counter ? null : nearTo(w, [b.x0, b.z0]), w.kind)
  }
  for (const w of take(FLAME)) {
    const o = sofa ?? placed(EASY)[0] ?? bed
    let c: SceneObject | null = null
    if (o)
      for (const k of [1, -1]) {
        const { w: ow, d: od } = sizeOf(o),
          at = make(w, ...from(o, k * (ow / 2 + 0.45), 0.32 - od / 2), o.rotation)
        if (!c && free(at, 0.02)) c = at
      }
    keep(c ?? corner(w) ?? nearTo(w, [b.x0, b.z0]), w.kind)
  }
  const TOPS =
    /^(nightstand|drawerside|pinenight|desktable|console|dresser|wooddresser|sideboard|weavesideboard|sidetable|marbleside)$/
  for (const w of take(ONTOP)) {
    const top = [...old, ...put]
      .filter(
        (o) => TOPS.test(o.kind) && ![...old, ...put].some((q) => q.y > 0.2 && Math.hypot(q.x - o.x, q.z - o.z) < 0.25),
      )
      .sort((p, q) => Number(NIGHT.test(q.kind)) - Number(NIGHT.test(p.kind)))[0]
    if (top) put.push(make(w, top.x, top.z, top.rotation, sizeOf(top).h))
    else keep(null, w.kind)
  }
  for (const w of take(/^(plant|whitepot|basket)$/)) keep(corner(w) ?? against({ ...w, spot: w.spot }, 0.05), w.kind)
  for (const w of todo.filter((x) => KINDS[x.kind].place === 'floor'))
    for (; w.count > 0; w.count--) {
      const spot = w.spot && w.spot !== 'centre' ? walls[side[w.spot]] : null
      const p: Point = spot
        ? [(spot.a[0] + spot.b[0]) / 2, (spot.a[1] + spot.b[1]) / 2]
        : [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
      keep(nearTo(w, p, inward(main)), w.kind)
    }

  // rugs lie under the first big thing that has none
  for (const w of todo.filter((x) => KINDS[x.kind].place === 'flat'))
    for (; w.count > 0; w.count--) {
      const table = put.find((o) => BARE.test(o.kind) || SET.test(o.kind)),
        long = KINDS[w.kind].d > KINDS[w.kind].w ? 90 : 0
      const [p, turn]: [Point, number] = bed
        ? [from(bed, 0, sizeOf(bed).d / 2 - 0.35), bed.rotation + long]
        : sofa
          ? [low ? [low.x, low.z] : from(sofa, 0, 1.3), sofa.rotation + long]
          : table
            ? [[table.x, table.z], table.rotation + long]
            : [[(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2], inward(main)]
      const o = make(w, ...p, turn),
        f = boundsOf(footprint(o))
      o.x = round(o.x + Math.max(0, b.x0 - f.x0 + 0.05) - Math.max(0, f.x1 - b.x1 + 0.05))
      o.z = round(o.z + Math.max(0, b.z0 - f.z0 + 0.05) - Math.max(0, f.z1 - b.z1 + 0.05))
      const there = [...old, ...put].some((q) => KINDS[q.kind].place === 'flat' && overlap(footprint(q), footprint(o)))
      keep(fitsIn(room.points, o) && !there ? o : null, w.kind)
    }

  /* ---------- on the walls ---------- */
  for (const w of todo.filter((x) => DRAPE.test(x.kind) && x.count > 0)) {
    const half = KINDS[w.kind].w / 2
    let n = 0
    walls.forEach((e, i) => {
      if (e.length <= half * 2 || old.some((q) => DRAPE.test(q.kind))) return
      const hung: [number, number][] = holes[i]
        .filter((h) => h.opening.kind === 'window')
        .flatMap((h) => [h.from - half * 0.45, h.to + half * 0.45])
        .map((t) => Math.min(e.length - half, Math.max(half, t)))
        .sort((p, q) => p - q)
        .map((t) => [t - half, t + half])
      // between two windows that are close, curtains meet in the middle, or one serves both
      for (let k = 1; k < hung.length; k++) {
        const [p, q] = [hung[k - 1], hung[k]]
        if (p[1] <= q[0]) continue
        const mid = (p[1] + q[0]) / 2
        if (mid - p[0] < half * 0.7 || q[1] - mid < half * 0.7) {
          hung.splice(k - 1, 2, [mid - half, mid + half])
          k--
        } else {
          p[1] = mid - 0.01
          q[0] = mid + 0.01
        }
      }
      for (const [from, to] of hung) {
        const o = byWall(w, i, (from + to) / 2, KINDS[w.kind].d / 2 + 0.03),
          part = round((to - from) / (half * 2))
        const cloth: SceneObject = part < 0.999 ? { ...o, scale: [part, 1, 1] } : o
        if (ways.some((q) => overlap(footprint(cloth), q))) continue
        put.push(cloth)
        n++
      }
    })
    if (!n) left.push(w.kind)
    w.count = 0
  }
  const onWall = (o: SceneObject, i: number, t: number) => {
    const e = walls[i],
      { w, h } = sizeOf(o)
    return (
      t - w / 2 > 0.03 &&
      t + w / 2 < e.length - 0.03 &&
      o.y + h / 2 < room.height - 0.02 &&
      !covers(o.kind, i, t, o.y - h / 2, o.y + h / 2) &&
      ![...old, ...put].some((q) => {
        const k = sizeOf(q),
          bottom = hangs(q.kind) ? q.y - k.h / 2 : q.y,
          gap = Math.hypot(q.x - o.x, q.z - o.z)
        if (KINDS[q.kind].place === 'ceiling' || KINDS[q.kind].place === 'flat') return false
        if (bottom + k.h < o.y - h / 2 || bottom > o.y + h / 2) return false
        const f = boundsOf(footprint(q)),
          g = boundsOf(footprint(o))
        return gap < 4 && f.x0 < g.x1 + 0.06 && g.x0 < f.x1 + 0.06 && f.z0 < g.z1 + 0.06 && g.z0 < f.z1 + 0.06
      })
    )
  }
  const pictures = todo.filter((x) => hangs(x.kind)).sort((p, q) => KINDS[q.kind].w - KINDS[p.kind].w)
  for (const w of pictures) {
    const n = w.count
    for (let k = 0; k < n; k++) {
      const { h } = KINDS[w.kind],
        big = h > 2,
        y = big ? h / 2 : w.kind === 'walllamp' ? 1.5 : ART.test(w.kind) ? 1.7 : 1.45
      const wanted = w.spot && w.spot !== 'centre' ? [side[w.spot]] : [],
        list = [...new Set([...wanted, side.back, side.left, side.right, side.front, ...order.map((x) => x.i)])]
      let best: SceneObject | null = null
      // a mirror belongs above drawers
      const under = /mirror$/.test(w.kind) && put.find((o) => /dresser|sideboard|console/.test(o.kind))
      if (under)
        walls.forEach((e, i) => {
          const t = (under.x - e.a[0]) * e.dir[0] + (under.z - e.a[1]) * e.dir[1],
            o = byWall(w, i, t, undefined, y)
          if (!best && Math.hypot(o.x - under.x, o.z - under.z) < sizeOf(under).d && onWall(o, i, t)) best = o
        })
      for (const i of best ? [] : list) {
        const e = walls[i],
          // several of the same kind hang side by side around the middle
          step = KINDS[w.kind].w + (w.kind === 'walllamp' ? 1.9 : 0.3),
          mid = e.length / 2 + (k - (n - 1) / 2) * step
        for (const lift of big ? [0] : [0, 0.25])
          for (let q = 0; q < e.length / 2 && !best; q += 0.15)
            for (const t of q ? [mid - q, mid + q] : [mid]) {
              const o = byWall(w, i, t, undefined, y + lift)
              if (!best && onWall(o, i, t)) best = o
            }
        if (best) break
      }
      keep(best, w.kind)
    }
  }

  /* ---------- on the ceiling ---------- */
  for (const w of todo.filter((x) => KINDS[x.kind].place === 'ceiling')) {
    const tops = put.filter((o) => SET.test(o.kind) || BARE.test(o.kind)),
      under = [...(tops.length ? tops : [counter, low ?? sofa, bed].filter((o): o is SceneObject => !!o))]
    const drop = KINDS[w.kind].h > 0.3 && w.kind !== 'tracklight',
      // one above each table when no number is given
      n = w.count || tops.length
    if (drop && under.length)
      for (let k = 0; k < n; k++) {
        const o = under[Math.floor((k * under.length) / Math.max(n, 1)) % under.length],
          c = make(w, o.x, o.z, o.rotation)
        keep(k < under.length ? c : null, w.kind)
      }
    else {
      const L = b.x1 - b.x0,
        W = b.z1 - b.z0,
        nx = Math.max(1, Math.round(Math.sqrt((n * L) / W))),
        nz = Math.max(1, Math.ceil(n / nx))
      for (let k = 0; k < n; k++) {
        const c = make(
          w,
          b.x0 + (((k % nx) + 0.5) * L) / nx,
          b.z0 + ((Math.floor(k / nx) + 0.5) * W) / nz,
          L >= W ? 0 : 90,
        )
        keep(fitsIn(room.points, c) ? c : null, w.kind)
      }
    }
    w.count = 0
  }
  return { scene: { ...s, objects: [...s.objects, ...put] }, left, main }
}
