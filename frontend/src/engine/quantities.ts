// How much of everything a design needs. All numbers are approximate: they come from the plan, not from a site visit.
import type { Assumptions, Budget } from './budget'
import { area, dist, edges, holesIn, holesInFloor, partitionHoles, stairOutline, type Hole } from './geometry'
import { givesLight } from './lamps'
import { LIBRARY } from './library'
import {
  KINDS,
  MATERIALS,
  OPENINGS,
  sizeOf,
  typeOf,
  wallSurface,
  type MaterialKey,
  type Room,
  type Scene,
  type Surface,
  type Units,
} from './scene'

export const GROUPS = {
  floors: 'Floors',
  walls: 'Walls',
  ceilings: 'Ceilings',
  trim: 'Skirting',
  openings: 'Doors and windows',
  furniture: 'Furniture',
  lighting: 'Lighting',
  other: 'Other costs',
} as const
export type Group = keyof typeof GROUPS
/** What a line is counted in. Prices are kept for one of these, also when the screen shows feet. */
export type Unit = 'm2' | 'm' | 'litre' | 'roll' | 'piece'
export interface Line {
  /** Stays the same while the finish or the kind of furniture does, so that a price finds its line again */
  key: string
  group: Group
  name: string
  color: string
  /** Sizes, or where it is used */
  detail: string
  /** With wastage */
  quantity: number
  unit: Unit
  /** Tiles, coats and the like */
  note: string
}
/** Materials that are laid as separate square pieces */
const SQUARE = new Set<MaterialKey>(['marble', 'travertine', 'granite', 'slate', 'tile', 'terracotta', 'checker'])
export const finishName = (s: Surface) =>
  LIBRARY.find((x) => x.material === s.material && x.color === s.color && x.tile_cm === s.tile_cm)?.name ??
  LIBRARY.find((x) => x.material === s.material && x.color === s.color)?.name ??
  `${MATERIALS[s.material].name}, colour ${s.color}`

const holeArea = (holes: Hole[], height: number) =>
  holes.reduce((n, h) => n + (h.to - h.from) * Math.max(0, Math.min(h.top, height) - Math.max(0, h.bottom)), 0)
/** The bare areas of a room in square metres, and the length of its skirting */
export function measure(scene: Scene, room: Room) {
  const all = area(room.points),
    below = holesInFloor(scene, room).reduce((n, h) => n + area(h), 0),
    // stairs of this room go through its ceiling when there is a room above them
    above = scene.rooms
      .filter((r) => r.level === room.level + 1)
      .flatMap((r) => holesInFloor(scene, r))
      .filter((h) => scene.stairs.some((s) => s.room_id === room.id && dist(stairOutline(scene, s)[0], h[0]) < 0.01))
      .reduce((n, h) => n + area(h), 0)
  let skirting = 0
  const walls = edges(room.points).map((e, i) => {
    const holes = holesIn(scene, room, i)
    skirting += e.length - holes.reduce((n, h) => n + (h.bottom < 0.1 ? h.to - h.from : 0), 0)
    return { surface: wallSurface(room, i), area: Math.max(0, e.length * room.height - holeArea(holes, room.height)) }
  })
  for (const p of scene.partitions.filter((x) => x.room_id === room.id)) {
    const holes = partitionHoles(scene, p, room.height),
      length = dist(p.a, p.b)
    // it has two sides
    walls.push({
      surface: room.walls,
      area: 2 * Math.max(0, length * room.height - holeArea(holes, room.height)),
    })
    skirting += 2 * (length - holes.reduce((n, h) => n + (h.bottom < 0.1 ? h.to - h.from : 0), 0))
  }
  return {
    floor: Math.max(0, all - below),
    ceiling: Math.max(0, all - above),
    walls,
    wall: walls.reduce((n, w) => n + w.area, 0),
    skirting: Math.max(0, skirting),
  }
}

const up = (v: number, step: number) => Math.ceil(v / step - 1e-6) * step
const cm = (v: number) => Math.round(v * 100)
export const sizeText = (size: number[], units: Units) =>
  units === 'm' ? `${size.map(cm).join(' × ')} cm` : `${size.map((v) => Math.round(v / 0.0254)).join(' × ')} in`

