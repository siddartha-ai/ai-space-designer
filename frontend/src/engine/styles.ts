// Ten interior styles, and how a room is brought into one of them. Its size, doors, windows, stairs and locked pieces
// are never touched, and furniture keeps its place.
import { carryOutAll, type Command } from './commands'
import { boundsOf, overlap } from './geometry'
import { givesLight } from './lamps'
import { LIBRARY } from './library'
import { doorways, fitsIn, footprint } from './plan'
import { mainWall } from './reading'
import { KINDS, PLAIN_TRIM, sizeOf, type Kind, type Room, type Scene, type SceneObject, type Time } from './scene'
import { roleOf, stands, type Role } from './use'

export interface Style {
  name: string
  /** What makes it this style */
  say: string
  floor: string
  walls: string
  /** The wall behind the main piece */
  accent?: string
  ceiling: string
  skirting: string
  cove: boolean
  downlights: boolean
  light: Time
  kelvin: number
  /** Colours of cloth: large pieces, chairs, and one accent */
  cloth: [string, string, string]
  pieces: Partial<Record<Role, Kind>>
}
export const STYLES = {
  minimalist: {
    name: 'Minimalist',
    say: 'Pale wood, plain white and few colours. Every piece has room around it.',
    floor: 'Pale ash planks',
    walls: 'Clean white',
    ceiling: 'Clean white',
    skirting: '#f7f6f3',
    cove: false,
    downlights: true,
    light: 'day',
    kelvin: 3500,
    cloth: ['#d9d6d1', '#c4c0ba', '#8c8a86'],
    pieces: { bed: 'bed', sofa: 'sofa', easy: 'armchair', low: 'coffeetable', table: 'smalldining', chair: 'shellchair', night: 'drawerside', wardrobe: 'slidingwardrobe', floorlamp: 'readinglamp', toplamp: 'globelamp', hanging: 'globes', rug: 'rug', picture: 'abstractart', curtain: 'sheer', shelf: 'openshelf' }, // prettier-ignore
  },
  luxury: {
    name: 'Modern luxury',
    say: 'Polished marble, soft plaster, velvet and brass, with light hidden in the ceiling.',
    floor: 'Polished white marble',
    walls: 'Clay plaster',
    accent: 'Walnut wall panels',
    ceiling: 'Warm white',
    skirting: '#f3ece2',
    cove: true,
    downlights: true,
    light: 'golden',
    kelvin: 2800,
    cloth: ['#cfc2b0', '#6a5a4c', '#254a47'],
    pieces: { bed: 'channelbed', sofa: 'velvetsofa', easy: 'buttonchair', low: 'marblecoffee', table: 'walnutround', chair: 'velvetchair', night: 'nightstand', drawers: 'sideboard', wardrobe: 'mirrorwardrobe', floorlamp: 'readinglamp', toplamp: 'globelamp', hanging: 'brassglobe', rug: 'creamrug', picture: 'goldart', curtain: 'curtain' }, // prettier-ignore
  },
  scandinavian: {
    name: 'Scandinavian',
    say: 'Pale wood, warm white, soft grey blue and plenty of daylight.',
    floor: 'Pale ash planks',
    walls: 'Warm white',
    ceiling: 'Clean white',
    skirting: '#fbf8f2',
    cove: false,
    downlights: false,
    light: 'morning',
    kelvin: 3000,
    cloth: ['#d5d2ca', '#a3b4c4', '#c99a4b'],
    pieces: { bed: 'woodbed', single: 'postbed', sofa: 'sofa', easy: 'armchair', low: 'roundcoffee', table: 'roundtable', chair: 'shellchair', night: 'pinenight', drawers: 'weavesideboard', shelf: 'laddershelf', wardrobe: 'slidingwardrobe', floorlamp: 'lamp', toplamp: 'turnlamp', hanging: 'globes', rug: 'juterug', picture: 'leafart', curtain: 'sheer' }, // prettier-ignore
  },
  industrial: {
    name: 'Industrial',
    say: 'Concrete, bare brick, leather and black metal, as in an old workshop.',
    floor: 'Polished concrete',
    walls: 'Grey plaster',
    accent: 'Red brick',
    ceiling: 'Concrete',
    skirting: '#2b2829',
    cove: false,
    downlights: false,
    light: 'day',
    kelvin: 2700,
    cloth: ['#5f5e5d', '#4a4848', '#a5684a'],
    pieces: { bed: 'walnutbed', sofa: 'leathersofa', easy: 'leatherarmchair', low: 'coffeetable', table: 'diningtable', chair: 'woodchair', stool: 'metalstool', night: 'nightstand', shelf: 'openshelf', wardrobe: 'wardrobe', floorlamp: 'lamp', hanging: 'barlight', rug: 'persianrug', picture: 'abstractart', curtain: 'curtain' }, // prettier-ignore
  },
  contemporary: {
    name: 'Contemporary',
    say: 'Large pale tiles, grey plaster, clean lines and one dark accent.',
    floor: 'White porcelain, large',
    walls: 'Grey plaster',
    ceiling: 'Clean white',
    skirting: '#403d3e',
    cove: true,
    downlights: true,
    light: 'day',
    kelvin: 3300,
    cloth: ['#8f8c88', '#bdb8b0', '#2c3a55'],
    pieces: { bed: 'velvetbed', sofa: 'cornersofa', easy: 'swivelchair', low: 'marblecoffee', table: 'walnutround', chair: 'chair', night: 'drawerside', drawers: 'sideboard', wardrobe: 'mirrorwardrobe', floorlamp: 'readinglamp', toplamp: 'globelamp', hanging: 'globes', rug: 'georug', picture: 'abstractart', curtain: 'sheer' }, // prettier-ignore
  },
  indian: {
    name: 'Traditional Indian',
    say: 'Terracotta, ochre walls, dark carved wood and deep red cloth.',
    floor: 'Terracotta',
    walls: 'Ochre',
    ceiling: 'Warm white',
    skirting: '#5f4636',
    cove: false,
    downlights: false,
    light: 'golden',
    kelvin: 2600,
    cloth: ['#8f3b2e', '#c98a3a', '#6d1a29'],
    pieces: { bed: 'walnutbed', single: 'postbed', sofa: 'velvetsofa', easy: 'loungechair', low: 'coffeetable', table: 'diningtable', chair: 'woodchair', night: 'nightstand', drawers: 'weavesideboard', wardrobe: 'wardrobe', floorlamp: 'lamp', toplamp: 'tablelamp', hanging: 'chandelier', rug: 'persianrug', picture: 'goldart', curtain: 'curtain' }, // prettier-ignore
  },
  japandi: {
    name: 'Japandi',
    say: 'Oak, clay plaster, low furniture and earthy greys. Calm, with little on show.',
    floor: 'Oak planks',
    walls: 'Clay plaster',
    accent: 'Oak wall panels',
    ceiling: 'Warm white',
    skirting: '#c4a27c',
    cove: true,
    downlights: false,
    light: 'morning',
    kelvin: 2800,
    cloth: ['#cfc7ba', '#8f9583', '#5f6157'],
    pieces: { bed: 'woodbed', sofa: 'loveseat', easy: 'loungechair', low: 'roundcoffee', table: 'roundtable', chair: 'woodchair', night: 'pinenight', drawers: 'weavesideboard', shelf: 'laddershelf', wardrobe: 'slidingwardrobe', floorlamp: 'lamp', toplamp: 'turnlamp', hanging: 'pendant', rug: 'juterug', picture: 'leafart', curtain: 'sheer' }, // prettier-ignore
  },
  mediterranean: {
    name: 'Mediterranean',
    say: 'Terracotta underfoot, white plaster, woven lamps and the blue of the sea.',
    floor: 'Terracotta',
    walls: 'Warm white',
    accent: 'Pink plaster',
    ceiling: 'Warm white',
    skirting: '#d8cbbb',
    cove: false,
    downlights: false,
    light: 'golden',
    kelvin: 2800,
    cloth: ['#ece4d6', '#3f6b8c', '#c98a3a'],
    pieces: { bed: 'woodbed', sofa: 'sofa', easy: 'armchair', low: 'roundcoffee', table: 'roundtable', chair: 'woodchair', night: 'pinenight', drawers: 'weavesideboard', floorlamp: 'lamp', toplamp: 'tablelamp', hanging: 'pendant', rug: 'juterug', picture: 'seaart', curtain: 'sheer' }, // prettier-ignore
  },
  rustic: {
    name: 'Rustic',
    say: 'Dark oak, clay walls, a wall of split stone and low warm light.',
    floor: 'Smoked oak planks',
    walls: 'Clay plaster',
    accent: 'Split stone',
    ceiling: 'Warm white',
    skirting: '#6b4a35',
    cove: false,
    downlights: false,
    light: 'golden',
    kelvin: 2500,
    cloth: ['#b5a48e', '#6b4a35', '#4b5a4a'],
    pieces: { bed: 'walnutbed', sofa: 'leathersofa', easy: 'leatherarmchair', low: 'coffeetable', table: 'diningtable', chair: 'woodchair', stool: 'stool', night: 'nightstand', drawers: 'wooddresser', shelf: 'bookcase', wardrobe: 'wardrobe', floorlamp: 'lamp', toplamp: 'tablelamp', hanging: 'pendant', rug: 'persianrug', picture: 'leafart', curtain: 'curtain' }, // prettier-ignore
  },
  artdeco: {
    name: 'Art Deco',
    say: 'Checkerboard floor, navy walls, buttoned velvet and gold.',
    floor: 'Black and white checkerboard',
    walls: 'Navy',
    ceiling: 'Warm white',
    skirting: '#f3ece2',
    cove: true,
    downlights: false,
    light: 'golden',
    kelvin: 2700,
    cloth: ['#254a47', '#c99a4b', '#6d1a29'],
    pieces: { bed: 'channelbed', sofa: 'velvetsofa', easy: 'buttonchair', low: 'marblecoffee', table: 'walnutround', chair: 'velvetchair', night: 'nightstand', drawers: 'sideboard', wardrobe: 'mirrorwardrobe', floorlamp: 'readinglamp', toplamp: 'globelamp', hanging: 'chandelier', rug: 'georug', picture: 'goldart', curtain: 'curtain' }, // prettier-ignore
  },
} satisfies Record<string, Style>
export type StyleKey = keyof typeof STYLES
export const STYLE_KEYS = Object.keys(STYLES) as StyleKey[]
export const colourOf = (sample: string) => LIBRARY.find((s) => s.name === sample)!.color
/** The five colours that show a style at a glance */
export const palette = (y: Style) => [colourOf(y.floor), colourOf(y.accent ?? y.walls), ...y.cloth]

