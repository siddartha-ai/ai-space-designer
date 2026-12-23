// Reads simple requests without an AI, such as "change the floor to white marble and add warm lighting". It knows the
// words in the finish library and the furniture list, a set of colours, light, and a few styles. It answers with the same commands
// as an AI does, and says so when it does not understand a part.
import type { Answer, Command, Part } from './commands'
import { area, edges } from './geometry'
import { givesLight } from './lamps'
import { samples, type Place, type Sample } from './library'
import { STYLES } from './styles'
import { KIND_KEYS, KINDS, sizeOf, type Kind, type Room, type Scene, type Selection, type Time } from './scene'

export const COLOURS: Record<string, string> = {
  'off white': '#f3ece2',
  'dark green': '#2f4a3f',
  'dark blue': '#2c3a55',
  'light blue': '#bccbd8',
  'light grey': '#cfccc7',
  'dark grey': '#4a4848',
  'dusty blue': '#a3b4c4',
  white: '#f7f6f3',
  cream: '#f1e6d2',
  beige: '#dfcfb8',
  sand: '#d8c4a3',
  brown: '#7a5a43',
  terracotta: '#bd6746',
  orange: '#cf7a45',
  yellow: '#e2bf62',
  ochre: '#c99a4b',
  gold: '#c09a55',
  red: '#a33a35',
  wine: '#6d1a29',
  burgundy: '#6d1a29',
  pink: '#e3b7ae',
  blush: '#ecd2c7',
  purple: '#6f5577',
  lilac: '#c3b3cf',
  navy: '#2c3a55',
  blue: '#5f7f9e',
  teal: '#2f6f73',
  turquoise: '#5fa8a3',
  green: '#6f8767',
  sage: '#b3bda6',
  olive: '#7d7d4f',
  grey: '#a7a5a1',
  charcoal: '#403d3e',
  black: '#262425',
}
const COUNTS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  eight: 8,
  ten: 10,
  some: 2,
  few: 3,
}

interface Look {
  words: RegExp
  say: string
  floor: string
  walls: string
  light: Time
  trim: Partial<Extract<Command, { op: 'trim' }>>
  add: { bed?: Kind[]; other: Kind[] }
}
const LOOKS: Look[] = [
  {
    words: /luxur|elegant|glamor|five.?star|premium|expensive|classy/,
    say: 'Polished marble, soft plaster and hidden light give it a calm, expensive look.',
    floor: 'Polished white marble',
    walls: 'Clay plaster',
    light: 'golden',
    trim: { cove: true, downlights: true },
    add: { bed: ['creamrug', 'goldart'], other: ['marblecoffee', 'creamrug', 'goldart'] },
  },
  {
    words: /minimal|clean look|simple look|uncluttered/,
    say: 'Pale wood, clean white walls and even daylight keep it quiet.',
    floor: 'Pale ash planks',
    walls: 'Clean white',
    light: 'day',
    trim: { cove: false, downlights: true, skirting: '#f7f6f3' },
    add: { bed: [], other: [] },
  },
  {
    words: /scandi|nordic|hygge/,
    say: 'Pale wood, warm white and natural textures make it light and friendly.',
    floor: 'Pale ash planks',
    walls: 'Warm white',
    light: 'morning',
    trim: { cove: false },
    add: { bed: ['juterug', 'plant'], other: ['juterug', 'plant', 'tablelamp'] },
  },
  {
    words: /industrial|loft|warehouse/,
    say: 'Concrete and brick with dark metal light give it a loft feel.',
    floor: 'Polished concrete',
    walls: 'Red brick',
    light: 'day',
    trim: { cove: false, downlights: false, skirting: '#2b2829' },
    add: { bed: ['tracklight'], other: ['tracklight', 'openshelf'] },
  },
  {
    words: /cosy|cozy|warm (and|look|feel)|homely|inviting|snug/,
    say: 'Honey oak, clay walls and low warm light make it feel close and warm.',
    floor: 'Honey oak planks',
    walls: 'Clay plaster',
    light: 'evening',
    trim: { cove: true },
    add: { bed: ['lamp', 'creamrug'], other: ['lamp', 'creamrug', 'plant'] },
  },
  {
    words: /modern|contemporary|sleek/,
    say: 'Large pale tiles, plain walls and clean lines of light make it modern.',
    floor: 'White porcelain, large',
    walls: 'Grey plaster',
    light: 'day',
    trim: { cove: true, downlights: true, skirting: '#403d3e' },
    add: { bed: ['abstractart'], other: ['abstractart', 'plant'] },
  },
  ...(
    [
      [/japandi|wabi|zen\b/, 'japandi'],
      [/\bindian\b/, 'indian'],
      [/mediterranean|\bgreek\b|tuscan/, 'mediterranean'],
      [/rustic|farmhouse|chalet|cabin/, 'rustic'],
      [/art ?deco|gatsby/, 'artdeco'],
    ] as const
  ).map(([words, key]): Look => {
    const y = STYLES[key]
    return {
      words,
      say: y.say,
      floor: y.floor,
      walls: y.walls,
      light: y.light,
      trim: { cove: y.cove, downlights: y.downlights, skirting: y.skirting },
      add: { bed: [y.pieces.rug, y.pieces.picture], other: [y.pieces.rug, y.pieces.picture] },
    }
  }),
]

