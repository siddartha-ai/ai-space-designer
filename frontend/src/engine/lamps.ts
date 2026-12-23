// Everything that gives light: where its bulbs are, how strong they are and which colour they have.
import { elevation } from './geometry'
import { isDark, KINDS, PLAIN_LAMP, type Kind, type Scene } from './scene'

type V3 = [number, number, number]
interface Fitting {
  /** The bulbs, from the point where the lamp stands or hangs, in metres */
  at: V3[]
  /** Watts of light for each bulb */
  power: number
  size?: number
  /** A spot shines in a cone along `to`, an area is a flat light that looks along `to` */
  kind?: 'spot' | 'area'
  to?: V3
  area?: [number, number]
}
const FITTINGS: Partial<Record<Kind, Fitting>> = {
  lamp: { at: [[0, 1.42, 0]], power: 14 },
  readinglamp: { at: [[0, 1.27, 0.24]], power: 9 },
  tablelamp: { at: [[-0.02, 0.53, -0.02]], power: 8 },
  globelamp: { at: [[0, 0.4, 0]], power: 5, size: 0.05 },
  brassglobe: { at: [[0, -1.5, 0]], power: 7, size: 0.06 },
  turnlamp: { at: [[0, 0.3, 0]], power: 5 },
  pendant: { at: [[0, -0.86, 0]], power: 16 },
  globes: { at: [[-0.03, -1.12, 0.07]], power: 16 },
  barlight: {
    at: [
      [-0.27, -1.08, 0],
      [-0.09, -1.08, 0],
      [0.09, -1.08, 0],
      [0.27, -1.08, 0],
    ],
    power: 6,
  },
  chandelier: { at: [[0, -0.95, 0]], power: 18 },
  walllamp: { at: [[0, 0.03, 0.105]], power: 6 },
  downspot: { at: [[0, -0.045, 0]], power: 9, kind: 'spot', to: [0, -1, 0] },
  flushlight: { at: [[0, -0.16, 0]], power: 22, size: 0.12 },
  panellight: { at: [[0, -0.03, 0]], power: 26, kind: 'area', to: [0, -1, 0], area: [0.55, 0.55] },
  tracklight: {
    at: [
      [-0.45, -0.24, -0.06],
      [0, -0.24, -0.06],
      [0.45, -0.24, -0.06],
    ],
    power: 8,
    kind: 'spot',
    to: [0, -0.86, -0.5],
  },
  ledstrip: { at: [[0, 0, 0.026]], power: 9, kind: 'area', to: [0, -0.7, 0.7], area: [1.18, 0.012] },
}
export const givesLight = (k: Kind) => k in FITTINGS

export interface LitBulb {
  object: string
  room: string
  kind: 'point' | 'spot' | 'area'
  at: V3
  to: V3
  along: V3
  /** Width and height of an area light */
  area: [number, number]
  power: number
  size: number
  kelvin: number
  /** Switched on by hand, so it is on by day too */
  always: boolean
}
/** Whether a lamp is on at this time of day. */
export const isOn = (s: Scene, o: Scene['objects'][number]) => o.lamp?.on ?? isDark(s.lighting)

/** Every bulb in the design that is not switched off, in world coordinates. */
export function bulbsOf(scene: Scene): LitBulb[] {
  return scene.objects.flatMap((o) => {
    const f = FITTINGS[o.kind],
      room = scene.rooms.find((r) => r.id === o.room_id),
      lamp = o.lamp ?? PLAIN_LAMP
    if (!f || !room || lamp.on === false || lamp.level <= 0) return []
    const a = (o.rotation * Math.PI) / 180,
      s = o.scale ?? [1, 1, 1],
      foot = elevation(scene, room.level) + (KINDS[o.kind].place === 'ceiling' ? room.height : 0) + o.y
    const turn = ([x, y, z]: V3): V3 => [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)]
    return f.at.map(([x, y, z]) => {
      const [px, py, pz] = turn([x * s[0], y * s[1], z * s[2]])
      return {
        object: o.id,
        room: room.id,
        kind: f.kind ?? 'point',
        at: [room.x + o.x + px, foot + py, room.z + o.z + pz],
        to: turn(f.to ?? [0, -1, 0]),
        along: turn([1, 0, 0]),
        area: f.area ? [f.area[0] * s[0], f.area[1] * (f.area[1] > 0.1 ? s[2] : 1)] : [0, 0],
        // a longer strip gives more light
        power: f.power * lamp.level * (o.kind === 'ledstrip' ? s[0] : 1),
        size: f.size ?? 0.03,
        kelvin: lamp.kelvin,
        always: lamp.on === true,
      } satisfies LitBulb
    })
  })
}

/** The colour of light with this temperature, as #rrggbb. */
export function glow(kelvin: number): string {
  const t = kelvin / 100
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332,
    g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755,
    b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.round(Math.min(255, Math.max(0, v)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** Lights for the live view, which can only show a few: one for each lamp, strongest first. */
export function liveLamps(scene: Scene, rooms: Set<string>, most: number) {
  const dark = isDark(scene.lighting),
    sum = new Map<string, LitBulb & { n: number }>()
  for (const b of bulbsOf(scene)) {
    if (!rooms.has(b.room) || !(dark || b.always)) continue
    // bulbs of one lamp become one light in their middle
    const s = sum.get(b.object)
    if (!s) sum.set(b.object, { ...b, n: 1 })
    else {
      s.at = s.at.map((v, i) => (v * s.n + b.at[i]) / (s.n + 1)) as V3
      s.power += b.power
      s.n++
    }
  }
  return [...sum.values()].sort((a, b) => b.power - a.power || a.object.localeCompare(b.object)).slice(0, most)
}