/** The colour that a piece takes in a style, or null when it keeps its own */
export function clothOf(y: Style, kind: Kind): string | null {
  if (!KINDS[kind].tint) return null
  const role = roleOf(kind)
  if (role === 'bed' || role === 'single' || role === 'sofa') return y.cloth[0]
  if (role === 'easy' || role === 'chair' || role === 'set' || kind === 'bench') return y.cloth[1]
  if (kind === 'pouf' || kind === 'ottoman' || kind === 'plainrug' || kind === 'art') return y.cloth[2]
  // curtains go with the walls, lighter than the furniture
  if (role === 'curtain') return y.walls === 'Navy' ? y.cloth[1] : '#e6ddd0'
  return kind === 'counter' ? y.skirting : null
}

export interface StyleParts {
  surfaces: boolean
  colours: boolean
  furniture: boolean
  light: boolean
}
export const ALL_PARTS: StyleParts = { surfaces: true, colours: true, furniture: true, light: true }
const WET = /bath|toilet|shower|\bwc\b|washroom|laundry|kitchen/i

/** How many other pieces and doorways something stands in */
export const clashes = (s: Scene, o: SceneObject) =>
  stands(o)
    ? s.objects.filter(
        (q) => q.id !== o.id && q.room_id === o.room_id && stands(q) && overlap(footprint(q), footprint(o)),
      ).length +
      doorways(
        s,
        s.rooms.find((r) => r.id === o.room_id)!,
      ).filter((d) => overlap(d, footprint(o))).length
    : 0

