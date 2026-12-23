// Mirrors backend/app/schemas/scene.py. Lengths are metres, angles degrees.
// Objects are placed relative to the centre of their room.
export type Units = 'm' | 'ft' | 'in'
export interface Surface {
  material: MaterialKey
  color: string
  tile_cm: number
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
}
export interface Partition {
  id: string
  room_id: string
  a: Point
  b: Point
}
export type OpeningKind = 'door' | 'window' | 'opening'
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
}
export interface Scene {
  version: 2
  units: Units
  levels: { name: string }[]
  rooms: Room[]
  partitions: Partition[]
  openings: Opening[]
  stairs: Stairs[]
  objects: SceneObject[]
  lighting: { preset: 'day' | 'evening' }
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
export const surface = (material: MaterialKey, color?: string): Surface => ({
  material,
  color: color ?? MATERIALS[material].color,
  tile_cm: MATERIALS[material].tile,
})

const WOOD = '#8a5a37'
// w and d are the footprint in metres
export const KINDS = {
  sofa: { name: 'Sofa', w: 2.2, d: 0.95, color: '#b9a48e' },
  velvetsofa: { name: 'Curved velvet sofa', w: 2.25, d: 1.05, color: '#7d2b36' },
  leathersofa: { name: 'Leather sofa', w: 2.75, d: 0.95, color: '#6b4128' },
  armchair: { name: 'Armchair', w: 0.95, d: 0.95, color: '#c98a7d' },
  loungechair: { name: 'Lounge chair', w: 0.85, d: 0.6, color: '#c4693f' },
  pouf: { name: 'Floor cushion', w: 0.62, d: 0.62, color: '#9e3b3f' },
  coffeetable: { name: 'Coffee table', w: 1.1, d: 0.6, color: '#c9a27e' },
  sidetable: { name: 'Side table', w: 0.46, d: 0.46, color: WOOD },
  cafeset: { name: 'Cafe table with 2 chairs', w: 1.75, d: 0.75, color: '#9e3b3f' },
  dining: { name: 'Dining table with 4 chairs', w: 1.6, d: 1.9, color: '#a9764a' },
  chair: { name: 'Chair', w: 0.5, d: 0.6, color: '#9e3b3f' },
  stool: { name: 'Bar stool', w: 0.42, d: 0.42, color: WOOD },
  counter: { name: 'Counter', w: 3, d: 0.75, color: '#8c2f3b' },
  bed: { name: 'Double bed', w: 1.8, d: 2.15, color: '#a85c55' },
  nightstand: { name: 'Bedside table', w: 0.48, d: 0.44, color: '#c9a27e' },
  wardrobe: { name: 'Wardrobe', w: 1.6, d: 0.6, color: '#c9a27e' },
  desk: { name: 'Desk with chair', w: 1.2, d: 1.1, color: WOOD },
  tv: { name: 'TV unit', w: 1.7, d: 0.42, color: WOOD },
  shelf: { name: 'Shelf', w: 1.1, d: 0.34, color: WOOD },
  plant: { name: 'Plant', w: 0.75, d: 0.75, color: '#c97b5c' },
  basket: { name: 'Basket', w: 0.46, d: 0.42, color: '#c9a27e' },
  rug: { name: 'Rug', w: 2.4, d: 1.7, color: '#d3b7a6' },
  lamp: { name: 'Floor lamp', w: 0.46, d: 0.46, color: '#2b2627' },
  pendant: { name: 'Hanging lamp', w: 0.5, d: 0.5, color: '#c99a45' },
  art: { name: 'Wall picture', w: 0.95, d: 0.05, color: '#9e3b3f' },
} as const
export type Kind = keyof typeof KINDS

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