/** Everything in a design that has to be bought or made */
export function linesOf(scene: Scene, a: Assumptions): Line[] {
  const found = new Map<string, { group: Group; s: Surface; area: number; rooms: Set<string> }>()
  const add = (group: Group, s: Surface, m2: number, room: Room) => {
    if (m2 < 0.005) return
    const key = `${group}|${s.material}|${s.color}|${s.tile_cm}`,
      x = found.get(key) ?? { group, s, area: 0, rooms: new Set<string>() }
    x.area += m2
    x.rooms.add(room.name)
    found.set(key, x)
  }
  let skirting = 0
  for (const r of scene.rooms) {
    const m = measure(scene, r)
    add('floors', r.floor, m.floor, r)
    for (const w of m.walls) add('walls', w.surface, w.area, r)
    add('ceilings', r.ceiling, m.ceiling, r)
    skirting += m.skirting
  }
  const lines: Line[] = [...found].map(([key, { group, s, area: m2, rooms }]) => {
    const base = { key, group, name: finishName(s), color: s.color, detail: where([...rooms]) },
      more = (w: number) => m2 * (1 + w / 100)
    if (s.material === 'paint')
      return {
        ...base,
        quantity: up((more(a.waste.paint) * a.coats) / a.coverage, 0.5),
        unit: 'litre',
        note: `${area2(m2, scene.units)}, ${a.coats} ${a.coats === 1 ? 'coat' : 'coats'}`,
      }
    if (s.material === 'stripe')
      return {
        ...base,
        quantity: Math.ceil(more(a.waste.paper) / (a.roll[0] * a.roll[1]) - 1e-6),
        unit: 'roll',
        note: `${area2(m2, scene.units)} of wall`,
      }
    const waste = group === 'floors' ? a.waste.floor : s.material === 'plaster' ? a.waste.paint : a.waste.wall,
      all = more(waste),
      side = (s.tile_cm / 100) * (s.scale ?? 1)
    return {
      ...base,
      quantity: up(all, 0.1),
      unit: 'm2',
      note:
        SQUARE.has(s.material) && side > 0
          ? `About ${Math.ceil(all / (side * side) - 1e-6).toLocaleString('en')} tiles of ${sizeText([side, side], scene.units)}`
          : `${area2(m2, scene.units)} without wastage`,
    }
  })
  if (skirting > 0.05)
    lines.push({
      key: 'trim|skirting',
      group: 'trim',
      name: 'Skirting',
      color: scene.rooms[0]?.trim?.skirting.color ?? '#fbf6f2',
      detail: 'Along the walls, without doors',
      quantity: up(skirting * (1 + a.waste.wall / 100), 0.1),
      unit: 'm',
      note: '',
    })

  const pieces = new Map<string, Line>()
  const count = (line: Omit<Line, 'quantity' | 'unit' | 'note'>) => {
    const x = pieces.get(line.key)
    if (x) x.quantity++
    else pieces.set(line.key, { ...line, quantity: 1, unit: 'piece', note: '' })
  }
  for (const o of scene.openings) {
    const type = typeOf(o)
    if (o.kind === 'opening') continue
    // a floor-to-ceiling window is as high as its room
    const high = Math.min(o.height, (scene.rooms.find((r) => r.id === o.host)?.height ?? 20) - o.sill)
    count({
      key: `opening|${type}|${cm(o.width)}|${cm(high)}`,
      group: 'openings',
      name: OPENINGS[type].name,
      color: o.frame ?? '#ffffff',
      detail: sizeText([o.width, high], scene.units),
    })
  }
  for (const s of scene.stairs)
    count({
      key: `stairs|${s.shape}|${cm(s.width)}`,
      group: 'openings',
      name: s.shape === 'u' ? 'Stairs with a landing' : 'Straight stairs',
      color: '#a9764a',
      detail: `${sizeText([s.width], scene.units)} wide`,
    })
  for (const o of scene.objects) {
    const k = KINDS[o.kind],
      { w, d, h } = sizeOf(o)
    count({
      key: `object|${o.kind}|${o.color ?? ''}|${cm(w)}|${cm(d)}|${cm(h)}`,
      group: givesLight(o.kind) ? 'lighting' : 'furniture',
      name: k.name,
      color: o.color ?? k.color,
      detail: `${sizeText([w, d, h], scene.units)}`,
    })
  }
  const order = Object.keys(GROUPS)
  return [...lines, ...pieces.values()].sort(
    (p, q) => order.indexOf(p.group) - order.indexOf(q.group) || q.quantity - p.quantity || (p.name < q.name ? -1 : 1),
  )
}
const where = (rooms: string[]) =>
  rooms.length > 3 ? `${rooms.slice(0, 2).join(', ')} and ${rooms.length - 2} more rooms` : rooms.join(', ')

