// Mirrors backend/app/schemas/scene.py. Lengths are metres, angles degrees.
// Objects are placed relative to the centre of their room.
import PRODUCTS from './products.json'

export type Units = 'm' | 'ft' | 'in'
export interface Surface {
  material: MaterialKey
  color: string
  tile_cm: number
  /** 0 is like a mirror, 1 is dull. Left out: as the material is */
  rough?: number | null
  /** A clear, shiny coat on top, from 0 to 1 */
  polish?: number
  /** Size of the pattern, times its usual size */
  scale?: number
}
export type Point = [x: number, z: number]
/** `points` are the inside corners, clockwise on the plan. Wall i runs from corner i to the next. */
export interface Room {
  id: string
  name: string
  use: 'room' | 'hallway'
  level: number
  x: number
  z: number
  points: Point[]
  height: number
  floor: Surface
  walls: Surface
  ceiling: Surface
  /** Walls with a finish of their own, by wall number */
  own_walls?: Record<string, Surface>
  trim?: Trim
}
/** Joinery and light around the edges of a room. Sizes are metres. */
export interface Trim {
  skirting: { height: number; color: string }
  /** A beam along the top of the walls */
  beam?: { height: number; depth: number; color: string } | null
  /** A lowered edge with a hidden strip of light that shines on the ceiling */
  cove?: boolean
  downlights?: boolean
}
export const PLAIN_TRIM: Trim = { skirting: { height: 0.09, color: '#fbf6f2' } }
export const wallSurface = (r: Room, wall: number): Surface => r.own_walls?.[wall] ?? r.walls
export interface Partition {
  id: string
  room_id: string
  a: Point
  b: Point
}
export type OpeningKind = 'door' | 'window' | 'opening'
/** glass: a glass door. full: a window from floor to ceiling. */
export type OpeningStyle = 'standard' | 'double' | 'sliding' | 'glass' | 'full'
/** A hole in a wall. `offset` is measured from the start of the wall to the middle of the hole. */
export interface Opening {
  id: string
  kind: OpeningKind
  host: string
  wall: number
  offset: number
  width: number
  height: number
  sill: number
  style?: OpeningStyle
  /** Colour of the frame, white when left out */
  frame?: string | null
  /** Height of a bar across a window, from its foot */
  bar?: number | null
}
export interface Stairs {
  id: string
  room_id: string
  shape: 'straight' | 'u'
  x: number
  z: number
  rotation: 0 | 90 | 180 | 270
  width: number
}
export interface SceneObject {
  id: string
  kind: Kind
  room_id: string
  x: number
  y: number
  z: number
  rotation: number
  color: string | null
  /** Times its usual width, height and depth */
  scale?: [number, number, number]
  /** How dull or shiny its cloth or paint is, like the same fields of a surface */
  rough?: number | null
  polish?: number
  /** For things that give light */
  lamp?: Lamp | null
  /** Locked things cannot be moved, changed or removed by accident */
  locked?: boolean
}
export interface Lamp {
  /** null: on in the evening and at night */
  on: boolean | null
  /** Times its usual brightness */
  level: number
  kelvin: number
}
export const PLAIN_LAMP: Lamp = { on: null, level: 1, kelvin: 2900 }
export const TIMES = {
  morning: 'Morning',
  day: 'Daylight',
  golden: 'Golden hour',
  evening: 'Evening',
  night: 'Night',
} as const
export type Time = keyof typeof TIMES
export interface Lighting {
  preset: Time
  /** Strength of the sun and of the light from the sky, times what is usual */
  sun?: number
  ambient?: number
  /** Where the sun stands: degrees clockwise from the top of the plan, and above the horizon. null: chosen to suit the windows */
  turn?: number | null
  height?: number | null
}
export const isDark = (l: Lighting) => l.preset === 'evening' || l.preset === 'night'
export interface Scene {
  version: 2
  units: Units
  levels: { name: string }[]
  rooms: Room[]
  partitions: Partition[]
  openings: Opening[]
  stairs: Stairs[]
  objects: SceneObject[]
  lighting: Lighting
}
/** What the person has picked in the editor. For a wall, `id` is its room. */
export type Selection =
  | { type: 'room' | 'opening' | 'partition' | 'stairs' | 'object'; id: string }
  | { type: 'wall'; id: string; wall: number }

