// The only changes an assistant can make to a design. An AI, or the simple reader in reader.ts, answers with a list
// of these; they are checked here once more and then carried out with the same functions that the editor uses.
import { edges, rectSize } from './geometry'
import { givesLight } from './lamps'
import { LIBRARY, samples, surfaceOf } from './library'
import * as plan from './plan'
import {
  formatLength,
  KINDS,
  PLAIN_LAMP,
  PLAIN_TRIM,
  TIMES,
  wallSurface,
  type Kind,
  type Room,
  type Scene,
  type SceneObject,
  type Surface,
  type Time,
} from './scene'

export type Part = 'floor' | 'walls' | 'ceiling' | 'wall'
export type Command =
  | {
      op: 'finish'
      rooms: string[]
      part: Part
      wall?: number
      sample?: string
      color?: string
      rough?: number
      polish?: number
      scale?: number
    }
  | {
      op: 'add'
      kind: Kind
      room: string
      count?: number
      x?: number
      z?: number
      rotation?: number
      color?: string
    }
  | { op: 'move'; object: string; x?: number; z?: number; rotation?: number; room?: string }
  | {
      op: 'change'
      objects: string[]
      color?: string
      size?: [number, number, number]
      rotation?: number
      rough?: number
      polish?: number
      lamp_on?: boolean
      lamp_level?: number
      lamp_kelvin?: number
    }
  | { op: 'replace'; objects: string[]; kind: Kind }
  | { op: 'remove'; objects: string[] }
  | { op: 'light'; preset?: Time; sun?: number; ambient?: number }
  | { op: 'trim'; rooms: string[]; cove?: boolean; downlights?: boolean; skirting?: string; beam?: string }
  | { op: 'resize'; room: string; length?: number; width?: number; height?: number }
export interface Answer {
  reply: string
  question?: string | null
  commands: Command[]
  ideas: string[]
}

/* ---------- checking ---------- */
type Check = (v: unknown) => boolean
const num =
    (from: number, to: number): Check =>
    (v) =>
      typeof v === 'number' && v >= from && v <= to,
  text: Check = (v) => typeof v === 'string' && v.length > 0 && v.length <= 60,
  ids: Check = (v) => Array.isArray(v) && v.length > 0 && v.length <= 300 && v.every(text),
  yes: Check = (v) => typeof v === 'boolean',
  hex: Check = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v),
  kind: Check = (v) => typeof v === 'string' && Object.hasOwn(KINDS, v),
  whole =
    (from: number, to: number): Check =>
    (v) =>
      Number.isInteger(v) && num(from, to)(v),
  one =
    (...of: string[]): Check =>
    (v) =>
      of.includes(v as string)