const FILLER = new Set(
  (
    'the a an to of in on at with and it its this that these those my our your me i we want need would like please can could you make change turn set use put ' +
    'have has be is are into for from all every whole room rooms some more new look looking style colour color colored coloured ' +
    'material finish surface instead give let add place get here there should wanna just really very nice good tiles tile'
  ).split(' '),
)
const WHAT: Record<Part, string> = {
  floor: 'What would you like on the floor? For example white marble, oak herringbone or terrazzo.',
  walls: 'What would you like on the walls? For example beige paint, oak panels or white brick.',
  wall: 'What would you like on this wall? For example beige paint, oak panels or white brick.',
  ceiling: 'What would you like on the ceiling? For example white paint or wood.',
}
const words = (t: string): string[] => t.toLowerCase().match(/[a-z0-9']+/g) ?? []
const single = (w: string) =>
  w.length > 3 && w.endsWith('ies')
    ? w.slice(0, -3) + 'y'
    : /(sh|ch|x|ss)es$/.test(w)
      ? w.slice(0, -2)
      : w.length > 3 && w.endsWith('s') && !/(ss|us)$/.test(w)
        ? w.slice(0, -1)
        : w
const colourIn = (t: string) =>
  Object.keys(COLOURS).find((c) => new RegExp(`\\b${c.replace('grey', 'gr[ea]y')}\\b`).test(t))

/** The finish whose name says most of what was asked. */
function finishIn(t: string, place: Place): Sample | null {
  const asked = words(t)
    .map(single)
    .filter((w) => w !== 'wall' && w !== 'floor')
    .map((w) => (w === 'gray' ? 'grey' : w === 'wooden' || w === 'timber' ? 'wood' : w === 'bricks' ? 'brick' : w))
  let best: Sample | null = null,
    top = 0
  for (const s of samples(place)) {
    const name = words(s.name).map(single),
      more = [...words(s.shelf), s.material].map(single)
    if (s.material === 'paint' && !/paint/.test(t)) continue
    const own = name.filter((w) => asked.includes(w) && w !== 'and'),
      kind = own.filter((w) => !Object.hasOwn(COLOURS, w) && !/^(large|pale|dark|light|warm|clean)$/.test(w))
    const hits = own.length * 2 + (more.some((w) => asked.includes(w) && !Object.hasOwn(COLOURS, w)) ? 1 : 0)
    // a colour alone is not a material
    if (!kind.length && !more.some((w) => asked.includes(w) && w !== 'plaster' && w !== 'metal' && w !== 'cloth'))
      continue
    const score = hits - name.length * 0.1
    if (score > top) [best, top] = [s, score]
  }
  return best
}
/** The furniture that is meant, and how sure that is. */
export function kindIn(t: string, among: Kind[] = KIND_KEYS): Kind | null {
  const asked = words(t)
    .map(single)
    .filter((w) => (!FILLER.has(w) || w === 'light') && !/^\d+$/.test(w))
  let best: Kind | null = null,
    top = 0
  for (const k of among) {
    // "dining table with 4 chairs" is a table
    const name = words(KINDS[k].name.replace(/ (with|on) .*/, '')).map(single),
      more = words(KINDS[k].words).map(single),
      last = name.at(-1)!
    let score = 0
    for (const w of asked) score += name.includes(w) ? (w === last ? 3 : 2) : more.includes(w) ? 1.2 : 0
    // "lamp" and "table" are both in "table lamp": the thing itself comes last
    if (asked.length && last === asked.at(-1)) score += 1
    score -= name.length * 0.15
    if (score > top) [best, top] = [k, score]
  }
  return top >= 0.8 ? best : null
}

export interface Asked {
  message: string
  scene: Scene
  /** The room they are looking at */
  room?: string
  picked?: Selection | null
}
const HELP = [
  'Change the floor to white marble',
  'Make the walls beige and add warm lighting',
  'Make this room luxurious',
  'Add a plant and a floor lamp',
]
export const FIRST_IDEAS = HELP

export function readRequest({ message, scene, room: near, picked }: Asked): Answer {
  const commands: Command[] = [],
    lost: string[] = [],
    said: string[] = []
  let question = null as string | null
  const text = message
    .toLowerCase()
    .replace(/[“”"]/g, '')
    .replace(/\bcenter\b/g, 'centre')
  const here = scene.rooms.find((r) => r.id === near) ?? scene.rooms[0]
  if (!here) return { reply: 'There is no room in the design yet. Add one first, then ask again.', commands, ideas: [] }
  const named = scene.rooms.filter((r) => r.name.length > 2 && text.includes(r.name.toLowerCase())),
    all =
      /\b(every|all)( the)? rooms?\b|\beverywhere\b|\bwhole (house|hotel|building|place|cafe|home|office|restaurant)\b/.test(
        text,
      ),
    rooms: Room[] = all ? scene.rooms : named.length ? named : [here],
    ids = rooms.map((r) => r.id)
  const inRooms = scene.objects.filter((o) => ids.includes(o.room_id)),
    thing = picked?.type === 'object' ? scene.objects.find((o) => o.id === picked.id) : undefined

  let part: Part | null = null
  // "black and white" stays together, everything else around an "and" is a request of its own
  const tone = `(?:${Object.keys(COLOURS).join('|')})`
  const clauses = text
    .replace(new RegExp(`\\b(${tone}) and (?=${tone}\\b)`, 'g'), '$1 & ')
    .split(/[.!?;,\n]+|\b(?:and|then|also)\b/)
    .map((c) => c.trim())
    .filter(Boolean)
  // "the walls and the floor white": the first waits for what the second says
  let waiting: Part[] = []
  for (const clause of clauses) if (!read(clause)) lost.push(clause)

  if (waiting.length) question = WHAT[waiting[0]]

  function read(c: string): boolean {
    const colour = colourIn(c),
      look = LOOKS.find((l) => l.words.test(c)),
      removing = /\b(remove|delete|get rid|take (out|away)|without|clear)\b/.test(c)
    const turning = /\bturn (it |them |the |all )?.*\b(on|off)\b|\bswitch\b.*\b(on|off)\b/.test(c)
    const target: Part | null = /\bfloor(ing|s)?\b(?! lamp)/.test(c)
      ? 'floor'
      : /\bceiling\b(?! (lamp|light|spot))/.test(c)
        ? 'ceiling'
        : /\b(this|that|one) wall\b/.test(c) && picked?.type === 'wall'
          ? 'wall'
          : /\bwalls?\b(?! (lamp|clock|shelf|light))/.test(c)
            ? 'walls'
            : null

    if (turning && /\b(light|lamp)/.test(c)) {
      const lamps = (thing && givesLight(thing.kind) ? [thing] : inRooms).filter((o) => givesLight(o.kind) && !o.locked)
      if (!lamps.length) return tell('There is no lamp to switch in this room.')
      commands.push({ op: 'change', objects: lamps.map((o) => o.id), lamp_on: !/\boff\b/.test(c) })
      return true
    }
    const swap = c.match(/\b(?:replace|swap|change|exchange)\b (.+?) (?:with|for|by|to|into) (.+)/)
    if (swap && !target) {
      const to = kindIn(swap[2]),
        old = /^(this|it|that)\b/.test(swap[1]) ? (thing ? [thing] : []) : matching(swap[1])
      if (to && old.length) {
        commands.push({ op: 'replace', objects: old.map((o) => o.id), kind: to })
        return true
      }
      if (to) return tell(`There is no ${swap[1].replace(/^the /, '')} in this room.`)
    }
    if (removing) {
      const old =
        thing && /\b(this|it|that)\b/.test(c)
          ? [thing]
          : /\b(everything|all( the)? furniture|the furniture)\b/.test(c)
            ? inRooms.filter((o) => !o.locked)
            : matching(c)
      if (!old.length) return tell('I could not find that in this room.')
      if (old.some((o) => o.locked)) return tell('That is locked in place. Unlock it first.')
      commands.push({ op: 'remove', objects: old.map((o) => o.id) })
      return true
    }
    if (target) {
      if (look) style(look)
      part = target
      return surface(c, target, colour)
    }
    if (look && !kindIn(c.replace(look.words, ''))) return style(look)
    if (
      /\b(light|lighting|lights|lit|sun|sunlight|daylight|evening|night|morning|sunset|golden hour|bright(er)?|dark(er)?|dim|warm(er)?|cool(er)?)\b/.test(
        c,
      ) &&
      light(c)
    )
      return true
    if (/\b(this|it|that)\b/.test(c) && colour) {
      if (thing) {
        if (thing.locked) return tell('That is locked in place. Unlock it first.')
        if (!KINDS[thing.kind].tint) return tell(`The ${KINDS[thing.kind].name.toLowerCase()} has only its own colour.`)
        commands.push({ op: 'change', objects: [thing.id], color: COLOURS[colour] })
        return true
      }
      if (picked?.type === 'wall') return surface(c, 'wall', colour)
    }
    // "marble tiles" says what, not where: these belong on a floor
    if (
      /\b(tiles?|tiling|planks?|parquet|carpet|marble|terrazzo|herringbone|hexagon)\b/.test(c) &&
      !/\btables?\b/.test(c) &&
      finishIn(c, 'floor')
    )
      return surface(c, 'floor', colour)
    if (/\b(panels|panelling|wallpaper|brick)\b/.test(c)) return surface(c, 'walls', colour)
    if (/\b(wood|wooden)\b/.test(c) && /\bfurniture\b/.test(c))
      return furnish(['wooddresser', 'pinenight'], ['roundcoffee', 'sideboard', 'loungechair'])
    if (/\bfurniture\b/.test(c)) return furnish(['wooddresser', 'armchair'], ['sofa', 'coffeetable', 'plant'])
    const kind = kindIn(c)
    if (kind) {
      const adding = /\b(add|put|place|want|need|with|give|bring|include|more|another)\b/.test(c)
      const there = matching(c)
      if (colour && !adding && there.length) {
        const dyed = there.filter((o) => KINDS[o.kind].tint && !o.locked)
        if (!dyed.length) return tell(`The ${KINDS[there[0].kind].name.toLowerCase()} has only its own colour.`)
        commands.push({ op: 'change', objects: dyed.map((o) => o.id), color: COLOURS[colour] })
        return true
      }
      const size = /\b(bigger|larger|wider)\b/.test(c) ? 1.2 : /\b(smaller|narrower)\b/.test(c) ? 0.8 : 0
      if (size && there.length) {
        for (const o of there.filter((x) => !x.locked)) {
          const { w, h, d } = sizeOf(o),
            by = (v: number) => +(v * size).toFixed(3)
          commands.push({ op: 'change', objects: [o.id], size: [by(w), by(h), by(d)] })
        }
        return true
      }
      if (/^(curtain|sheer)$/.test(kind) && curtains(kind, colour)) return true
      const n = Math.min(
        12,
        Number(c.match(/\b\d+\b/)?.[0]) ||
          COUNTS[words(c).find((w) => w in COUNTS && w !== 'a' && w !== 'an') ?? 'a'] ||
          1,
      )
      for (const id of ids)
        commands.push({
          op: 'add',
          kind,
          room: id,
          ...(n > 1 ? { count: n } : {}),
          ...(colour && KINDS[kind].tint ? { color: COLOURS[colour] } : {}),
        })
      return true
    }
    // "and white" after "make the walls": the same surface again
    if (part && (colour || finishIn(c, part === 'floor' || part === 'ceiling' ? part : 'wall')))
      return surface(c, part, colour)
    if (colour && /\bpaint\b/.test(c)) return surface(c, 'walls', colour)
    if (look) return style(look)
    return false
  }
  /** One on each side of every window. */
  function curtains(kind: Kind, colour?: string) {
    const before = commands.length
    for (const r of rooms)
      for (const w of scene.openings.filter((o) => o.host === r.id && o.kind === 'window')) {
        const e = edges(r.points)[w.wall]
        for (const side of [-1, 1]) {
          const half = KINDS[kind].w / 2,
            t = Math.min(e.length - half, Math.max(half, w.offset + side * (w.width / 2 + half * 0.6))),
            off = KINDS[kind].d / 2 + 0.03
          commands.push({
            op: 'add',
            kind,
            room: r.id,
            x: +(e.a[0] + e.dir[0] * t - e.out[0] * off).toFixed(3),
            z: +(e.a[1] + e.dir[1] * t - e.out[1] * off).toFixed(3),
            rotation: Math.round((Math.atan2(-e.out[0], -e.out[1]) * 180) / Math.PI),
            ...(colour && KINDS[kind].tint ? { color: COLOURS[colour] } : {}),
          })
        }
      }
    return commands.length > before
  }
  function tell(t: string) {
    said.push(t)
    return true
  }
  /** What is in the room that fits the words, all of the best matching kind. */
  function matching(t: string) {
    const kinds = [...new Set(inRooms.map((o) => o.kind))],
      best = kindIn(t.replace(/\b(remove|delete|replace|take|away|out)\b/g, ''), kinds)
    if (!best) return []
    // "chairs" means every kind of chair
    const last = words(t)
        .map(single)
        .filter((w) => !FILLER.has(w))
        .at(-1),
      many = /s$/.test(words(t).at(-1) ?? ''),
      same = many ? kinds.filter((k) => single(words(KINDS[k].name).at(-1)!) === last) : []
    return inRooms.filter((o) => o.kind === best || same.includes(o.kind))
  }
  function surface(c: string, to: Part, colour?: string): boolean {
    const before = commands.length,
      also = waiting
    waiting = []
    cover(c, to, colour)
    if (commands.length > before) for (const w of also) cover(c, w, colour)
    else waiting = [...also, ...waiting]
    return true
  }
  function cover(c: string, to: Part, colour?: string): boolean {
    const place: Place = to === 'floor' || to === 'ceiling' ? to : 'wall',
      found = finishIn(c, place)
    const where = to === 'wall' && picked?.type === 'wall' ? { rooms: [picked.id], wall: picked.wall } : { rooms: ids }
    if (found) {
      const spoken = colour && !words(found.name).includes(colour) && !(colour === 'white' && /white/i.test(found.name))
      commands.push({
        op: 'finish',
        ...where,
        part: to,
        sample: found.name,
        ...(spoken ? { color: COLOURS[colour] } : {}),
      })
      return true
    }
    if (colour) {
      // a colour on a wall or ceiling is paint; a floor keeps its material
      commands.push({
        op: 'finish',
        ...where,
        part: to,
        ...(place === 'floor' ? {} : { sample: 'Clean white' }),
        color: COLOURS[colour],
      })
      return true
    }
    const shiny = /\b(shiny|glossy|gloss|polished|reflect)/.test(c),
      dull = /\b(matt?e?|dull)\b/.test(c)
    if (shiny || dull) {
      commands.push({ op: 'finish', ...where, part: to, rough: shiny ? 0.12 : 0.85, polish: shiny ? 0.7 : 0 })
      return true
    }
    waiting.push(to)
    return true
  }
  function light(c: string): boolean {
    const preset: Time | null = /\bnight\b/.test(c)
      ? 'night'
      : /\bevening\b/.test(c)
        ? 'evening'
        : /\b(sunset|golden)\b/.test(c)
          ? 'golden'
          : /\bmorning\b/.test(c)
            ? 'morning'
            : /\b(daylight|day light|daytime)\b/.test(c)
              ? 'day'
              : null
    if (preset) return !!commands.push({ op: 'light', preset })
    if (!/\b(light|lighting|lights|lit|room|it|brighter|darker|dim|lamps?)\b/.test(c)) return false
    // a lamp with a name of its own, such as "a warm floor lamp", is furniture
    if (
      /\b(add|put|place|want|need)\b/.test(c) &&
      /\b(lamps?|pendants?|chandelier|spots?|track|strip|sconce)\b/.test(c)
    )
      return false
    const lamps = inRooms.filter((o) => givesLight(o.kind) && !o.locked).map((o) => o.id),
      kelvin = /\bwarm/.test(c) ? 2700 : /\bcool|\bcold/.test(c) ? 5500 : null
    if (kelvin) {
      if (lamps.length) commands.push({ op: 'change', objects: lamps, lamp_on: true, lamp_kelvin: kelvin })
      else for (const id of ids) commands.push({ op: 'add', kind: 'lamp', room: id })
      commands.push({ op: 'trim', rooms: ids, cove: true })
      if (kelvin < 3000) commands.push({ op: 'light', preset: 'golden' })
      return true
    }
    const now = scene.lighting.ambient ?? 1
    if (/\bbright/.test(c))
      return !!commands.push({ op: 'light', preset: 'day', ambient: Math.min(3, +(now * 1.4).toFixed(2)) })
    if (/\b(dark|dim)/.test(c)) return !!commands.push({ op: 'light', ambient: +(now * 0.6).toFixed(2) })
    return false
  }
  function style(l: Look): boolean {
    commands.push({ op: 'finish', rooms: ids, part: 'floor', sample: l.floor })
    commands.push({ op: 'finish', rooms: ids, part: 'walls', sample: l.walls })
    const beam = rooms.some((r) => r.trim?.beam) ? { beam: samples('wall').find((s) => s.name === l.walls)!.color } : {}
    commands.push({ op: 'trim', rooms: ids, skirting: '#f3ece2', ...beam, ...l.trim })
    commands.push({ op: 'light', preset: l.light })
    said.push(l.say)
    return furnish(l.add.bed ?? [], l.add.other)
  }
  /** Adds a few pieces, leaving out what a room already has and rooms that are too small. */
  function furnish(bed: Kind[], other: Kind[]): boolean {
    for (const r of rooms) {
      const mine = scene.objects.filter((o) => o.room_id === r.id),
        flat = mine.some((o) => KINDS[o.kind].place === 'flat')
      const kinds = mine.some((o) => /bed/.test(o.kind) && KINDS[o.kind].d > 1.9) ? bed : other
      for (const kind of kinds)
        if (area(r.points) > 7 && !mine.some((o) => o.kind === kind) && !(flat && KINDS[kind].place === 'flat'))
          commands.push({ op: 'add', kind, room: r.id })
    }
    return true
  }

  if (question) return { reply: question, question, commands: [], ideas: [] }
  if (!commands.length)
    return {
      reply:
        said[0] ??
        'I did not understand that. In simple mode I know floors, walls, ceilings, light, furniture and a few styles.',
      commands,
      ideas: said.length ? [] : HELP.slice(0, 3),
    }
  const where = rooms.length > 1 ? ` in ${rooms.length} rooms` : scene.rooms.length > 1 ? ` in ${rooms[0].name}` : ''
  return {
    reply: [
      said.length ? said.join(' ') : `${commands.length > 1 ? 'Here are the changes' : 'Here is the change'}${where}.`,
      lost.length ? `I did not understand “${lost.join('” and “')}”.` : '',
    ]
      .filter(Boolean)
      .join(' '),
    commands,
    ideas: [],
  }
}
