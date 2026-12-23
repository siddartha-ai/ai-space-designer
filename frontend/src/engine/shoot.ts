// Sets up a photo of a design: the light, the lamps that are on, and the camera. The render server and the light
// tracer in the browser both work from the same setup.
import * as THREE from 'three'
import { boundsOf, dist, edges, elevation, holesIn, inside, offsetOutline, worldPoints } from './geometry'
import { COVE, downlights, hasCove } from './wallMesh'
import type { Stage } from './exportScene'
import { bulbsOf } from './lamps'
import { PLAIN_LAMP, type Point, type Room, type Scene, type Time } from './scene'

type V3 = [number, number, number]

/* ---------- light ---------- */
interface Preset {
  name: string
  /** The colour of light in kelvin that looks white in the picture */
  white: number
  /** Takes pink out of the picture below zero, and green above zero */
  tint: number
  /** The sun: height above the horizon and turn from the window in degrees, strength, and colour in kelvin */
  sun?: { height: number; turn: number; power: number; kelvin: number; softness: number }
  /** Light and colour of the sky */
  sky: { power: number; color: V3 }
  /** Brightness of what is seen outside, next to the light it gives */
  view: number
  lamps: number
  /** Lighter or darker than the camera would choose by itself, in stops */
  exposure: number
}
export const LIGHTS = {
  morning: {
    name: 'Morning sun',
    white: 5400,
    tint: 2,
    sun: { height: 27, turn: 38, power: 14, kelvin: 4700, softness: 0.7 },
    sky: { power: 2.2, color: [0.8, 0.9, 1] },
    view: 2.6,
    lamps: 0,
    exposure: 0.4,
  },
  golden: {
    name: 'Golden hour',
    white: 5200,
    tint: 0,
    sun: { height: 17, turn: 44, power: 24, kelvin: 4300, softness: 0.7 },
    sky: { power: 2.4, color: [0.84, 0.92, 1] },
    view: 2.6,
    lamps: 0.22,
    exposure: 0.35,
  },
  soft: {
    name: 'Soft daylight',
    white: 6300,
    tint: 6,
    sky: { power: 4, color: [0.9, 0.95, 1] },
    view: 2.6,
    lamps: 0,
    exposure: 0.55,
  },
  evening: {
    name: 'Evening, lamps on',
    white: 3500,
    tint: -10,
    sky: { power: 0.12, color: [0.36, 0.5, 1] },
    view: 0.07,
    lamps: 1.4,
    exposure: -0.15,
  },
} as const satisfies Record<string, Preset>
export type LightName = keyof typeof LIGHTS
/** The light of a picture that goes with the time of day in the editor */
export const LIGHT_AT: Record<Time, LightName> = {
  morning: 'morning',
  day: 'morning',
  golden: 'golden',
  evening: 'evening',
  night: 'evening',
}

export interface PhotoLight {
  sun: { from: V3; power: number; kelvin: number; softness: number } | null
  sky: number
  sky_color: V3
  view: number
  view_turn: number
  windows: { at: V3; size: [number, number]; in: V3 }[]
  lamps: { at: V3; power: number; size: number; kelvin?: number }[]
  strips: { at: V3; to: V3; along: V3; size: [number, number]; power: number; kelvin?: number }[]
  spots: { at: V3; to?: V3; power: number; kelvin?: number }[]
  lamp_kelvin: number
  white: number
  tint: number
}

const roomAt = (scene: Scene, p: V3) =>
  scene.rooms.find((r) => {
    const y = elevation(scene, r.level)
    return p[1] > y && p[1] < y + r.height && inside([p[0], p[2]], worldPoints(r))
  })