/* ---------- units and money ---------- */
const FT2 = 10.7639,
  FT = 3.28084
const times = (u: Unit, units: Units) => (units === 'm' ? 1 : u === 'm2' ? FT2 : u === 'm' ? FT : 1)
export const unitName = (u: Unit, units: Units, n = 2) =>
  ({
    m2: units === 'm' ? 'm²' : 'sq ft',
    m: units === 'm' ? 'm' : 'ft',
    litre: n === 1 ? 'litre' : 'litres',
    roll: n === 1 ? 'roll' : 'rolls',
    piece: n === 1 ? 'piece' : 'pieces',
  })[u]
/** From what is kept to what is on screen, and back */
export const shownQuantity = (v: number, u: Unit, units: Units) => +(v * times(u, units)).toFixed(1)
export const keptQuantity = (v: number, u: Unit, units: Units) => v / times(u, units)
export const shownPrice = (v: number, u: Unit, units: Units) => +(v / times(u, units)).toFixed(2)
export const keptPrice = (v: number, u: Unit, units: Units) => v * times(u, units)
const area2 = (m2: number, units: Units) =>
  `${shownQuantity(m2, 'm2', units).toLocaleString('en')} ${unitName('m2', units)}`

export interface Row extends Line {
  price: number | null
  total: number | null
  /** The quantity was typed in */
  own: boolean
}
export function rowsOf(scene: Scene, b: Budget): Row[] {
  const rows = linesOf(scene, b).map((l): Row => {
    const mine = b.lines[l.key],
      quantity = mine?.quantity ?? l.quantity,
      price = mine?.price ?? null
    return { ...l, quantity, price, total: price === null ? null : quantity * price, own: mine?.quantity != null }
  })
  for (const x of b.extras)
    rows.push({
      key: `extra|${x.id}`,
      group: 'other',
      name: x.name,
      color: '#ffffff',
      detail: '',
      quantity: x.quantity,
      unit: 'piece',
      note: '',
      price: x.price,
      total: x.price === null ? null : x.quantity * x.price,
      own: true,
    })
  return rows
}
export function totals(rows: Row[]) {
  const groups = (Object.keys(GROUPS) as Group[])
    .map((g) => {
      const list = rows.filter((r) => r.group === g)
      return {
        group: g,
        lines: list.length,
        total: list.reduce((n, r) => n + (r.total ?? 0), 0),
        open: list.filter((r) => r.price === null).length,
      }
    })
    .filter((g) => g.lines)
  return {
    groups,
    total: groups.reduce((n, g) => n + g.total, 0),
    open: groups.reduce((n, g) => n + g.open, 0),
  }
}
export const money = (v: number, currency: string) =>
  `${currency ? `${currency} ` : ''}${v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** The list as a file for Excel, Numbers or Google Sheets */
export function toCsv(rows: Row[], units: Units, currency: string): string {
  // a cell that begins like a formula would be run by the spreadsheet
  const cell = (v: string | number) => {
    const t = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
    return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t
  }
  const head = ['Group', 'Item', 'Size or room', 'Quantity', 'Unit', `Price${currency ? ` (${currency})` : ''}`, 'Total', 'Note'] // prettier-ignore
  return (
    '\uFEFF' +
    [
      head,
      ...rows.map((r) => [
        GROUPS[r.group],
        r.name,
        r.detail,
        shownQuantity(r.quantity, r.unit, units),
        unitName(r.unit, units, r.quantity),
        r.price === null ? '' : shownPrice(r.price, r.unit, units),
        r.total === null ? '' : r.total.toFixed(2),
        r.note,
      ]),
    ]
      .map((l) => l.map(cell).join(','))
      .join('\r\n') +
    '\r\n'
  )
}