interface Material {
  name: string
  color: string
  /** Size of one tile in cm. 0 when the pattern has a fixed size */
  tile: number
}
const M = (name: string, color: string, tile = 0): Material => ({ name, color, tile })
export const MATERIALS = {
  marble: M('Marble', '#f1efec', 60),
  travertine: M('Travertine', '#dccbb0', 60),
  granite: M('Granite', '#8d8b8a', 60),
  slate: M('Slate', '#5b6167', 60),
  terrazzo: M('Terrazzo', '#ece4da'),
  tile: M('Plain tile', '#d9cfc4', 30),
  hexagon: M('Hexagon tile', '#eeeae4', 20),
  zellige: M('Handmade tile', '#4d8577', 10),
  terracotta: M('Terracotta', '#bd6746', 30),
  checker: M('Checkerboard', '#2b2829', 40),
  wood: M('Wood planks', '#bb8a58'),
  herringbone: M('Herringbone wood', '#ad7a4a'),
  concrete: M('Concrete', '#a7a5a1'),
  carpet: M('Carpet', '#a99c90'),
  paint: M('Paint', '#ecd2c7'),
  plaster: M('Clay plaster', '#d8cbbb'),
  brick: M('Brick', '#a3553f'),
  stone: M('Split stone', '#b5a48e'),
  subway: M('Subway tile', '#f3f1ec'),
  panel: M('Wood panelling', '#8a5a37'),
  oakpanel: M('Oak wall panels', '#a87a4c'),
  stripe: M('Striped wallpaper', '#c98a7d'),
  fabric: M('Fabric wall covering', '#c9bba8'),
  metal: M('Brushed metal', '#b9b7b4'),
} satisfies Record<string, Material>
export type MaterialKey = keyof typeof MATERIALS
export const FLOORS: MaterialKey[] = [
  'marble',
  'travertine',
  'granite',
  'slate',
  'terrazzo',
  'tile',
  'hexagon',
  'zellige',
  'terracotta',
  'checker',
  'wood',
  'herringbone',
  'concrete',
  'carpet',
]
export const WALLS: MaterialKey[] = [
  'paint',
  'plaster',
  'stripe',
  'fabric',
  'panel',
  'oakpanel',
  'wood',
  'brick',
  'stone',
  'concrete',
  'subway',
  'zellige',
  'tile',
  'hexagon',
  'marble',
  'travertine',
  'slate',
  'metal',
]
export const CEILINGS: MaterialKey[] = ['paint', 'plaster', 'wood', 'panel', 'oakpanel', 'concrete', 'fabric', 'metal']
export const surface = (material: MaterialKey, color?: string): Surface => ({
  material,
  color: color ?? MATERIALS[material].color,
  tile_cm: MATERIALS[material].tile,
})

/**
 * Where something goes. wall: on the floor with its back to a wall. ceiling: hangs from the ceiling.
 * hang: on a wall. flat: on the floor, under other things.
 */
