// What a room is used for, and which job each piece of furniture does. The styles, tips and checks all build on this.
import { footprint } from './plan'
import { KINDS, offFloor, type Category, type Kind, type Room, type Scene, type SceneObject } from './scene'

const ROLES = {
  bed: /^(bed|woodbed|velvetbed|walnutbed|channelbed)$/,
  single: /^(singlebed|postbed)$/,
  sofa: /^(sofa|velvetsofa|leathersofa|chesterfield|cornersofa|loveseat)$/,
  easy: /^(armchair|leatherarmchair|buttonchair|loungechair|swivelchair)$/,
  low: /^(coffeetable|marblecoffee|roundcoffee)$/,
  table: /^(diningtable|smalldining|roundtable|walnutround)$/,
  set: /^(cafeset|dining)$/,
  chair: /^(chair|woodchair|shellchair|velvetchair)$/,
  stool: /^(stool|roundstool|metalstool)$/,
  desk: /^(desk|desktable)$/,
  night: /^(nightstand|drawerside|pinenight)$/,
  wardrobe: /^(wardrobe|mirrorwardrobe|slidingwardrobe)$/,
  drawers: /^(dresser|wooddresser|sideboard|weavesideboard)$/,
  shelf: /^(bookcase|openshelf|shelf|laddershelf)$/,
  floorlamp: /^(lamp|readinglamp)$/,
  toplamp: /^(tablelamp|globelamp|turnlamp)$/,
  hanging: /^(pendant|globes|barlight|chandelier|brassglobe)$/,
  rug: /^(rug|creamrug|persianrug|juterug|georug)$/,
  picture: /^(leafart|goldart|seaart|abstractart|art|frames)$/,
  curtain: /^(curtain|sheer)$/,
}
export type Role = keyof typeof ROLES
export const roleOf = (k: Kind) => (Object.keys(ROLES) as Role[]).find((r) => ROLES[r].test(k)) ?? null
export const has = (list: SceneObject[], ...roles: Role[]) => list.filter((o) => roles.includes(roleOf(o.kind) as Role))

export type Use = 'bedroom' | 'living' | 'eating' | 'work' | 'wet' | 'kitchen' | 'hall' | 'other'
/** Its name says it best, then what stands in it, then what the project is. */
export function purposeOf(s: Scene, room: Room, category: Category): Use {
  const name = room.name.toLowerCase(),
    here = s.objects.filter((o) => o.room_id === room.id)
  if (room.use === 'hallway' || /\b(hall|hallway|corridor|landing|entrance)\b/.test(name)) return 'hall'
  if (/bath|toilet|shower|\bwc\b|washroom|laundry/.test(name)) return 'wet'
  if (/kitchen|pantry/.test(name)) return 'kitchen'
  if (has(here, 'bed', 'single').length || /bed ?room|guest/.test(name)) return 'bedroom'
  if (/living|lounge|sitting/.test(name)) return 'living'
  if (/dining|cafe|restaurant/.test(name)) return 'eating'
  if (/office|study|work|meeting/.test(name)) return 'work'
  if (has(here, 'set', 'table').length) return 'eating'
  if (has(here, 'sofa').length) return 'living'
  if (has(here, 'desk').length) return 'work'
  return (
    ({ cafe: 'eating', restaurant: 'eating', office: 'work' } as Partial<Record<Category, Use>>)[category] ?? 'other'
  )
}
/** Takes up floor. Curtains, rugs, and what stands on a table or hangs do not. */
export const stands = (o: SceneObject) => !offFloor(o.kind) && o.y < 0.1 && roleOf(o.kind) !== 'curtain'
export const spaceOf = (o: SceneObject) => {
  const [a, b, c] = footprint(o)
  return Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1])
}
export const called = (o: SceneObject) => KINDS[o.kind].name.toLowerCase()
