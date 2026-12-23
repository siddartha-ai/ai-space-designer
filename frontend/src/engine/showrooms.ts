// Finished bedrooms to start from, laid out by hand. Things are placed from the middle of the room, in metres.
import { rect } from './geometry'
import { surface, type Time, type Kind, type Opening, type Room, type Scene, type SceneObject } from './scene'

type Thing = [kind: Kind, x: number, z: number, more?: Partial<SceneObject>]
const make = (
  room: Omit<Room, 'id' | 'use' | 'level' | 'x' | 'z'>,
  holes: Partial<Opening>[],
  things: Thing[],
  time: Time = 'morning',
): Scene => ({
  version: 2,
  units: 'm',
  levels: [{ name: 'Ground floor' }],
  rooms: [{ id: 'room-1', use: 'room', level: 0, x: 0, z: 0, ...room }],
  partitions: [],
  openings: holes.map((h, i) => ({
    id: `hole-${i + 1}`,
    kind: 'window',
    host: 'room-1',
    wall: 0,
    offset: 1,
    width: 1,
    height: 1,
    sill: 0,
    ...h,
  })),
  stairs: [],
  objects: things.map(([kind, x, z, more], i) => ({
    id: `item-${i + 1}`,
    kind,
    room_id: 'room-1',
    x,
    z,
    y: 0,
    rotation: 0,
    color: null,
    ...more,
  })),
  lighting: { preset: time },
})

/** A small bedroom with blue walls and a wooden bed, seen from outside with two walls taken away. */
export function blueBedroom(): Scene {
  const L = 3.6,
    W = 3.25,
    H = 3.2,
    left = -L / 2,
    back = -W / 2
  const deep = '#40589a'
  return make(
    {
      name: 'Blue bedroom',
      points: rect(L, W),
      height: H,
      floor: surface('wood', '#a9a3b4'),
      walls: surface('paint', '#93acd2'),
      ceiling: surface('paint', '#f2f1ef'),
      trim: { skirting: { height: 0.5, color: deep }, beam: { height: 0.66, depth: 0.1, color: deep } },
    },
    // on the side that is left open when you look from outside
    [{ wall: 1, offset: 1.75, width: 1.9, height: 1.55, sill: 0.85 }],
    [
      ['postbed', left + 1.2, back + 0.74, { rotation: 90 }],
      ['pinenight', left + 0.36, back + 2.0, { rotation: 90 }],
      ['turnlamp', left + 0.3, back + 2.02, { y: 0.55 }],
      ['shelfset', left, back + 1.0, { rotation: 90, y: 1.62 }],
      ['frames', left + 1.35, back, { y: 1.62 }],
      ['plainrug', left + 1.35, back + 2.0, {}],
    ],
  )
}

/** A bedroom with oak panels, a marble slab, a tufted bed and a wall of glass. */
export function oakBedroom(): Scene {
  const L = 6.4,
    W = 5.4,
    H = 3.3,
    back = -W / 2,
    right = L / 2
  const oak = surface('oakpanel', '#94806a'),
    glass = 4.3,
    bed = 0.72
  return make(
    {
      name: 'Oak and marble bedroom',
      points: rect(L, W),
      height: H,
      floor: surface('wood', '#c4ae92'),
      walls: surface('plaster', '#e4ddd3'),
      ceiling: surface('paint', '#f6f3ee'),
      own_walls: { 0: oak, 3: oak },
      trim: { skirting: { height: 0.06, color: '#2a2320' }, cove: true, downlights: true },
    },
    [
      {
        kind: 'window',
        style: 'full',
        wall: 1,
        offset: 0.62 + glass / 2,
        width: glass,
        height: H - 0.32,
        sill: 0.02,
        frame: '#1c1b1b',
        bar: 1.5,
      },
    ],
    [
      ['slab', bed, back, { y: 1.55, scale: [1.02, 1.19, 1] }],
      ['channelbed', bed, back + 1.31, {}],
      ['georug', bed - 0.1, back + 2.5, { scale: [1.25, 1, 1.15] }],
      ['tracklight', bed, back + 1.75, {}],
      ['bedsideset', bed - 1.62, back, { y: 0.44 }],
      ['floatnight', bed + 1.62, back, { y: 0.44 }],
      ['brassglobe', bed - 1.62, back + 0.24, {}],
      ['brassglobe', bed + 1.62, back + 0.24, {}],
      ['curtain', right - 0.09, back + 0.6, { rotation: -90, scale: [0.95, 1.19, 1.1], color: '#a3978a' }],
      ['sheer', right - 0.12, back + 1.45, { rotation: -90, scale: [0.75, 1.19, 1] }],
      ['sheer', right - 0.12, W / 2 - 0.62, { rotation: -90, scale: [0.9, 1.19, 1] }],
      ['tv', 1.6, W / 2 - 0.25, { rotation: 180, color: '#4a3324' }],
    ],
    'golden',
  )
}
export const SHOWROOMS = { blue: blueBedroom, oak: oakBedroom }

export const SHOWROOM_NAMES: Record<keyof typeof SHOWROOMS, string> = {
  oak: 'Oak and marble bedroom',
  blue: 'Blue bedroom',
}