export type Place = 'floor' | 'wall' | 'ceiling' | 'hang' | 'flat'
interface KindInfo {
  name: string
  group: string
  /** Other words people search for */
  words: string
  place: Place
  /** Width, height and depth in metres */
  w: number
  h: number
  d: number
  /** Its usual colour */
  color: string
  /** Has a part that can take another colour */
  tint?: number
}
// Pieces put together from several models or built in code. Everything else is a product with a model of its own.
const SETS = {
  georug: {
    name: 'Geometric rug',
    group: 'Decoration',
    words: 'carpet mat large beige triangle pattern',
    place: 'flat',
    w: 3,
    h: 0.018,
    d: 2.2,
    color: '#cbbfab',
  },
  plainrug: {
    name: 'Plain rug',
    group: 'Decoration',
    words: 'carpet mat small bedside',
    place: 'flat',
    w: 1.2,
    h: 0.018,
    d: 0.7,
    color: '#b9c4d4',
    tint: 1,
  },
  shelfset: {
    name: 'Floating shelf with things',
    group: 'Storage',
    words: 'wall board white cactus books picture',
    place: 'hang',
    w: 1.1,
    h: 0.4,
    d: 0.24,
    color: '#f1eee9',
  },
  bedsideset: {
    name: 'Floating cabinet with flowers',
    group: 'Beds',
    words: 'nightstand oak drawers wall books vase',
    place: 'hang',
    w: 0.62,
    h: 0.75,
    d: 0.4,
    color: '#c9a377',
  },
  cafeset: {
    name: 'Cafe table with 2 chairs',
    group: 'Tables',
    words: 'bistro restaurant marble',
    place: 'floor',
    w: 1.75,
    h: 0.85,
    d: 0.72,
    color: '#e9e6e1',
    tint: 1,
  },
  dining: {
    name: 'Dining table with 4 chairs',
    group: 'Tables',
    words: 'eat restaurant',
    place: 'floor',
    w: 1.65,
    h: 0.92,
    d: 2,
    color: '#a39687',
    tint: 1,
  },
  desk: {
    name: 'Desk with chair and laptop',
    group: 'Tables',
    words: 'work office computer',
    place: 'wall',
    w: 1.2,
    h: 0.96,
    d: 1.2,
    color: '#a7a3a4',
    tint: 1,
  },
  counter: {
    name: 'Counter',
    group: 'Storage',
    words: 'cafe bar reception coffee machine',
    place: 'wall',
    w: 3,
    h: 1.02,
    d: 0.75,
    color: '#8a5a37',
    tint: 1,
  },
  tv: {
    name: 'TV on a bench',
    group: 'Storage',
    words: 'television media',
    place: 'wall',
    w: 1.8,
    h: 1.25,
    d: 0.47,
    color: '#7d6a58',
  },
  shelf: {
    name: 'Bookcase with books',
    group: 'Storage',
    words: 'shelf',
    place: 'wall',
    w: 0.87,
    h: 1.93,
    d: 0.46,
    color: '#a57c4f',
  },
  plant: {
    name: 'Large plant',
    group: 'Decoration',
    words: 'green pot',
    place: 'floor',
    w: 0.75,
    h: 1.1,
    d: 0.75,
    color: '#5f7a45',
  },
  basket: {
    name: 'Basket',
    group: 'Decoration',
    words: 'storage',
    place: 'floor',
    w: 0.46,
    h: 0.4,
    d: 0.42,
    color: '#c9a27e',
  },
  art: {
    name: 'Framed print',
    group: 'Decoration',
    words: 'art painting frame poster picture',
    place: 'hang',
    w: 0.95,
    h: 1.16,
    d: 0.05,
    color: '#9e3b3f',
    tint: 1,
  },
  downspot: {
    name: 'Ceiling spot',
    group: 'Lighting',
    words: 'lamp downlight recessed small round',
    place: 'ceiling',
    w: 0.09,
    h: 0.03,
    d: 0.09,
    color: '#f4f1ec',
    tint: 1,
  },
  flushlight: {
    name: 'Round ceiling light',
    group: 'Lighting',
    words: 'lamp flush bathroom kitchen hallway',
    place: 'ceiling',
    w: 0.42,
    h: 0.1,
    d: 0.42,
    color: '#f4f1ec',
    tint: 1,
  },
  panellight: {
    name: 'Light panel',
    group: 'Lighting',
    words: 'lamp ceiling office flat square led',
    place: 'ceiling',
    w: 0.6,
    h: 0.02,
    d: 0.6,
    color: '#f4f1ec',
    tint: 1,
  },
  tracklight: {
    name: 'Track with three spots',
    group: 'Lighting',
    words: 'lamp ceiling rail spotlight shop gallery',
    place: 'ceiling',
    w: 1.3,
    h: 0.2,
    d: 0.12,
    color: '#1d1b1c',
    tint: 1,
  },
  ledstrip: {
    name: 'LED strip',
    group: 'Lighting',
    words: 'lamp light line shelf wall headboard',
    place: 'hang',
    w: 1.2,
    h: 0.02,
    d: 0.02,
    color: '#e9e6e1',
  },
} as const satisfies Record<string, KindInfo>
export type Kind = keyof typeof PRODUCTS | keyof typeof SETS
export const KINDS = { ...PRODUCTS, ...SETS } as Record<Kind, KindInfo>
export const KIND_KEYS = Object.keys(KINDS) as Kind[]
export const GROUPS = ['Seating', 'Tables', 'Beds', 'Storage', 'Lighting', 'Decoration']
export const hangs = (k: Kind) => KINDS[k].place === 'hang'
/** Things that do not take up floor */
export const offFloor = (k: Kind) => ['hang', 'ceiling', 'flat'].includes(KINDS[k].place)
/** Width, height and depth of an object as it is placed. */
export function sizeOf(o: Pick<SceneObject, 'kind' | 'scale'>): { w: number; h: number; d: number } {
  const k = KINDS[o.kind],
    [x, y, z] = o.scale ?? [1, 1, 1]
  return { w: k.w * x, h: k.h * y, d: k.d * z }
}

