// What was seen in a reference picture, and how that becomes a design for the real room. The picture itself is never
// used as a background or a texture: only the list below, which holds things that this program can build.
import { arrange, SPOTS, type Spot, type Wish } from './arrange'
import { carryOutAll, type Command, type Part } from './commands'
import { LIBRARY, samples, type Place } from './library'
import { isDark, KINDS, PLAIN_TRIM, TIMES, type Kind, type Scene, type Time } from './scene'

export const SURE = ['sure', 'likely', 'guess'] as const
export type Sure = (typeof SURE)[number]
export const SURE_NAMES: Record<Sure, string> = { sure: 'Clear', likely: 'Likely', guess: 'Guess' }
export interface SeenFinish {
  /** What the picture shows, in words */
  text: string
  /** The nearest finish that we have */
  sample: string
  color?: string | null
  sure: Sure
}
export interface SeenThing {
  text: string
  /** The nearest piece that we have. Null: nothing like it. */
  kind: Kind | null
  count: number
  spot?: Spot | null
  color?: string | null
  sure: Sure
}
export interface Reading {
  space: string
  style: string
  style_sure: Sure
  palette: string[]
  floor?: SeenFinish | null
  walls?: SeenFinish | null
  /** One wall that differs from the others */
  accent?: SeenFinish | null
  ceiling?: SeenFinish | null
  cove?: boolean | null
  downlights?: boolean | null
  light?: { text: string; preset: Time; sure: Sure } | null
  furniture: SeenThing[]
  /** What could not be made out */
  unclear: string[]
}

/* ---------- checking ---------- */
const text = (v: unknown, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max,
  hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v),
  sure = (v: unknown) => SURE.includes(v as Sure)
/** Reads what an AI saw. Parts that do not hold up are left out; when nothing is left it throws. */
export function readReading(raw: unknown): Reading {
  const r = raw as Partial<Reading> | null
  if (typeof r !== 'object' || r === null) throw new Error('no reading')
  const finish = (f: unknown, place: Place): SeenFinish | null => {
    const x = f as SeenFinish | null
    if (!x || !text(x.text) || !sure(x.sure) || !samples(place).some((s) => s.name === x.sample)) return null
    return { text: x.text, sample: x.sample, color: hex(x.color) ? x.color : null, sure: x.sure }
  }
  const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : [])
  const out: Reading = {
    space: text(r.space, 80) ? r.space! : 'Interior',
    style: text(r.style) ? r.style! : '',
    style_sure: sure(r.style_sure) ? r.style_sure! : 'guess',
    palette: list<string>(r.palette).filter(hex).slice(0, 8),
    floor: finish(r.floor, 'floor'),
    walls: finish(r.walls, 'wall'),
    accent: finish(r.accent, 'wall'),
    ceiling: finish(r.ceiling, 'ceiling'),
    cove: typeof r.cove === 'boolean' ? r.cove : null,
    downlights: typeof r.downlights === 'boolean' ? r.downlights : null,
    light:
      r.light && text(r.light.text) && Object.hasOwn(TIMES, r.light.preset) && sure(r.light.sure)
        ? { text: r.light.text, preset: r.light.preset, sure: r.light.sure }
        : null,
    furniture: list<SeenThing>(r.furniture)
      .filter((f) => f && text(f.text) && sure(f.sure) && Number.isInteger(f.count) && f.count > 0)
      .slice(0, 40)
      .map((f) => ({
        text: f.text,
        kind: typeof f.kind === 'string' && Object.hasOwn(KINDS, f.kind) ? f.kind : null,
        count: Math.min(30, f.count),
        spot: SPOTS.includes(f.spot as Spot) ? f.spot : null,
        color: hex(f.color) ? f.color : null,
        sure: f.sure,
      })),
    unclear: list<string>(r.unclear)
      .filter((x) => text(x, 300))
      .slice(0, 10),
  }
  if (!out.floor && !out.walls && !out.ceiling && !out.light && !out.furniture.length)
    throw new Error('nothing was recognised')
  return out
}

/* ---------- from the picture to the room ---------- */
export type PartOf = 'floor' | 'walls' | 'ceiling' | 'light' | 'furniture'
export const PARTS: [PartOf, string][] = [
  ['floor', 'Floor'],
  ['walls', 'Walls'],
  ['ceiling', 'Ceiling'],
  ['light', 'Light'],
  ['furniture', 'Furniture'],
]
/** The parts that this picture says something about */
export const partsIn = (r: Reading): PartOf[] =>
  PARTS.map(([p]) => p).filter((p) =>
    p === 'furniture'
      ? r.furniture.some((f) => f.kind)
      : p === 'walls'
        ? r.walls || r.accent
        : p === 'ceiling'
          ? r.ceiling || r.cove != null || r.downlights != null
          : r[p],
  )