/** Every field of every command. A star marks the ones that must be there. */
const SHAPES: Record<Command['op'], Record<string, Check>> = {
  finish: {
    'rooms*': ids,
    'part*': one('floor', 'walls', 'ceiling', 'wall'),
    wall: whole(0, 39),
    sample: (v) => LIBRARY.some((s) => s.name === v),
    color: hex,
    rough: num(0, 1),
    polish: num(0, 1),
    scale: num(0.2, 5),
  },
  add: {
    'kind*': kind,
    'room*': text,
    count: whole(1, 12),
    x: num(-500, 500),
    z: num(-500, 500),
    rotation: num(-360, 360),
    color: hex,
  },
  move: { 'object*': text, x: num(-500, 500), z: num(-500, 500), rotation: num(-360, 360), room: text },
  change: {
    'objects*': ids,
    color: hex,
    size: (v) => Array.isArray(v) && v.length === 3 && v.every(num(0.02, 20)),
    rotation: num(-360, 360),
    rough: num(0, 1),
    polish: num(0, 1),
    lamp_on: yes,
    lamp_level: num(0, 3),
    lamp_kelvin: num(1800, 8000),
  },
  replace: { 'objects*': ids, 'kind*': kind },
  remove: { 'objects*': ids },
  light: { preset: one(...Object.keys(TIMES)), sun: num(0, 3), ambient: num(0, 3) },
  trim: { 'rooms*': ids, cove: yes, downlights: yes, skirting: hex, beam: hex },
  resize: { 'room*': text, length: num(1, 200), width: num(1, 200), height: num(2, 20) },
}
/** What is wrong with a command for this design, or null when it can be carried out. */
export function faultIn(raw: unknown, s: Scene): string | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'a command must be an object'
  const c = raw as Record<string, unknown>,
    shape = typeof c.op === 'string' && Object.hasOwn(SHAPES, c.op) ? SHAPES[c.op as Command['op']] : null
  if (!shape) return `there is no command ${String(c.op).slice(0, 30)}`
  for (const k of Object.keys(c))
    if (k !== 'op' && !Object.hasOwn(shape, k) && !Object.hasOwn(shape, `${k}*`)) return `${k} does not belong here`
  for (const [name, ok] of Object.entries(shape)) {
    const k = name.replace('*', ''),
      v = c[k]
    if (v == null ? k !== name : !ok(v)) return `${k} is ${v == null ? 'missing' : 'not valid'}`
  }
  const q = clean(c) as Command
  if (q.op !== 'remove' && !Object.keys(q).some((k) => !/^(op|rooms?|part|wall|objects?)$/.test(k)))
    return 'it does not say what to change'
  if ('x' in q || 'z' in q) if (!('x' in q && 'z' in q)) return 'x and z go together'
  const rooms = 'rooms' in q ? q.rooms : 'room' in q && q.room ? [q.room] : [],
    things = 'objects' in q ? q.objects : 'object' in q ? [q.object] : []
  const at = rooms.map((id) => s.rooms.find((r) => r.id === id)),
    of = things.map((id) => s.objects.find((o) => o.id === id))
  if (at.includes(undefined)) return 'that room is not in the design'
  if (of.includes(undefined)) return 'that object is not in the design'
  if (of.some((o) => o!.locked)) return 'it is locked in place'
  if (q.op === 'finish') {
    if ((q.part === 'wall') !== (q.wall !== undefined)) return 'wall goes with part wall'
    if (q.wall !== undefined && at.some((r) => q.wall! >= r!.points.length)) return 'that wall does not exist'
    const place = q.part === 'walls' ? 'wall' : q.part
    if (q.sample && !samples(place).some((x) => x.name === q.sample)) return `${q.sample} does not go on a ${place}`
  }
  if (q.op === 'add' && q.color && !KINDS[q.kind].tint) return 'it cannot take another colour'
  if (q.op === 'move' && q.room && q.x === undefined) return 'x and z are missing'
  if (q.op === 'change') {
    if (q.color && of.some((o) => !KINDS[o!.kind].tint)) return 'it cannot take another colour'
    if (LAMP.some((k) => q[k] !== undefined) && of.some((o) => !givesLight(o!.kind))) return 'it is not a lamp'
  }
  if (q.op === 'resize' && (q.length || q.width) && !rectSize(at[0]!.points)) return 'the room is not a rectangle'
  return null
}
const LAMP = ['lamp_on', 'lamp_level', 'lamp_kelvin'] as const
const clean = (c: Record<string, unknown>) => Object.fromEntries(Object.entries(c).filter(([, v]) => v != null))
/** Reads an answer that came from an AI. Throws an Error that says what is wrong. */
export function readAnswer(raw: unknown, s: Scene): Answer {
  const a = raw as Partial<Answer> | null
  if (typeof a !== 'object' || a === null || typeof a.reply !== 'string' || !a.reply.trim())
    throw new Error('reply is missing')
  const commands = a.commands ?? []
  if (!Array.isArray(commands) || commands.length > 60) throw new Error('commands must be a list')
  commands.forEach((c, i) => {
    const fault = faultIn(c, s)
    if (fault) throw new Error(`commands.${i}: ${fault}`)
  })
  return {
    reply: a.reply.slice(0, 2000),
    question: typeof a.question === 'string' && a.question.trim() ? a.question.slice(0, 500) : null,
    commands: commands.map((c) => clean(c as unknown as Record<string, unknown>) as Command),
    ideas: (Array.isArray(a.ideas) ? a.ideas : []).filter((x) => typeof x === 'string' && x.length < 200).slice(0, 3),
  }
}
/** Takes something away that is hard to describe again, so the person is asked first. */
export const risky = (c: Command) => c.op === 'remove' || c.op === 'replace' || c.op === 'resize'

/* ---------- carrying out ---------- */
const TIDY = { floor: 'floor', walls: 'walls', ceiling: 'ceiling' } as const
function finished(old: Surface, c: Extract<Command, { op: 'finish' }>): Surface {
  const sample = LIBRARY.find((s) => s.name === c.sample),
    to: Surface = sample ? surfaceOf(sample) : { ...old }
  if (c.color) to.color = c.color
  if (c.rough !== undefined) to.rough = c.rough
  if (c.polish !== undefined) to.polish = c.polish
  if (c.scale !== undefined) to.scale = c.scale
  return to
}
const room = (s: Scene, id: string) => s.rooms.find((r) => r.id === id)!,
  object = (s: Scene, id: string) => s.objects.find((o) => o.id === id)
