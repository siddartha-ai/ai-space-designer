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

export const MATERIALS = {
  marble: { name: 'Marble', color: '#f1efec', tile: 60, rough: 0.14 },
  granite: { name: 'Granite', color: '#8d8b8a', tile: 60, rough: 0.25 },
  terrazzo: { name: 'Terrazzo', color: '#ece4da', tile: 80, rough: 0.3 },
  tile: { name: 'Plain tile', color: '#d9cfc4', tile: 30, rough: 0.3 },
  terracotta: { name: 'Terracotta', color: '#bd6746', tile: 30, rough: 0.8 },
  checker: { name: 'Checkerboard', color: '#2b2829', tile: 40, rough: 0.22 },
  wood: { name: 'Wood planks', color: '#bb8a58', tile: 0, rough: 0.55 },
  herringbone: { name: 'Herringbone wood', color: '#ad7a4a', tile: 0, rough: 0.5 },
  concrete: { name: 'Concrete', color: '#a7a5a1', tile: 0, rough: 0.75 },
  carpet: { name: 'Carpet', color: '#a99c90', tile: 0, rough: 1 },
  paint: { name: 'Paint', color: '#ecd2c7', tile: 0, rough: 0.95 },
  brick: { name: 'Brick', color: '#a3553f', tile: 0, rough: 0.95 },
  subway: { name: 'Subway tile', color: '#f3f1ec', tile: 0, rough: 0.2 },
  panel: { name: 'Wood panelling', color: '#8a5a37', tile: 0, rough: 0.6 },
  stripe: { name: 'Striped wallpaper', color: '#c98a7d', tile: 0, rough: 0.95 },
} as const
export type MaterialKey = keyof typeof MATERIALS
export const FLOORS: MaterialKey[] = [
  'marble',
  'granite',
  'terrazzo',
  'tile',
  'terracotta',
  'checker',
  'wood',
  'herringbone',
  'concrete',
  'carpet',
]
export const WALLS: MaterialKey[] = [
  'paint',
  'marble',
  'tile',
  'subway',
  'brick',
  'concrete',
  'panel',
  'wood',
  'stripe',
]
export const surface = (material: MaterialKey, color?: string): Surface => ({
  material,
  color: color ?? MATERIALS[material].color,
  tile_cm: MATERIALS[material].tile,
})

const WOOD = '#8a5a37'
// w and d are the footprint in metres
export const KINDS = {
  sofa: { name: 'Sofa', w: 2.2, d: 0.9, color: '#9e3b3f' },
  armchair: { name: 'Armchair', w: 0.9, d: 0.9, color: '#d9a08f' },
  coffeetable: { name: 'Coffee table', w: 1.1, d: 0.6, color: WOOD },
  cafeset: { name: 'Cafe table with 2 chairs', w: 1.75, d: 0.75, color: '#9e3b3f' },
  dining: { name: 'Dining table with 4 chairs', w: 1.6, d: 1.9, color: WOOD },
  chair: { name: 'Chair', w: 0.5, d: 0.5, color: '#9e3b3f' },
  stool: { name: 'Bar stool', w: 0.42, d: 0.42, color: WOOD },
  counter: { name: 'Counter', w: 3, d: 0.75, color: '#8c2f3b' },
  bed: { name: 'Double bed', w: 1.8, d: 2.15, color: '#a94a4d' },
  nightstand: { name: 'Bedside table', w: 0.48, d: 0.42, color: WOOD },
  wardrobe: { name: 'Wardrobe', w: 1.6, d: 0.6, color: '#c9a27e' },
  desk: { name: 'Desk with chair', w: 1.2, d: 1.1, color: WOOD },
  tv: { name: 'TV unit', w: 1.7, d: 0.42, color: WOOD },
  shelf: { name: 'Shelf', w: 1.1, d: 0.34, color: WOOD },
  plant: { name: 'Plant', w: 0.55, d: 0.55, color: '#c97b5c' },
  rug: { name: 'Rug', w: 2.4, d: 1.7, color: '#d8a596' },
  lamp: { name: 'Floor lamp', w: 0.42, d: 0.42, color: '#2b2627' },
  pendant: { name: 'Hanging lamp', w: 0.5, d: 0.5, color: '#d9a441' },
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