export interface Choice {
  parts: PartOf[]
  /** Numbers in `furniture` that are left out */
  without: number[]
  /** Take the furniture away that is in the room now */
  clear: boolean
  /** Another arrangement of the same things */
  variant: number
}
/** The design with the chosen parts of a picture, made to the size of this room. Nothing is changed in `s`. */
export function applyReading(
  s: Scene,
  room: string,
  r: Reading,
  { parts, without, clear, variant }: Choice,
): { scene: Scene; left: Kind[] } {
  const commands: Command[] = [],
    has = (p: PartOf) => parts.includes(p)
  const finish = (f: SeenFinish | null | undefined, part: Part, wall?: number) => {
    if (!f) return
    const own = LIBRARY.find((x) => x.name === f.sample)!.color
    commands.push({
      op: 'finish',
      rooms: [room],
      part,
      ...(wall === undefined ? {} : { wall }),
      sample: f.sample,
      // paint takes the very colour of the picture; stone and wood keep their own unless it is far away
      ...(f.color &&
      far(f.color, own) > (/paint|plaster/i.test(LIBRARY.find((x) => x.name === f.sample)!.shelf) ? 6 : 28)
        ? { color: f.color }
        : {}),
    })
  }
  if (has('floor')) finish(r.floor, 'floor')
  if (has('walls') && r.walls) {
    finish(r.walls, 'walls')
    // a painted band that belonged to the old walls would stay behind
    const trim = s.rooms.find((x) => x.id === room)!.trim
    if (trim?.beam || (trim && trim.skirting.height > 0.2))
      commands.push({
        op: 'trim',
        rooms: [room],
        skirting: PLAIN_TRIM.skirting.color,
        ...(trim.beam ? { beam: r.walls.color ?? LIBRARY.find((x) => x.name === r.walls!.sample)!.color } : {}),
      })
  }
  if (has('ceiling')) {
    finish(r.ceiling, 'ceiling')
    if (r.cove != null || r.downlights != null)
      commands.push({
        op: 'trim',
        rooms: [room],
        ...(r.cove != null ? { cove: r.cove } : {}),
        ...(r.downlights != null ? { downlights: r.downlights } : {}),
      })
  }
  if (has('light') && r.light) commands.push({ op: 'light', preset: r.light.preset })
  let scene = carryOutAll(s, commands).scene,
    left: Kind[] = []
  if (has('furniture')) {
    const wishes: Wish[] = r.furniture.flatMap((f, i) =>
      f.kind && !without.includes(i)
        ? [{ kind: f.kind, count: f.count, spot: f.spot ?? undefined, color: f.color ?? undefined }]
        : [],
    )
    ;({ scene, left } = arrange(scene, room, wishes, { clear, variant }))
  }
  if (has('walls') && r.accent) {
    // the special wall is the one behind the bed or sofa
    const wall = mainWall(scene, room, variant)
    const [c] = [{ op: 'finish', rooms: [room], part: 'wall', wall, sample: r.accent.sample } as Command]
    scene = carryOutAll(scene, [r.accent.color ? ({ ...c, color: r.accent.color } as Command) : c]).scene
  }
  return { scene, left }
}
/** The wall that the biggest piece stands against, or else the longest one. */
export function mainWall(s: Scene, id: string, variant: number): number {
  const room = s.rooms.find((r) => r.id === id)!,
    n = room.points.length
  const walls = room.points.map((a, i) => {
    const b = room.points[(i + 1) % n]
    return { i, a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) }
  })
  const big = s.objects
    .filter(
      (o) => o.room_id === id && KINDS[o.kind].place === 'wall' && /Beds|Seating|Storage/.test(KINDS[o.kind].group),
    )
    .sort((p, q) => KINDS[q.kind].w * KINDS[q.kind].d - KINDS[p.kind].w * KINDS[p.kind].d)[0]
  if (!big) return walls.sort((p, q) => q.length - p.length)[variant % Math.min(2, n)].i
  const off = ({ a, b, length }: (typeof walls)[0]) =>
    Math.abs((b[1] - a[1]) * big.x - (b[0] - a[0]) * big.z + b[0] * a[1] - b[1] * a[0]) / length
  // its back is towards the wall
  const back = (w: (typeof walls)[0]) => {
    const e = [(w.b[1] - w.a[1]) / w.length, -(w.b[0] - w.a[0]) / w.length],
      t = (big.rotation * Math.PI) / 180
    return -(e[0] * Math.sin(t) + e[1] * Math.cos(t))
  }
  return walls.sort((p, q) => back(q) - back(p) || off(p) - off(q))[0].i
}