/** Every window of a room that looks outside, with its middle in the world. */
export function windowsOf(scene: Scene, room: Room) {
  const y = elevation(scene, room.level)
  return edges(worldPoints(room)).flatMap((e, i) =>
    holesIn(scene, room, i)
      .filter((h) => h.opening.kind === 'window' || ['glass', 'sliding'].includes(h.opening.style ?? ''))
      .map((h) => {
        const t = (h.from + h.to) / 2
        return {
          at: [
            e.a[0] + e.dir[0] * t + e.out[0] * 0.1,
            y + (h.top + h.bottom) / 2,
            e.a[1] + e.dir[1] * t + e.out[1] * 0.1,
          ] as V3,
          size: [h.to - h.from, h.top - h.bottom] as [number, number],
          out: e.out,
        }
      }),
  )
}
export function lightFor(scene: Scene, stage: Stage, name: LightName, kelvin = 2900, warmth = 0): PhotoLight {
  const eye = stage.camera.getWorldPosition(new THREE.Vector3()).toArray() as V3,
    room = roomAt(scene, eye),
    wins = room ? windowsOf(scene, room) : [],
    // no daylight gets into a room without windows, so its lamps go on
    p: Preset = LIGHTS[room && !wins.length ? 'evening' : name]
  const main = [...wins].sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0]
  // indoors the sun comes in through the biggest window; from outside it stands behind the camera's left shoulder
  const set = scene.lighting
  let from: V3 = [0, 0, 0]
  // a room seen from outside, with walls taken away, always gets some direction in its light
  const sun =
    p.sun ?? (main || !p.view || name === 'evening' ? null : { ...LIGHTS.morning.sun, power: 4, softness: 30 })
  if (sun) {
    const look = stage.camera.getWorldDirection(new THREE.Vector3())
    const deg = main ? Math.atan2(main.out[0], main.out[1]) : Math.atan2(-look.x, -look.z) + 0.55
    // turned so that it shines away from the camera, across the room
    const side = main ? Math.sign(main.out[1] * -look.x + main.out[0] * look.z) || 1 : 1
    const auto = deg + (main ? (side * sun.turn * Math.PI) / 180 : 0),
      // the person's own direction runs clockwise from the top of the plan
      a = set.turn == null ? auto : Math.PI - (set.turn * Math.PI) / 180,
      h = ((set.height ?? (main ? sun.height : 42)) * Math.PI) / 180
    from = [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)]
  }
  const lamps: PhotoLight['lamps'] = [],
    strips: PhotoLight['strips'] = [],
    spots: PhotoLight['spots'] = []
  for (const r of p.lamps ? scene.rooms : []) {
    const y = elevation(scene, r.level) + r.height,
      cove = r.trim?.cove && hasCove(r.points)
    if (cove)
      for (const e of edges(offsetOutline(worldPoints(r), -COVE.wide + 0.07)))
        strips.push({
          at: [(e.a[0] + e.b[0]) / 2, y - COVE.drop + COVE.thick + 0.012, (e.a[1] + e.b[1]) / 2],
          // up and towards the middle of the ceiling
          to: [-e.out[0] * 0.45, 1, -e.out[1] * 0.45],
          along: [e.dir[0], 0, e.dir[1]],
          size: [e.length, 0.012],
          power: 5 * e.length * p.lamps,
        })
    if (r.trim?.downlights)
      for (const q of downlights(worldPoints(r)))
        spots.push({ at: [q[0], y - (cove ? COVE.drop : 0) - 0.02, q[1]], power: 6 * p.lamps })
  }
  // the lamps that people placed. Those switched on by hand are at full strength by day as well
  const near = (q: V3) => Math.hypot(q[0] - eye[0], q[1] - eye[1], q[2] - eye[2])
  for (const q of bulbsOf(scene)
    .sort((a, b) => near(a.at) - near(b.at))
    .slice(0, 250)) {
    const power = q.power * (q.always ? Math.max(1, p.lamps) : p.lamps)
    if (!power) continue
    // lamps left at their usual colour follow the choice for the whole picture
    const own = q.kelvin === PLAIN_LAMP.kelvin ? {} : { kelvin: q.kelvin }
    if (q.kind === 'spot') spots.push({ at: q.at, to: q.to, power, ...own })
    else if (q.kind === 'area') strips.push({ at: q.at, to: q.to, along: q.along, size: q.area, power, ...own })
    else lamps.push({ at: q.at, power, size: q.size, ...own })
  }
  if (room && p.lamps && !lamps.length && !strips.length && !spots.length) {
    const b = boundsOf(worldPoints(room))
    lamps.push({
      at: [(b.x0 + b.x1) / 2, elevation(scene, room.level) + room.height - 0.45, (b.z0 + b.z1) / 2],
      power: 60,
      size: 0.25,
    })
  }
  return {
    sun: sun && {
      from,
      power: (main ? sun.power : sun.power * 0.45) * (set.sun ?? 1),
      kelvin: sun.kelvin,
      softness: sun.softness,
    },
    sky: (main ? p.sky.power : p.sky.power * 0.45) * (set.ambient ?? 1),
    sky_color: p.sky.color,
    view: p.view,
    view_turn: 0,
    windows: wins.map((w) => ({ at: w.at, size: w.size, in: [-w.out[0], 0, -w.out[1]] })),
    lamps,
    strips,
    spots,
    lamp_kelvin: kelvin,
    // a warmer picture comes from a camera set for colder light
    white: Math.round(p.white * 1.45 ** warmth),
    tint: p.tint,
  }
}

