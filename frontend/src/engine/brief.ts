// A whole design from one description, such as "a modern 40 × 30 ft cafe with white marble flooring". An AI, or the
// simple reader below, turns the words into a plan; the plan becomes rooms, windows, finishes and furniture here.
import { arrange, SPOTS, type Spot, type Wish } from './arrange'
import { carryOutAll, type Command, type Part } from './commands'
import { boundsOf, edges, worldPoints } from './geometry'
import { samples, type Place } from './library'
import { addOpening } from './plan'
import { readRequest } from './reader'
import {
  CATEGORIES,
  formatLength,
  isCategory,
  KINDS,
  OPENINGS,
  PER_UNIT,
  TIMES,
  UNIT_NAMES,
  type Category,
  type Kind,
  type OpeningType,
  type Scene,
  type Time,
  type Units,
} from './scene'
import { buildScene, STARTERS } from './starters'

export interface PlanFinish {
  sample: string
  color?: string | null
}
export type WindowType = 'window' | 'slidingwindow' | 'full'
export type DoorType = 'door' | 'double' | 'sliding' | 'glass'
export interface RoomPlan {
  name: string
  floor?: PlanFinish | null
  walls?: PlanFinish | null
  /** One wall that differs, behind the main piece */
  accent?: PlanFinish | null
  ceiling?: PlanFinish | null
  cove?: boolean | null
  downlights?: boolean | null
  windows?: { type: WindowType; count: number } | null
  door?: DoorType | null
  furniture: Wish[]
}
/** Lengths are in metres and are for the whole floor, which is divided evenly between the rooms. */
export interface Plan {
  name: string
  category: Category
  units: Units
  length: number
  width: number
  height: number
  light: Time
  reply: string
  /** What was chosen because the description did not say it */
  assumed: string[]
  rooms: RoomPlan[]
}
const WINDOWS: WindowType[] = ['window', 'slidingwindow', 'full'],
  DOORS: DoorType[] = ['door', 'double', 'sliding', 'glass']

/** Reads a plan that came from an AI. Throws an Error that says what is wrong. */
export function readPlan(raw: unknown): Plan {
  const p = raw as Plan | null,
    bad = (what: string): never => {
      throw new Error(`${what} is not valid`)
    }
  if (typeof p !== 'object' || p === null) return bad('the plan')
  const text = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max,
    num = (v: unknown, a: number, b: number) => typeof v === 'number' && v >= a && v <= b,
    hex = (v: unknown) => v == null || /^#[0-9a-f]{6}$/.test(String(v))
  if (!text(p.name, 120)) bad('name')
  if (!isCategory(p.category)) bad('category')
  if (!Object.hasOwn(UNIT_NAMES, p.units)) bad('units')
  if (!num(p.length, 1.5, 60) || !num(p.width, 1.5, 60) || !num(p.height, 2, 12)) bad('the size')
  if (!Object.hasOwn(TIMES, p.light)) bad('light')
  if (!text(p.reply, 2000)) bad('reply')
  if (!Array.isArray(p.rooms) || p.rooms.length < 1 || p.rooms.length > 8) bad('rooms')
  const finish = (f: PlanFinish | null | undefined, place: Place) => {
    if (f && !(samples(place).some((s) => s.name === f.sample) && hex(f.color))) bad(`the finish of a ${place}`)
  }
  for (const r of p.rooms) {
    if (!text(r.name, 60)) bad('the name of a room')
    finish(r.floor, 'floor')
    finish(r.walls, 'wall')
    finish(r.accent, 'wall')
    finish(r.ceiling, 'ceiling')
    if (r.windows && !(WINDOWS.includes(r.windows.type) && num(r.windows.count, 0, 12))) bad('windows')
    if (r.door && !DOORS.includes(r.door)) bad('door')
    if (!Array.isArray(r.furniture) || r.furniture.length > 40) bad('furniture')
    for (const f of r.furniture)
      if (
        !Object.hasOwn(KINDS, f.kind) ||
        !Number.isInteger(f.count) ||
        !num(f.count, 0, 60) ||
        !hex(f.color) ||
        (f.spot != null && !SPOTS.includes(f.spot as Spot))
      )
        bad(`furniture ${String(f.kind).slice(0, 30)}`)
  }
  return {
    ...p,
    assumed: (Array.isArray(p.assumed) ? p.assumed : []).filter((x) => text(x, 300)).slice(0, 10),
  }
}