/** The type of data that is dragged from the furniture list into a view */
export const FURNITURE = 'text/x-furniture'

/** Ready-made doors, windows and openings. */
export const OPENINGS = {
  door: { name: 'Door', kind: 'door', style: 'standard', width: 0.9, height: 2.1, sill: 0 },
  double: { name: 'Double door', kind: 'door', style: 'double', width: 1.6, height: 2.1, sill: 0 },
  sliding: { name: 'Sliding glass door', kind: 'door', style: 'sliding', width: 2.4, height: 2.2, sill: 0 },
  glass: { name: 'Glass door', kind: 'door', style: 'glass', width: 0.95, height: 2.2, sill: 0 },
  window: { name: 'Window', kind: 'window', style: 'standard', width: 1.4, height: 1.3, sill: 0.9 },
  slidingwindow: { name: 'Sliding window', kind: 'window', style: 'sliding', width: 1.8, height: 1.3, sill: 0.9 },
  full: { name: 'Floor to ceiling window', kind: 'window', style: 'full', width: 2.4, height: 20, sill: 0.03 },
  opening: { name: 'Open passage', kind: 'opening', style: 'standard', width: 1.4, height: 2.2, sill: 0 },
} as const satisfies Record<
  string,
  { name: string } & Pick<Opening, 'kind' | 'width' | 'height' | 'sill'> & { style: OpeningStyle }
>
export type OpeningType = keyof typeof OPENINGS
export const typeOf = (o: Pick<Opening, 'kind' | 'style'>): OpeningType =>
  (Object.keys(OPENINGS) as OpeningType[]).find(
    (k) => OPENINGS[k].kind === o.kind && OPENINGS[k].style === (o.style ?? 'standard'),
  ) ?? o.kind

export const CATEGORIES = {
  room: 'Room',
  home: 'Home',
  apartment: 'Apartment',
  cafe: 'Cafe',
  restaurant: 'Restaurant',
  hotel: 'Hotel',
  office: 'Office',
  commercial: 'Commercial building',
  building: 'Custom',
} as const
export type Category = keyof typeof CATEGORIES
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[]
export const isCategory = (v: unknown): v is Category => typeof v === 'string' && Object.hasOwn(CATEGORIES, v)

export const PER_UNIT = { m: 1, ft: 0.3048, in: 0.0254 } as const
export const UNIT_NAMES = { m: 'metres', ft: 'feet', in: 'inches' } as const
const DIGITS = { m: 2, ft: 2, in: 1 } as const

/** Metres as a plain number in the chosen unit, for input fields. */
export const inUnits = (metres: number, units: Units) => +(metres / PER_UNIT[units]).toFixed(DIGITS[units])
export function formatLength(metres: number, units: Units): string {
  if (units === 'ft') return `${+(metres / PER_UNIT.ft).toFixed(1)} ft`
  if (units === 'in') return `${Math.round(metres / PER_UNIT.in)} in`
  return `${+metres.toFixed(2)} m`
}
export function formatArea(m2: number, units: Units): string {
  return units === 'm' ? `${m2.toFixed(1)} m²` : `${Math.round(m2 / PER_UNIT.ft ** 2).toLocaleString()} sq ft`
}

/** Reads what a person typed, such as 4.2, 4.2m, 420cm, 12' 6" or 12 ft 6 in. Gives metres, or null. */
export function parseLength(text: string, units: Units): number | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[’′]/g, "'")
    .replace(/[”″]|''/g, '"')
  const feet = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?)?$/)
  if (feet) return +feet[1] * PER_UNIT.ft + +(feet[2] ?? 0) * PER_UNIT.in
  const one = t.match(/^(\d*\.?\d+)\s*(m|metres?|meters?|cm|mm|"|in|inch|inches)?$/)
  if (!one) return null
  const u = one[2]
  return +one[1] * (!u ? PER_UNIT[units] : u === 'cm' ? 0.01 : u === 'mm' ? 0.001 : u.startsWith('m') ? 1 : PER_UNIT.in)
}

export const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`