/* ---------- colours ---------- */
type Triple = [number, number, number]
export function lab(color: string): Triple {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92))
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505),
    y = f(0.2126 * r + 0.7152 * g + 0.0722 * b),
    z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
/** How different two colours look. Below 3 is hardly visible. */
export const far = (a: string, b: string) => {
  const p = lab(a),
    q = lab(b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
const nearest = (color: string, place: Place, shelf?: string) =>
  samples(place, shelf).reduce((best, s) => (far(s.color, color) < far(best.color, color) ? s : best))

/** Reads only the colours of a picture, for when there is no AI. `px` holds red, green, blue and alpha bytes. */
export function readColours(px: Uint8ClampedArray | number[], w: number, h: number): Reading {
  const area = (x0: number, x1: number, y0: number, y1: number) => {
    const list: Triple[] = []
    for (let y = Math.floor(y0 * h); y < y1 * h; y++)
      for (let x = Math.floor(x0 * w); x < x1 * w; x++) {
        const i = (y * w + x) * 4
        list.push([px[i], px[i + 1], px[i + 2]])
      }
    return list
  }
  const whole = groups(area(0, 1, 0, 1), 6),
    floor = groups(area(0.05, 0.95, 0.82, 1), 3)[0].color,
    wall = groups(area(0, 1, 0.18, 0.5), 3)[0].color,
    top = groups(area(0.2, 0.8, 0, 0.06), 2)[0].color
  const bright = lab(whole[0].color)[0] * 0.4 + whole.reduce((n, g) => n + lab(g.color)[0] * g.part, 0) * 0.6,
    warm = whole.reduce((n, g) => n + lab(g.color)[2] * g.part, 0),
    preset: Time = bright < 34 ? 'evening' : warm > 17 ? 'golden' : 'day'
  const seen = (color: string, place: Place, shelf?: string): SeenFinish => {
    const s = nearest(color, place, shelf)
    return { text: 'Read from its colour only', sample: s.name, color, sure: 'guess' }
  }
  return {
    space: 'Interior',
    style: '',
    style_sure: 'guess',
    palette: whole.map((g) => g.color),
    floor: { ...seen(floor, 'floor'), color: null },
    walls: seen(wall, 'wall', 'Paint and plaster'),
    ceiling: lab(top)[0] > 62 ? seen(top, 'ceiling', 'Paint and plaster') : null,
    light: {
      text: isDark({ preset }) ? 'A dark picture' : preset === 'golden' ? 'Warm light' : 'Bright, even light',
      preset,
      sure: 'guess',
    },
    furniture: [],
    unclear: ['Which materials and furniture are in the picture. Only the colours were read.'],
  }
}
/** The main colours of a list of pixels, the most common first. */
function groups(px: Triple[], n: number): { color: string; part: number }[] {
  const step = Math.max(1, Math.floor(px.length / 4000)),
    some = px.filter((_, i) => i % step === 0).sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2])
  let mid = Array.from({ length: n }, (_, i): Triple => some[Math.floor(((i + 0.5) * some.length) / n)])
  let sums: number[][] = []
  for (let round = 0; round < 12; round++) {
    sums = mid.map(() => [0, 0, 0, 0])
    for (const p of some) {
      let k = 0,
        best = Infinity
      mid.forEach((m, i) => {
        const d = (m[0] - p[0]) ** 2 + (m[1] - p[1]) ** 2 + (m[2] - p[2]) ** 2
        if (d < best) [k, best] = [i, d]
      })
      for (let i = 0; i < 3; i++) sums[k][i] += p[i]
      sums[k][3]++
    }
    mid = sums.map((t, i) => (t[3] ? [t[0] / t[3], t[1] / t[3], t[2] / t[3]] : mid[i]))
  }
  const found = mid
    .map((m, i) => ({
      color: '#' + m.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''),
      part: sums[i][3] / some.length,
    }))
    .filter((g) => g.part > 0.01)
    .sort((a, b) => b.part - a.part)
  // colours that look the same count as one
  const out: typeof found = []
  for (const g of found) {
    const same = out.find((o) => far(o.color, g.color) < 9)
    if (same) same.part += g.part
    else out.push({ ...g })
  }
  return out.sort((a, b) => b.part - a.part)
}