function carryOut(s: Scene, c: Command): Scene {
  switch (c.op) {
    case 'finish':
      for (const id of c.rooms) {
        const r = room(s, id)
        if (c.part === 'wall') s = plan.finishWall(s, id, c.wall!, finished(wallSurface(r, c.wall!), c))
        else {
          const part: Partial<Room> = { [TIDY[c.part]]: finished(r[TIDY[c.part]], c) }
          if (c.part === 'walls')
            // a new finish or colour goes on every wall; a change in shine keeps the walls that differ
            part.own_walls =
              c.sample || c.color
                ? {}
                : Object.fromEntries(Object.entries(r.own_walls ?? {}).map(([k, v]) => [k, finished(v, c)]))
          s = plan.editRoom(s, id, part)
        }
      }
      return s
    case 'add':
      for (let i = 0; i < (c.count ?? 1); i++) {
        const r = room(s, c.room),
          at = c.x === undefined || i ? undefined : ([r.x + c.x, r.z + c.z!] as [number, number])
        let id: string
        ;[s, id] = plan.addObject(s, c.kind, c.room, at)
        const more: Partial<SceneObject> = {}
        if (c.color) more.color = c.color
        if (c.rotation !== undefined && (at || !KINDS[c.kind].place.match(/wall|hang/))) more.rotation = c.rotation
        if (Object.keys(more).length) s = plan.editObject(s, id, more)
      }
      return s
    case 'move': {
      const o = object(s, c.object)!
      if (c.rotation !== undefined) s = plan.editObject(s, o.id, { rotation: c.rotation })
      if (c.x === undefined) return s
      const r = room(s, c.room ?? o.room_id)
      if (r.level !== room(s, o.room_id).level)
        s = { ...s, objects: s.objects.map((x) => (x.id === o.id ? { ...x, room_id: r.id } : x)) }
      return plan.moveObject(s, o.id, r.x + c.x, r.z + c.z!)
    }
    case 'change':
      for (const id of c.objects) {
        const o = object(s, id)!,
          part: Partial<SceneObject> = {}
        if (c.color) part.color = c.color
        if (c.rotation !== undefined) part.rotation = c.rotation
        if (c.rough !== undefined) part.rough = c.rough
        if (c.polish !== undefined) part.polish = c.polish
        if (c.size) part.scale = [c.size[0] / KINDS[o.kind].w, c.size[1] / KINDS[o.kind].h, c.size[2] / KINDS[o.kind].d]
        if (LAMP.some((k) => c[k] !== undefined)) {
          const was = o.lamp ?? PLAIN_LAMP
          part.lamp = { on: c.lamp_on ?? was.on, level: c.lamp_level ?? was.level, kelvin: c.lamp_kelvin ?? was.kelvin }
        }
        s = plan.editObject(s, id, part)
      }
      return s
    case 'replace':
      for (const id of c.objects) s = swap(s, object(s, id)!, c.kind)
      return s
    case 'remove':
      return { ...s, objects: s.objects.filter((o) => o.locked || !c.objects.includes(o.id)) }
    case 'light': {
      const { preset, sun, ambient } = c,
        lighting = { ...s.lighting }
      if (preset) lighting.preset = preset
      if (sun !== undefined) lighting.sun = sun
      if (ambient !== undefined) lighting.ambient = ambient
      return { ...s, lighting }
    }
    case 'trim':
      for (const id of c.rooms) {
        const trim = { ...(room(s, id).trim ?? PLAIN_TRIM) }
        if (c.cove !== undefined) trim.cove = c.cove
        if (c.downlights !== undefined) trim.downlights = c.downlights
        if (c.skirting) trim.skirting = { ...trim.skirting, color: c.skirting }
        if (c.beam && trim.beam) trim.beam = { ...trim.beam, color: c.beam }
        s = plan.editRoom(s, id, { trim })
      }
      return s
    case 'resize':
      if (c.length || c.width) s = plan.setRoomSize(s, c.room, { length: c.length, width: c.width })
      return c.height ? plan.setRoomHeight(s, c.room, c.height) : s
  }
}
/** Another kind in the same place: with its back where the old one had it, or at a free place when it does not fit. */
function swap(s: Scene, o: SceneObject, kind: Kind): Scene {
  const without = { ...s, objects: s.objects.filter((x) => x.id !== o.id) }
  if (KINDS[kind].place !== KINDS[o.kind].place && ![kind, o.kind].every((k) => /wall|floor/.test(KINDS[k].place)))
    return plan.addObject(without, kind, o.room_id)[0]
  const a = (o.rotation * Math.PI) / 180,
    back = (KINDS[kind].d - KINDS[o.kind].d * (o.scale?.[2] ?? 1)) / 2,
    r = room(s, o.room_id)
  const next: SceneObject = {
    id: o.id,
    kind,
    room_id: o.room_id,
    x: o.x + Math.sin(a) * back,
    y: o.y,
    z: o.z + Math.cos(a) * back,
    rotation: o.rotation,
    color: null,
  }
  s = { ...s, objects: s.objects.map((x) => (x.id === o.id ? next : x)) }
  return plan.moveObject(s, o.id, r.x + next.x, r.z + next.z, true)
}