/** Bedside tables, and what stands on them, go out or in with the width of the bed. */
function makeWay(s: Scene, was: SceneObject, now: SceneObject): Scene {
  const a = (was.rotation * Math.PI) / 180,
    by = (sizeOf(now).w - sizeOf(was).w) / 2,
    half = sizeOf(was).w / 2
  return {
    ...s,
    objects: s.objects.map((o) => {
      const u = (o.x - was.x) * Math.cos(a) - (o.z - was.z) * Math.sin(a),
        v = (o.x - was.x) * Math.sin(a) + (o.z - was.z) * Math.cos(a)
      if (o.id === was.id || o.locked || o.room_id !== was.room_id || KINDS[o.kind].w > 0.75) return o
      if (Math.abs(u) < half || Math.abs(u) > half + 0.55 || v > 0 || v < -sizeOf(was).d / 2 - 0.3) return o
      if (KINDS[o.kind].place === 'ceiling') return o
      const out = Math.sign(u) * by
      return { ...o, x: +(o.x + Math.cos(a) * out).toFixed(3), z: +(o.z - Math.sin(a) * out).toFixed(3) }
    }),
  }
}

/**
 * The design with these rooms in another style. `kept` holds pieces that stay as they are, because the one that goes
 * with the style does not fit in their place.
 */