/** Everything the render server needs to know besides the 3D file. */
export interface Setup {
  camera: ReturnType<typeof cameraOf> & { focus?: number; fstop?: number }
  light: PhotoLight
  exposure: number
  contrast: 'soft' | 'strong'
  /** A studio floor under a room that is seen from outside */
  backdrop?: { y: number; color: V3 }
}

/* ---------- camera ---------- */
export interface Shot {
  at: V3
  to: V3
  /** Vertical angle of view in degrees */
  fov: number
  /** Metres from top to bottom for a camera without perspective */
  height?: number
}
export const CAMERAS = {
  now: 'As it is on screen',
  corner: 'Eye level, from the corner',
  wide: 'Wide angle',
  front: 'Straight on',
  detail: 'Close-up',
  isometric: 'Isometric',
  top: 'From above',
} as const
export type CameraName = keyof typeof CAMERAS
/** Angle of view of a lens on a full-size camera, across the short side. */
export const lens = (mm: number) => (2 * Math.atan(12 / mm) * 180) / Math.PI

/** The camera for a room. `aspect` is width over height of the picture; `turn` picks another corner to look from. */
export function shotOf(scene: Scene, room: Room, name: Exclude<CameraName, 'now'>, aspect: number, turn = 0): Shot {
  const y = elevation(scene, room.level),
    pts = worldPoints(room),
    b = boundsOf(pts),
    c: Point = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
  if (name === 'isometric' || name === 'top') {
    const w = b.x1 - b.x0,
      d = b.z1 - b.z0,
      top = name === 'top',
      wide = top ? w : (w + d) * Math.SQRT1_2,
      tall = top ? d : (w + d) * Math.SQRT1_2 * 0.577 + room.height * 0.82
    const s = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ][turn % 4]
    return {
      at: top ? [c[0], y + 30, c[1] + 0.001] : [c[0] + 20 * s[0], y + room.height * 0.42 + 16.33, c[1] + 20 * s[1]],
      to: [c[0], y + (top ? 0 : room.height * 0.42), c[1]],
      fov: 30,
      height: Math.max(tall, wide / aspect) * 1.12,
    }
  }
  const spots = offsetOutline(pts, -0.35),
    things = scene.objects.filter((o) => o.room_id === room.id),
    wins = windowsOf(scene, room)
  // what the picture is about: the largest things, a little above the floor
  const big = [...things].sort((p, q) => weigh(q.kind) - weigh(p.kind))[0],
    focus: Point = big ? [room.x + big.x, room.z + big.z] : c
  const score = (p: Point) =>
    dist(p, focus) +
    0.3 * dist(p, c) +
    // with the window in view but not behind the camera
    wins.reduce((n, w) => n + 0.25 * Math.min(3, dist(p, [w.at[0], w.at[2]])), 0)
  const best = [...spots].sort((p, q) => score(q) - score(p)),
    from = best[turn % best.length]
  if (name === 'front') {
    const s = big ? (big.rotation * Math.PI) / 180 : 0,
      dir: Point = [Math.sin(s), Math.cos(s)]
    let far = 1
    while (far < 30 && inside([focus[0] + dir[0] * (far + 0.4), focus[1] + dir[1] * (far + 0.4)], pts)) far += 0.1
    return {
      at: [focus[0] + dir[0] * far, y + 1.25, focus[1] + dir[1] * far],
      to: [focus[0], y + 1.25, focus[1]],
      fov: lens(24),
    }
  }
  if (name === 'detail') {
    const d = dist(from, focus) || 1,
      k = Math.min(0.55, 2.2 / d)
    return {
      at: [focus[0] + (from[0] - focus[0]) * k, y + 1.15, focus[1] + (from[1] - focus[1]) * k],
      to: [focus[0], y + 0.7, focus[1]],
      fov: lens(40),
    }
  }
  const to: Point = [focus[0] * 0.55 + c[0] * 0.45, focus[1] * 0.55 + c[1] * 0.45]
  return {
    at: [from[0], y + Math.min(1.45, room.height * 0.55), from[1]],
    to: [to[0], y + 1.2, to[1]],
    fov: lens(name === 'wide' ? 17 : 22),
  }
}
const HEAVY = /bed|sofa|dining|chesterfield|loveseat|counter|cafeset|desk/
const weigh = (kind: string) => (HEAVY.test(kind) ? 2 : 0) + (kind.includes('bed') ? 1 : 0)