/* ---------- in words ---------- */
const PRESET = { morning: 'morning light', day: 'daylight', golden: 'golden hour', evening: 'evening', night: 'night' }
const names = (list: string[]) => {
  const n = new Map<string, number>()
  for (const x of list) n.set(x, (n.get(x) ?? 0) + 1)
  const all = [...n].map(([k, v]) => (v > 1 ? `${v} × ${k.toLowerCase()}` : k.toLowerCase()))
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more kinds` : all.join(', ')
}
const upper = (t: string) => t[0].toUpperCase() + t.slice(1)
/** One command as a person would say it, for the list of changes. `s` is the design before it. */
export function describe(c: Command, s: Scene): string {
  const where = (ids: string[]) =>
      s.rooms.length < 2
        ? ''
        : ids.length > 2
          ? ` in ${ids.length} rooms`
          : ` in ${ids.map((i) => room(s, i).name).join(' and ')}`,
    what = (ids: string[]) => names(ids.flatMap((i) => KINDS[object(s, i)?.kind as Kind]?.name ?? []))
  switch (c.op) {
    case 'finish':
      return (
        `${{ floor: 'Floor', walls: 'Walls', ceiling: 'Ceiling', wall: 'One wall' }[c.part]}: ` +
        (c.sample
          ? c.sample.toLowerCase() + (c.color ? ', other colour' : '')
          : c.color
            ? 'new colour'
            : 'other shine or pattern') +
        where(c.rooms)
      )
    case 'add':
      return `Add ${(c.count ?? 1) > 1 ? `${c.count} × ` : ''}${KINDS[c.kind].name.toLowerCase()}${where([c.room])}`
    case 'move':
      return `Move ${what([c.object])}`
    case 'change': {
      const did = [
        c.color && 'colour',
        c.size && 'size',
        c.rotation !== undefined && 'direction',
        (c.rough ?? c.polish) !== undefined && 'shine',
        LAMP.some((k) => c[k] !== undefined) && 'light',
      ].filter(Boolean)
      return `${upper(what(c.objects))}: ${did.join(' and ')}`
    }
    case 'replace':
      return `Replace ${what(c.objects)} by ${KINDS[c.kind].name.toLowerCase()}`
    case 'remove':
      return `Remove ${what(c.objects)}`
    case 'light':
      return `Light: ${[c.preset && PRESET[c.preset], c.sun !== undefined && 'strength of the sun', c.ambient !== undefined && 'light all around'].filter(Boolean).join(', ')}`
    case 'trim':
      return `Ceiling and skirting: ${[
        c.cove !== undefined && (c.cove ? 'hidden light strip' : 'no light strip'),
        c.downlights !== undefined && (c.downlights ? 'ceiling spots' : 'no ceiling spots'),
        c.skirting && 'skirting colour',
        c.beam && 'beam colour',
      ]
        .filter(Boolean)
        .join(', ')}${where(c.rooms)}`
    case 'resize':
      return `Size of ${room(s, c.room).name}: ${[
        c.length && `${formatLength(c.length, s.units)} long`,
        c.width && `${formatLength(c.width, s.units)} wide`,
        c.height && `${formatLength(c.height, s.units)} high`,
      ]
        .filter(Boolean)
        .join(', ')}`
  }
}
/**
 * Carries out commands one after the other. One that no longer fits, because an earlier one changed the design, is
 * left out and reported, and the rest goes on.
 */
export function carryOutAll(s: Scene, commands: Command[]): { scene: Scene; skipped: number[]; texts: string[] } {
  const skipped: number[] = [],
    texts: string[] = []
  commands.forEach((c, i) => {
    if (faultIn(c, s)) {
      texts.push('Left out, because it no longer fits')
      return void skipped.push(i)
    }
    texts.push(describe(c, s))
    const next = carryOut(s, c)
    if (next.rooms.every((r) => edges(r.points).length >= 3)) s = next
    else skipped.push(i)
  })
  return { scene: s, skipped, texts }
}
