// Ready-made finishes with names people know, made from the finishes in scene.ts.
import { CEILINGS, FLOORS, MATERIALS, WALLS, type MaterialKey, type Surface } from './scene'

export const SHELVES = ['Stone', 'Tile', 'Wood', 'Paint and plaster', 'Paper and cloth', 'Brick and concrete', 'Metal']
export interface Sample extends Surface {
  name: string
  shelf: string
}
const S = (
  shelf: string,
  name: string,
  material: MaterialKey,
  color?: string,
  more: Partial<Surface> = {},
): Sample => ({
  name,
  shelf,
  material,
  color: color ?? MATERIALS[material].color,
  tile_cm: MATERIALS[material].tile,
  ...more,
})
export const LIBRARY: Sample[] = [
  S('Stone', 'White marble', 'marble'),
  S('Stone', 'White marble, large slabs', 'marble', undefined, { tile_cm: 120 }),
  S('Stone', 'Polished white marble', 'marble', '#f4f2ef', { tile_cm: 80, rough: 0.12, polish: 0.8 }),
  S('Stone', 'Black marble', 'marble', '#232224'),
  S('Stone', 'Green marble', 'marble', '#2f4a3f'),
  S('Stone', 'Beige marble', 'marble', '#ddccb4'),
  S('Stone', 'Travertine', 'travertine'),
  S('Stone', 'Silver travertine', 'travertine', '#bdb8b0'),
  S('Stone', 'Grey granite', 'granite'),
  S('Stone', 'Black granite, polished', 'granite', '#3a393a', { rough: 0.15, polish: 0.7 }),
  S('Stone', 'Slate', 'slate'),
  S('Stone', 'Split stone', 'stone'),
  S('Stone', 'Light terrazzo', 'terrazzo'),
  S('Stone', 'Green terrazzo', 'terrazzo', '#a9b8a4'),
  S('Tile', 'Plain tile', 'tile'),
  S('Tile', 'White porcelain, large', 'tile', '#f2f0ec', { tile_cm: 60, rough: 0.2 }),
  S('Tile', 'Charcoal porcelain', 'tile', '#4a4848', { tile_cm: 60 }),
  S('Tile', 'White hexagon', 'hexagon'),
  S('Tile', 'Black hexagon', 'hexagon', '#333233'),
  S('Tile', 'Handmade green', 'zellige'),
  S('Tile', 'Handmade blue', 'zellige', '#3f6b8c'),
  S('Tile', 'Handmade white', 'zellige', '#ebe6dc'),
  S('Tile', 'Handmade blush', 'zellige', '#d8a797'),
  S('Tile', 'White subway tile', 'subway'),
  S('Tile', 'Sage subway tile', 'subway', '#a3b39c'),
  S('Tile', 'Terracotta', 'terracotta'),
  S('Tile', 'Black and white checkerboard', 'checker'),
  S('Tile', 'Wine checkerboard', 'checker', '#6d1a29'),
  S('Wood', 'Oak planks', 'wood', '#c4a27c'),
  S('Wood', 'Honey oak planks', 'wood'),
  S('Wood', 'Pale ash planks', 'wood', '#d9c8ae'),
  S('Wood', 'Smoked oak planks', 'wood', '#7a5c44'),
  S('Wood', 'Walnut planks', 'wood', '#6b4a35'),
  S('Wood', 'Grey-washed planks', 'wood', '#a9a39b'),
  S('Wood', 'Oak herringbone', 'herringbone'),
  S('Wood', 'Walnut herringbone', 'herringbone', '#6e4c36'),
  S('Wood', 'Oak wall panels', 'oakpanel', '#94806a'),
  S('Wood', 'Walnut wall panels', 'oakpanel', '#5f4636'),
  S('Wood', 'Wood panelling', 'panel'),
  S('Wood', 'White panelling', 'panel', '#efeae2'),
  S('Paint and plaster', 'Warm white', 'paint', '#f3ece2'),
  S('Paint and plaster', 'Clean white', 'paint', '#f7f6f3'),
  S('Paint and plaster', 'Blush', 'paint'),
  S('Paint and plaster', 'Sage', 'paint', '#b3bda6'),
  S('Paint and plaster', 'Dusty blue', 'paint', '#a3b4c4'),
  S('Paint and plaster', 'Navy', 'paint', '#2c3a55'),
  S('Paint and plaster', 'Ochre', 'paint', '#c99a4b'),
  S('Paint and plaster', 'Wine', 'paint', '#6d1a29'),
  S('Paint and plaster', 'Charcoal', 'paint', '#403d3e'),
  S('Paint and plaster', 'Gloss white', 'paint', '#f7f5f1', { rough: 0.2, polish: 0.6 }),
  S('Paint and plaster', 'Clay plaster', 'plaster'),
  S('Paint and plaster', 'Pink plaster', 'plaster', '#d9b3a2'),
  S('Paint and plaster', 'Grey plaster', 'plaster', '#b5b1ab'),
  S('Paper and cloth', 'Striped wallpaper', 'stripe'),
  S('Paper and cloth', 'Blue stripes', 'stripe', '#7f96ad'),
  S('Paper and cloth', 'Linen wall covering', 'fabric'),
  S('Paper and cloth', 'Dark green cloth', 'fabric', '#4b5a4a'),
  S('Paper and cloth', 'Beige carpet', 'carpet'),
  S('Paper and cloth', 'Grey carpet', 'carpet', '#8b8a8a'),
  S('Paper and cloth', 'Wine carpet', 'carpet', '#6f2f38'),
  S('Brick and concrete', 'Red brick', 'brick'),
  S('Brick and concrete', 'White painted brick', 'brick', '#ebe6de'),
  S('Brick and concrete', 'Dark brick', 'brick', '#5a4540'),
  S('Brick and concrete', 'Concrete', 'concrete'),
  S('Brick and concrete', 'Polished concrete', 'concrete', '#9b9995', { rough: 0.25, polish: 0.4 }),
  S('Brick and concrete', 'Dark concrete', 'concrete', '#5f5e5d'),
  S('Metal', 'Brushed steel', 'metal'),
  S('Metal', 'Brushed brass', 'metal', '#c09a55'),
  S('Metal', 'Aged copper', 'metal', '#a5684a'),
]
export type Place = 'floor' | 'wall' | 'ceiling'
const FITS: Record<Place, MaterialKey[]> = { floor: FLOORS, wall: WALLS, ceiling: CEILINGS }
/** Finishes for a floor, wall or ceiling whose name, kind or shelf holds every word. */
export function samples(place: Place, shelf = '', find = ''): Sample[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  return LIBRARY.filter(
    (s) =>
      FITS[place].includes(s.material) &&
      (!shelf || s.shelf === shelf) &&
      words.every((w) => `${s.name} ${s.shelf} ${MATERIALS[s.material].name}`.toLowerCase().includes(w)),
  )
}
export const surfaceOf = ({ material, color, tile_cm, rough, polish }: Sample): Surface => ({
  material,
  color,
  tile_cm,
  ...(rough == null ? {} : { rough }),
  ...(polish ? { polish } : {}),
})
export const sameFinish = (a: Surface, b: Surface) =>
  a.material === b.material &&
  a.color === b.color &&
  a.tile_cm === b.tile_cm &&
  (a.rough ?? null) === (b.rough ?? null) &&
  (a.polish ?? 0) === (b.polish ?? 0)