/** Builds the design. `variant` gives other arrangements of the same plan. `error` says why it cannot be built. */
export function buildPlan(
  p: Plan,
  variant = 0,
): { scene: Scene; left: { room: string; kinds: Kind[] }[]; error: null } | { scene: null; error: string } {
  const { category, units, length, width, height } = p,
    built = buildScene({ category, units, length, width, height, rooms: p.rooms.length, floors: 1 })
  if (!built.scene) return built
  let s: Scene = { ...built.scene, objects: [] }
  const left: { room: string; kinds: Kind[] }[] = []
  const all = boundsOf(s.rooms.flatMap(worldPoints))
  p.rooms.forEach((r, n) => {
    const id = `f0-r${n + 1}`
    s = { ...s, rooms: s.rooms.map((x) => (x.id === id ? { ...x, name: r.name } : x)) }
    const room = s.rooms.find((x) => x.id === id)!,
      at = worldPoints(room),
      walls = edges(room.points)
    // the walls that look outside
    const outer = walls
      .map((e, i) => ({ e, i, a: at[i] }))
      .filter(
        ({ e, a }) =>
          Math.abs((e.out[0] > 0 ? all.x1 : e.out[0] < 0 ? all.x0 : a[0]) - a[0]) < 0.02 &&
          Math.abs((e.out[1] > 0 ? all.z1 : e.out[1] < 0 ? all.z0 : a[1]) - a[1]) < 0.02,
      )
    if (r.windows) {
      s = { ...s, openings: s.openings.filter((o) => !(o.host === id && o.kind === 'window')) }
      const type: OpeningType = r.windows.type,
        w = { ...OPENINGS[type] },
        big = Math.min(w.width, 2.4)
      // side by side on one wall before the next is used; the longest wall stays free for furniture
      const list = [...outer].sort((q, k) => k.e.length - q.e.length || q.i - k.i),
        front = list.length > 1 ? [...list.slice(1, 2), ...list.slice(2), list[0]] : list
      const turn = variant % front.length,
        order = [...front.slice(turn), ...front.slice(0, turn)]
      let rest = r.windows.count
      for (const { e, i } of order) {
        const n = Math.min(rest, Math.max(1, Math.floor((e.length - 0.3) / (big + 0.35))))
        for (let k = 0; k < n; k++) {
          const next = addOpening(
            s,
            type,
            { host: id, wall: i, length: e.length, height: room.height, offset: ((k + 0.5) * e.length) / n },
            { width: Math.min(big, e.length - 0.3), height: w.height, sill: w.sill },
          )
          s = next[0]
          if (next[1]) rest--
        }
      }
    }
    if (r.door) {
      // the door to the outside, or else the first one
      const mine = s.openings.filter((o) => o.host === id && o.kind === 'door'),
        old = mine.find((o) => outer.some((x) => x.i === o.wall)) ?? mine[0]
      if (old) {
        const without = { ...s, openings: s.openings.filter((o) => o !== old) },
          e = walls[old.wall],
          spot = { host: id, wall: old.wall, length: e.length, height: room.height, offset: old.offset },
          next = addOpening(without, r.door, spot)
        if (next[1]) s = next[0]
      }
    }
    const commands: Command[] = [],
      finish = (f: PlanFinish | null | undefined, part: Part) =>
        f &&
        commands.push({ op: 'finish', rooms: [id], part, sample: f.sample, ...(f.color ? { color: f.color } : {}) })
    finish(r.floor, 'floor')
    finish(r.walls, 'walls')
    finish(r.ceiling, 'ceiling')
    if (r.cove != null || r.downlights != null)
      commands.push({ op: 'trim', rooms: [id], cove: !!r.cove, downlights: !!r.downlights })
    s = carryOutAll(s, commands).scene
    const done = arrange(
      s,
      id,
      r.furniture.map((f) => ({ ...f, spot: f.spot ?? undefined, color: f.color ?? undefined })),
      { variant },
    )
    s = done.scene
    if (done.left.length) left.push({ room: r.name, kinds: done.left })
    if (r.accent) {
      const { sample, color } = r.accent
      s = carryOutAll(s, [
        { op: 'finish', rooms: [id], part: 'wall', wall: done.main, sample, ...(color ? { color } : {}) },
      ]).scene
    }
  })
  return { scene: { ...s, lighting: { preset: p.light } }, left, error: null }
}

