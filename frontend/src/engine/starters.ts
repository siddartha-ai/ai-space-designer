import { KINDS, surface, type Category, type Kind, type Scene, type SceneObject, type Surface } from './scene'

// kind, x, z, rotation, and for things off the floor the height
type Item = [kind: Kind, x: number, z: number, rotation?: number, y?: number, color?: string]
interface Starter {
  room: string
  size: [length: number, width: number, height: number]
  floor: Surface
  walls: Surface
  layout: (L: number, W: number) => Item[]
}

const grid = (L: number, zFrom: number, zTo: number, cellX: number, cellZ: number) => {
  const nx = Math.max(1, Math.floor(L / cellX)),
    nz = Math.max(1, Math.floor((zTo - zFrom) / cellZ)),
    out: [number, number, number][] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) out.push([(i - (nx - 1) / 2) * (L / nx), zFrom + ((j + 0.5) * (zTo - zFrom)) / nz, j])
  return out
}

export const STARTERS: Record<Category, Starter> = {
  room: {
    room: 'Bedroom',
    size: [4.5, 4, 2.7],
    floor: surface('wood', '#c79a6b'),
    walls: surface('paint', '#e3c4bd'),
    layout: (L, W) => [
      ['rug', 0, -W / 2 + 2.1],
      ['bed', 0, -W / 2 + 1.15],
      ['nightstand', -1.25, -W / 2 + 0.3],
      ['nightstand', 1.25, -W / 2 + 0.3],
      ['art', 0, -W / 2, 0, 1.75],
      ['wardrobe', L / 2 - 0.33, -W / 2 + 1.45, -90],
      ['plant', -L / 2 + 0.4, W / 2 - 0.45],
    ],
  },
  home: {
    room: 'Living room',
    size: [5.5, 4.5, 2.8],
    floor: surface('herringbone'),
    walls: surface('paint', '#efe3d8'),
    layout: (L, W) => [
      ['sofa', 0, -W / 2 + 0.55],
      ['art', 0, -W / 2, 0, 1.75],
      ['rug', 0, -W / 2 + 1.75],
      ['coffeetable', 0, -W / 2 + 1.7],
      ['armchair', -L / 2 + 0.75, -W / 2 + 1.9, 70],
      ['tv', 0, W / 2 - 0.3, 180],
      ['plant', L / 2 - 0.45, -W / 2 + 0.45],
      ['lamp', -1.5, -W / 2 + 0.35],
      ['shelf', L / 2 - 0.25, 0.4, -90],
    ],
  },
  hotel: {
    room: 'Guest room',
    size: [5.5, 4.2, 2.8],
    floor: surface('carpet', '#a78f86'),
    walls: surface('paint', '#e6d5cb'),
    layout: (L, W) => [
      ['bed', -0.3, -W / 2 + 1.15],
      ['nightstand', -1.55, -W / 2 + 0.3],
      ['nightstand', 0.95, -W / 2 + 0.3],
      ['art', -0.3, -W / 2, 0, 1.75],
      ['rug', -0.3, -W / 2 + 2.3],
      ['desk', L / 2 - 0.65, W / 2 - 1.1, -90],
      ['armchair', -L / 2 + 0.65, W / 2 - 0.8, 120],
      ['wardrobe', L / 2 - 0.4, -W / 2 + 1.1, -90],
      ['lamp', -L / 2 + 0.35, -W / 2 + 0.35],
    ],
  },
  cafe: {
    room: 'Cafe',
    size: [8, 6, 3.2],
    floor: surface('marble'),
    walls: surface('paint'),
    layout: (L, W) => {
      const out: Item[] = [
        ['counter', -L / 2 + 2.1, -W / 2 + 1.25],
        ['shelf', -L / 2 + 1.4, -W / 2 + 0.2],
        ['shelf', -L / 2 + 2.6, -W / 2 + 0.2],
        ['art', L / 2 - 1.6, -W / 2, 0, 1.7],
        ['plant', L / 2 - 0.45, -W / 2 + 0.45],
      ]
      for (const [x, z, row] of grid(L - 0.6, -W / 2 + 2.15, W / 2 - 0.2, 2.15, 1.3)) {
        out.push(['cafeset', x, z])
        if (row === 1) out.push(['pendant', x, z])
      }
      return out
    },
  },
  restaurant: {
    room: 'Dining room',
    size: [10, 7, 3.4],
    floor: surface('checker'),
    walls: surface('panel', '#7a4b30'),
    layout: (L, W) => {
      const out: Item[] = [
        ['counter', L / 2 - 2, -W / 2 + 0.6, 0, 0, '#254a47'],
        ['plant', -L / 2 + 0.45, -W / 2 + 0.45],
        ['plant', -L / 2 + 0.45, W / 2 - 0.45],
        ['art', -2.6, -W / 2, 0, 1.8, '#c98645'],
        ['art', -0.9, -W / 2, 0, 1.8, '#254a47'],
      ]
      for (const [x, z] of grid(L - 1, -W / 2 + 1.5, W / 2 - 0.3, 2.9, 2.4))
        out.push(['dining', x, z], ['pendant', x, z])
      return out
    },
  },
  office: {
    room: 'Workspace',
    size: [8, 6, 3],
    floor: surface('concrete'),
    walls: surface('paint', '#dfe0da'),
    layout: (L, W) => {
      const out: Item[] = [
        ['shelf', -L / 2 + 0.8, -W / 2 + 0.2],
        ['shelf', -L / 2 + 1.95, -W / 2 + 0.2],
        ['plant', L / 2 - 0.45, -W / 2 + 0.45],
        ['sofa', 1.6, -W / 2 + 0.55, 0, 0, '#3d5a56'],
        ['art', 1.6, -W / 2, 0, 1.75, '#c98645'],
        ['lamp', 3, -W / 2 + 0.35],
      ]
      for (const [x, z] of grid(L - 0.8, -W / 2 + 1.7, W / 2 - 0.4, 1.75, 1.9)) out.push(['desk', x, z])
      return out
    },
  },
  building: {
    room: 'Main space',
    size: [12, 9, 3.5],
    floor: surface('concrete'),
    walls: surface('paint', '#f1ebe6'),
    layout: () => [],
  },
}

/** A furnished starting scene for a kind of project. */
export function starterScene(category: Category): Scene {
  const s = STARTERS[category],
    [length, width, height] = s.size
  const objects: SceneObject[] = s.layout(length, width).map(([kind, x, z, rotation = 0, y = 0, color], i) => ({
    id: `o${i + 1}`,
    kind,
    room_id: 'r1',
    x: +x.toFixed(3),
    y,
    z: +z.toFixed(3),
    rotation,
    color: color ?? null,
  }))
  return {
    version: 1,
    units: 'm',
    lighting: { preset: 'day' },
    objects,
    rooms: [
      {
        id: 'r1',
        name: s.room,
        level: 0,
        x: 0,
        z: 0,
        size: { length, width, height },
        floor: { ...s.floor },
        walls: { ...s.walls },
        ceiling: surface('paint', '#faf5f1'),
      },
    ],
  }
}

/** Half extents of an object's footprint after rotation. */
export function halfExtents(o: Pick<SceneObject, 'kind' | 'rotation'>): [number, number] {
  const k = KINDS[o.kind],
    a = (o.rotation * Math.PI) / 180,
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a))
  return [(k.w * c + k.d * s) / 2, (k.w * s + k.d * c) / 2]
}