/** Everything for one picture of what a live view shows. */
export function setupFor(
  scene: Scene,
  stage: Stage,
  o: {
    light: LightName
    kelvin?: number
    warmth?: number
    brightness?: number
    contrast?: Setup['contrast']
    /** Metres from top to bottom, for a camera without perspective */
    height?: number
    /** Distance that is sharp, and how wide the lens is open */
    focus?: number
    fstop?: number
    level?: number
  },
): Setup {
  const camera = cameraOf(null, stage),
    light = lightFor(scene, stage, o.light, o.kelvin, o.warmth),
    eye = stage.camera.getWorldPosition(new THREE.Vector3()).toArray() as V3,
    outside = !roomAt(scene, eye)
  return {
    camera: {
      ...camera,
      height: o.height,
      near: o.height ? 0.1 : camera.near,
      ...(o.focus && !o.height ? { focus: o.focus, fstop: o.fstop } : {}),
    },
    light,
    // the pale floor around a room would otherwise make the camera darken the room
    exposure: LIGHTS[o.light].exposure + (o.brightness ?? 0) + (outside ? 0.45 : 0),
    contrast: o.contrast ?? (outside || light.sun ? 'strong' : 'soft'),
    ...(outside ? { backdrop: { y: elevation(scene, o.level ?? 0) - 0.25, color: [0.78, 0.74, 0.7] as V3 } } : {}),
  }
}

/** Points a three.js camera as a shot says, and gives what the render server needs. */
export function cameraOf(shot: Shot | null, stage: Stage) {
  const cam = shot ? new THREE.PerspectiveCamera(shot.fov, 1, 0.05, 500) : stage.camera
  if (shot) {
    cam.position.set(...shot.at)
    cam.lookAt(...shot.to)
  }
  cam.updateMatrixWorld()
  return { matrix: cam.matrixWorld.toArray(), fov: cam.fov, height: shot?.height, near: shot?.height ? 0.1 : 0.05 }
}

/** Where a live camera is, as a shot. */
export function shotFrom(stage: Stage): Shot {
  const at = stage.camera.position,
    to = stage.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(4).add(at),
    tidy = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000) as V3
  return { at: tidy(at), to: tidy(to), fov: stage.camera.fov }
}