/* ---------- without an AI ---------- */
const KIND_WORDS: [Category, RegExp][] = [
  ['cafe', /\bcafes?\b|\bcoffee (shop|house|bar)\b|\btea ?room\b|\bbakery\b/],
  ['restaurant', /\brestaurant\b|\bbistro\b|\bdiner\b|\bpizzeria\b/],
  ['hotel', /\bhotel\b|\bguest ?room\b|\bhostel\b|\bsuite\b/],
  ['office', /\boffice\b|\bworkspace\b|\bcowork/],
  ['commercial', /\bshop\b|\bstore\b|\bshowroom\b|\bcommercial\b/],
  ['apartment', /\bapartment\b|\bflat\b/],
  ['room', /\b(bed|living|dining|sitting) ?room\b|\blounge\b|\bstudy\b|\broom\b/],
  ['home', /\bhouse\b|\bhome\b|\bvilla\b/],
]
/** What stands in a space when the description names nothing */
export const USUAL: Partial<Record<Category | 'living' | 'dining' | 'study', [Kind, number][]>> = {
  cafe: [['counter', 1], ['roundstool', 3], ['cafeset', 0], ['bakersrack', 1], ['plant', 2], ['pendant', 0], ['frames', 1], ['clock', 1]], // prettier-ignore
  restaurant: [
    ['dining', 0],
    ['counter', 1],
    ['barlight', 0],
    ['plant', 2],
    ['goldart', 3],
    ['sideboard', 1],
  ],
  hotel: [['channelbed', 1], ['nightstand', 2], ['tablelamp', 2], ['desk', 1], ['armchair', 1], ['wardrobe', 1], ['creamrug', 1], ['seaart', 1], ['curtain', 2]], // prettier-ignore
  office: [
    ['desk', 6],
    ['openshelf', 2],
    ['plant', 2],
    ['panellight', 6],
    ['loveseat', 1],
    ['abstractart', 1],
  ],
  commercial: [
    ['counter', 1],
    ['openshelf', 4],
    ['tracklight', 4],
    ['plant', 2],
  ],
  room: [['channelbed', 1], ['nightstand', 2], ['tablelamp', 2], ['wooddresser', 1], ['creamrug', 1], ['roundmirror', 1], ['curtain', 2], ['plant', 1], ['abstractart', 1]], // prettier-ignore
  living: [['sofa', 1], ['coffeetable', 1], ['armchair', 2], ['creamrug', 1], ['tv', 1], ['lamp', 1], ['plant', 1], ['abstractart', 2], ['curtain', 2], ['shelf', 1]], // prettier-ignore
  dining: [['diningtable', 1], ['chair', 6], ['chandelier', 1], ['weavesideboard', 1], ['roundmirror', 1], ['plant', 1], ['creamrug', 1]], // prettier-ignore
  study: [
    ['desk', 1],
    ['shelf', 2],
    ['loungechair', 1],
    ['readinglamp', 1],
    ['plant', 1],
    ['leafart', 2],
    ['juterug', 1],
  ],
}
const ROLE: [string, RegExp][] = [
  ['tables', /^(cafeset|dining|diningtable|smalldining|roundtable|walnutround)$/],
  ['bed', /bed$/],
  ['sofa', /sofa$|^(chesterfield|loveseat)$/],
  ['rug', /rug$/],
  ['hanging', /^(pendant|globes|barlight|chandelier|brassglobe)$/],
  ['art', /art$|^frames$/],
]
const roleOf = (k: Kind) => ROLE.find(([, r]) => r.test(k))?.[0] ?? k
const UNIT = "(ft|feet|foot|'|m|metres?|meters?|in|inch(?:es)?)?",
  SIZE = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${UNIT}\\s*(?:x|×|by|\\*)\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT}(?:\\s*(?:x|×|by|\\*)\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT})?`) // prettier-ignore
const unitOf = (u?: string): Units | null => (!u ? null : /^(f|')/.test(u) ? 'ft' : /^in/.test(u) ? 'in' : 'm')

/** Reads a description without an AI. It knows kinds of space, sizes, finishes, furniture, windows and a few styles. */
export function readBrief(message: string, usual: Units = 'm'): Plan {
  let text = message.toLowerCase().replace(/[“”"]/g, '').replace(/é/g, 'e')
  const assumed: string[] = []
  const category = KIND_WORDS.find(([, r]) => r.test(text))?.[0] ?? 'room',
    use = /\b(living|sitting) ?room\b|\blounge\b/.test(text)
      ? 'living'
      : /\bdining ?room\b/.test(text)
        ? 'dining'
        : /\bstudy\b|\bhome office\b/.test(text)
          ? 'study'
          : /^(home|apartment)$/.test(category)
            ? 'living'
            : category
  const start = STARTERS[category],
    m = text.match(SIZE),
    tall = text.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${UNIT}\\s*(?:high|tall|ceilings?|height)`))
  const units = unitOf(m?.[2]) ?? unitOf(m?.[4]) ?? unitOf(m?.[6]) ?? unitOf(tall?.[2]) ?? usual
  const num = (v: string | undefined, own?: string) =>
    v ? Number(v.replace(',', '.')) * PER_UNIT[unitOf(own) ?? units] : 0
  let [length, width, height] = start.size
  if (m) [length, width] = [num(m[1], m[2]), num(m[3], m[4])]
  else assumed.push(`The size: ${formatLength(length, units)} × ${formatLength(width, units)}`)
  if (m?.[5] || tall) height = m?.[5] ? num(m[5], m[6]) : num(tall![1], tall![2])
  else {
    if (length * width > 60) height = Math.max(height, 3.2)
    assumed.push(`The height: ${formatLength(height, units)}`)
  }
  const fits = [length, width].every((v) => v >= 1.5 && v <= 60) && height >= 2 && height <= 12
  if (!fits) {
    ;[length, width, height] = [length, width, height].map((v, i) =>
      Math.min(i < 2 ? 60 : 12, Math.max(i < 2 ? 1.5 : 2, v)),
    )
    assumed.push('The size was brought within what can be drawn: 1.5 to 60 m, and 2 to 12 m high')
  }
  if (m) text = text.replace(m[0], ' ')
  if (tall) text = text.replace(tall[0], ' ')

  // windows and doors are not furniture, so they are read first
  const parts = text
    .replace(/\b(with|featuring|including|that has|which has)\b/g, ',')
    .split(/[.!?;,\n]+|\band\b/)
    .map((c) => c.trim())
    .filter(Boolean)
  const windowPart = parts.find((c) => /\bwindows?\b/.test(c)),
    doorPart = parts.find((c) => /\bdoors?\b/.test(c) && !/\bindoors?\b/.test(c)),
    rest = parts.filter((c) => c !== windowPart && c !== doorPart)
  const large = !!windowPart && /\b(large|big|glass|floor|full|tall|huge|wide)\b/.test(windowPart),
    outer = 2 * (length + width)
  const many = Number(windowPart?.match(/\b\d+\b/)?.[0]) || Math.max(1, Math.min(8, Math.round(outer / 9)))
  if (!windowPart) assumed.push('Where the windows and the door are')

  // finishes, light and furniture are understood in the same way as in the chat, on an empty room of this size
  const shell = buildScene({ category, units, length, width, height, rooms: 1, floors: 1 }).scene!,
    id = shell.rooms[0].id,
    bare: Scene = { ...shell, objects: [] }
  const room: RoomPlan = { name: use === category ? start.room : { living: 'Living room', dining: 'Dining room', study: 'Study' }[use as 'living'], furniture: [] } // prettier-ignore
  let light: Time = 'day'
  const own: Wish[] = [],
    extra: Wish[] = [],
    said: string[] = []
  const intro = /\b(design|create|build|make|plan)\b/
  const looks = rest.filter((c) => intro.test(c) || KIND_WORDS.some(([, r]) => r.test(c)))
  for (const clause of [...looks, ...rest.filter((c) => !looks.includes(c))]) {
    // "design a modern cafe" is about the style, not a thing to add
    const words = looks.includes(clause)
      ? KIND_WORDS.reduce((t, [, r]) => t.replace(r, ' '), clause.replace(intro, ' ')).replace(/\b(for|my|small|big|large)\b/g, ' ').replace(/\s+/g, ' ').trim() // prettier-ignore
      : clause
    if (!/[a-z]{3}/.test(words)) continue
    const plain = words.match(/^(?:(\d+) )?(?:([a-z]+) )?tables?( (for|seating) \d+.*)?$/)
    if (plain && !/^(coffee|side|bedside|end|dressing|console|desk)$/.test(plain[2] ?? '')) {
      // just "tables" means the ones people sit at in this kind of space
      const wood = /^(wood|wooden|oak|walnut|timber)$/.test(plain[2] ?? ''),
        small = category === 'cafe'
      const kind: Kind = wood ? (small ? 'roundtable' : 'smalldining') : small ? 'cafeset' : 'dining'
      own.push({ kind, count: plain[1] ? Math.min(60, Number(plain[1])) : /tables/.test(words) && /cafe|restaurant/.test(category) ? 0 : 1 }) // prettier-ignore
      if (wood) own.push({ kind: 'woodchair', count: 0 })
      continue
    }
    const a = readRequest({ message: words, scene: bare, room: id })
    const style = a.commands.some((c) => c.op === 'finish' && c.part === 'floor') && a.commands.length > 3
    if (style) said.push(a.reply)
    for (const c of a.commands) {
      if (c.op === 'finish' && c.part !== 'wall' && c.sample)
        room[c.part] = { sample: c.sample, ...(c.color ? { color: c.color } : {}) }
      else if (c.op === 'trim') {
        if (c.cove !== undefined) room.cove = c.cove
        if (c.downlights !== undefined) room.downlights = c.downlights
      } else if (c.op === 'light' && c.preset) light = c.preset
      else if (c.op === 'add') {
        const plural = /s$/.test(words),
          wish: Wish = { kind: c.kind, count: c.count ?? 1, ...(c.color ? { color: c.color } : {}) }
        if (style || /\blight(ing|s)?\b/.test(words)) extra.push(wish)
        else {
          if (plural && !c.count) wish.count = 2
          own.push(wish)
        }
      }
    }
  }
  const roles = new Set(own.map((w) => roleOf(w.kind)))
  if (own.some((w) => roleOf(w.kind) === 'tables')) roles.add('cafeset')
  const empty = /\b(empty|unfurnished|no furniture)\b/.test(text)
  const usually = (USUAL[use as Category] ?? []).filter(([k]) => !roles.has(roleOf(k)))
  room.furniture = empty
    ? []
    : [
        ...own,
        ...usually.map(([kind, count]): Wish => ({ kind, count })),
        ...extra.filter((w) => !roles.has(roleOf(w.kind)) && !usually.some(([k]) => roleOf(k) === roleOf(w.kind))),
      ]
  if (!empty && usually.length)
    assumed.push(`Furniture that is usual here: ${usually.slice(0, 4).map(([k]) => KINDS[k].name.toLowerCase()).join(', ')}${usually.length > 4 ? ' and more' : ''}`) // prettier-ignore
  if (!room.floor) assumed.push('The floor')
  if (!room.walls) assumed.push('The walls')
  room.windows = { type: large ? 'full' : 'window', count: many }
  if (doorPart || category === 'cafe' || category === 'restaurant' || category === 'commercial')
    room.door = /\bdouble\b/.test(doorPart ?? '') ? 'double' : /\bsliding\b/.test(doorPart ?? '') ? 'sliding' : /\bglass\b/.test(doorPart ?? '') || large ? 'glass' : 'door' // prettier-ignore
  const name = `${/\b(modern|cosy|cozy|industrial|minimalist|luxury|luxurious|scandinavian|nordic|elegant)\b/.exec(text)?.[0] ?? 'New'} ${use === category && category !== 'room' ? CATEGORIES[category].toLowerCase().replace('custom', 'space') : room.name.toLowerCase()}` // prettier-ignore
  return {
    name: name[0].toUpperCase() + name.slice(1),
    category,
    units,
    length: +length.toFixed(3),
    width: +width.toFixed(3),
    height: +height.toFixed(3),
    light,
    reply: said[0] ?? `Here is a first design of ${formatLength(length, units)} × ${formatLength(width, units)}.`,
    assumed,
    rooms: [room],
  }
}