export function restyle(s: Scene, rooms: string[], key: StyleKey, parts: StyleParts): { scene: Scene; kept: Kind[] } {
  const y: Style = STYLES[key],
    kept: Kind[] = [],
    mine = (x: Scene) => x.objects.filter((o) => rooms.includes(o.room_id) && !o.locked)
  if (parts.furniture)
    for (const o of mine(s)) {
      const role = roleOf(o.kind),
        to = role && y.pieces[role]
      if (!to || to === o.kind) continue
      const swapped = carryOutAll(s, [{ op: 'replace', objects: [o.id], kind: to }]).scene,
        now = swapped.objects.find((x) => x.id === o.id),
        room = s.rooms.find((r) => r.id === o.room_id)!,
        after = now && role === 'bed' ? makeWay(swapped, o, now) : swapped,
        pushed = after.objects.filter((x) => !swapped.objects.includes(x))
      const bad = (x: SceneObject) =>
        !fitsIn(room.points, x) ||
        clashes(after, x) >
          clashes(
            s,
            s.objects.find((q) => q.id === x.id)!,
          )
      if (!now || [now, ...pushed].some(bad)) {
        kept.push(o.kind)
        continue
      }
      // a curtain that was made narrower for its place stays so
      if (role === 'curtain' && o.scale) now.scale = o.scale
      // a lamp that stood on it stands on the new one
      const top = sizeOf(o).h,
        box = boundsOf(footprint(o))
      s = {
        ...after,
        objects: after.objects.map((x) =>
          x.id !== o.id && x.room_id === o.room_id && !x.locked && top > 0.2 && Math.abs(x.y - top) < 0.03 && !/hang|ceiling/.test(KINDS[x.kind].place) && x.x > box.x0 && x.x < box.x1 && x.z > box.z0 && x.z < box.z1 // prettier-ignore
            ? { ...x, y: +sizeOf(now).h.toFixed(3) }
            : x,
        ),
      }
    }
  const todo: Command[] = []
  if (parts.surfaces) {
    const wet = rooms.filter((id) => WET.test(s.rooms.find((r) => r.id === id)!.name)),
      dry = rooms.filter((id) => !wet.includes(id)),
      stone = /marble|porcelain|terracotta|checker/i.test(y.floor)
    // wood and bare concrete do not belong where water is
    if (wet.length)
      todo.push({ op: 'finish', rooms: wet, part: 'floor', sample: stone ? y.floor : 'White porcelain, large' })
    if (dry.length) todo.push({ op: 'finish', rooms: dry, part: 'floor', sample: y.floor })
    todo.push(
      { op: 'finish', rooms, part: 'walls', sample: y.walls },
      { op: 'finish', rooms, part: 'ceiling', sample: y.ceiling },
    )
    const beams = rooms.filter((id) => s.rooms.find((r) => r.id === id)!.trim?.beam)
    if (beams.length) todo.push({ op: 'trim', rooms: beams, beam: colourOf(y.walls) })
    todo.push({ op: 'trim', rooms, skirting: y.skirting })
    if (y.accent)
      for (const id of dry)
        if (s.rooms.find((r) => r.id === id)!.use !== 'hallway')
          todo.push({ op: 'finish', rooms: [id], part: 'wall', wall: mainWall(s, id, 0), sample: y.accent })
  }
  if (parts.colours)
    for (const o of mine(s)) {
      const color = clothOf(y, o.kind)
      if (color && color !== o.color) todo.push({ op: 'change', objects: [o.id], color })
    }
  if (parts.light) {
    todo.push({ op: 'light', preset: y.light }, { op: 'trim', rooms, cove: y.cove, downlights: y.downlights })
    const lamps = mine(s).filter((o) => givesLight(o.kind))
    if (lamps.length) todo.push({ op: 'change', objects: lamps.map((o) => o.id), lamp_kelvin: y.kelvin })
  }
  const { scene } = carryOutAll(s, todo),
    // a painted dado is part of the old look, and becomes a plain skirting board
    low = (r: Room): Room =>
      parts.surfaces && rooms.includes(r.id) && r.trim && r.trim.skirting.height > 0.2
        ? { ...r, trim: { ...r.trim, skirting: { ...r.trim.skirting, height: PLAIN_TRIM.skirting.height } } }
        : r
  return { scene: { ...scene, rooms: scene.rooms.map(low) }, kept }
}
