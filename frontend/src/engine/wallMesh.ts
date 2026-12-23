// Turns walls, floors and stairs into three.js geometry.
import * as THREE from 'three'
import { boundsOf, edgeOf, edges, offsetOutline, stairPlan, TREAD, WALL, type Hole, type Panel } from './geometry'
import type { Point, Stairs } from './scene'

type V3 = [number, number, number]
/** Collects flat four-cornered faces. Corners go anticlockwise as seen from the front. */
class Faces {
  private pos: number[] = []
  private uv: number[] = []
  add(
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    uv: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  ) {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...[a, b, c, d][i])
      this.uv.push(...uv[i])
    }
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.computeVertexNormals()
    return g
  }
}

/** The heights at which the end of a panel is open, because no other panel touches it there. */
function bare(p: Panel, x: number, panels: Panel[]) {
  let open: [number, number][] = [[p.bottom, p.top]]
  for (const q of panels)
    if (q !== p && Math.abs((x === p.from ? q.to : q.from) - x) < 0.001)
      open = open.flatMap(([a, b]): [number, number][] =>
        q.top <= a || q.bottom >= b
          ? [[a, b]]
          : [
              [a, q.bottom],
              [q.top, b],
            ],
      )
  return open.filter(([a, b]) => b - a > 0.001)
}

/**
 * Wall i of an outline. The origin is the wall's first corner, x runs along it, z points into the room.
 * `finish` is the inside face, `solid` everything else, reaching to the outer corners.
 */
export function wallGeometry(
  points: Point[],
  i: number,
  panels: Panel[],
  thickness: number,
  tex: { w: number; h: number },
) {
  const n = points.length,
    e = edgeOf(points[i], points[(i + 1) % n]),
    outer = offsetOutline(points, thickness)
  const along = (p: Point) => (p[0] - e.a[0]) * e.dir[0] + (p[1] - e.a[1]) * e.dir[1]
  const start = along(outer[i]),
    end = along(outer[(i + 1) % n]),
    z = -thickness
  const finish = new Faces(),
    solid = new Faces()
  for (const p of panels) {
    const { from: a, to: b, bottom: y0, top: y1 } = p,
      first = a < 0.001,
      last = b > e.length - 0.001
    const A = first ? start : a,
      B = last ? end : b,
      u = (v: number) => v / tex.w,
      v = (y: number) => y / tex.h
    finish.add(
      [a, y0, 0],
      [b, y0, 0],
      [b, y1, 0],
      [a, y1, 0],
      [
        [u(a), v(y0)],
        [u(b), v(y0)],
        [u(b), v(y1)],
        [u(a), v(y1)],
      ],
    )
    // ends are square, so a wall still looks whole while its neighbour is hidden
    const c = Math.min(a, A),
      d = Math.max(b, B)
    solid.add([B, y0, z], [A, y0, z], [A, y1, z], [B, y1, z])
    solid.add([c, y1, 0], [d, y1, 0], [B, y1, z], [A, y1, z])
    if (y0 > 0.001) solid.add([A, y0, z], [B, y0, z], [d, y0, 0], [c, y0, 0])
    for (const [q0, q1] of bare(p, a, panels)) solid.add([A, q0, z], [c, q0, 0], [c, q1, 0], [A, q1, z])
    for (const [q0, q1] of bare(p, b, panels)) solid.add([d, q0, 0], [B, q0, z], [B, q1, z], [d, q1, 0])
    if (c < a - 0.001) solid.add([c, y0, 0], [a, y0, 0], [a, y1, 0], [c, y1, 0])
    if (d > b + 0.001) solid.add([b, y0, 0], [d, y0, 0], [d, y1, 0], [b, y1, 0])
  }
  return { finish: finish.build(), solid: solid.build() }
}
/** A wall inside a room, finished on both sides. The origin is its start and z is across it. */
export function partitionGeometry(panels: Panel[], thickness: number, tex: { w: number; h: number }) {
  const f = new Faces(),
    t = thickness / 2
  for (const p of panels) {
    const { from: a, to: b, bottom: y0, top: y1 } = p
    const uv = (p: number, q: number): [number, number][] => [
      [p / tex.w, y0 / tex.h],
      [q / tex.w, y0 / tex.h],
      [q / tex.w, y1 / tex.h],
      [p / tex.w, y1 / tex.h],
    ]
    f.add([a, y0, t], [b, y0, t], [b, y1, t], [a, y1, t], uv(a, b))
    f.add([b, y0, -t], [a, y0, -t], [a, y1, -t], [b, y1, -t], uv(b, a))
    for (const [q0, q1] of bare(p, a, panels)) f.add([a, q0, -t], [a, q0, t], [a, q1, t], [a, q1, -t], uv(0, thickness))
    for (const [q0, q1] of bare(p, b, panels)) f.add([b, q0, t], [b, q0, -t], [b, q1, -t], [b, q1, t], uv(0, thickness))
    f.add([a, y1, t], [b, y1, t], [b, y1, -t], [a, y1, -t])
    if (y0 > 0.001) f.add([a, y0, -t], [b, y0, -t], [b, y0, t], [a, y0, t])
  }
  return f.build()
}

function shapeOf(points: Point[], holes: Point[][]) {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))))
  return s
}
/** A level surface with holes, facing up. Texture coordinates are metres divided by the texture size. */
export function flatGeometry(points: Point[], holes: Point[][], tex: { w: number; h: number }) {
  const g = new THREE.ShapeGeometry(shapeOf(points, holes)).rotateX(-Math.PI / 2),
    uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tex.w, uv.getY(i) / tex.h)
  return g
}
/** The structure under a floor. Its top is at y = 0. */
export const slabGeometry = (points: Point[], holes: Point[][], depth: number) =>
  new THREE.ExtrudeGeometry(shapeOf(offsetOutline(points, WALL - 0.005), holes), { depth, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(0, -depth, 0)

/** Skirting along the foot of a wall, leaving out the doorways. */
export function skirtingGeometry(length: number, holes: Hole[], height = 0.09, depth = 0.015) {
  const f = new Faces()
  let at = 0
  const put = (a: number, b: number) => {
    if (b - a < 0.02) return
    f.add([a, 0, depth], [b, 0, depth], [b, height, depth], [a, height, depth])
    f.add([a, height, depth], [b, height, depth], [b, height, 0], [a, height, 0])
    f.add([a, 0, 0], [a, 0, depth], [a, height, depth], [a, height, 0])
    f.add([b, 0, depth], [b, 0, 0], [b, height, 0], [b, height, depth])
  }
  for (const h of holes)
    if (h.bottom < height) {
      put(at, h.from - 0.06)
      at = h.to + 0.06
    }
  put(at, length)
  return f.build()
}

/** How far a lowered ceiling edge comes out from the wall, and how far it hangs down. */
export const COVE = { wide: 0.55, drop: 0.2, thick: 0.05, lip: 0.09 }
/** A cove needs room for its lights in the middle. */
export const hasCove = (points: Point[]) => {
  const b = boundsOf(points)
  return Math.min(b.x1 - b.x0, b.z1 - b.z0) > 2 * COVE.wide + 0.8
}
/** The lowered edge of a ceiling: a flat ring with a raised lip that hides the lights. y = 0 is the ceiling. */
export function coveGeometry(points: Point[]) {
  const ring = (from: number, to: number, depth: number, y: number) =>
    new THREE.ExtrudeGeometry(shapeOf(offsetOutline(points, from), [offsetOutline(points, to)]), {
      depth,
      bevelEnabled: false,
    })
      .rotateX(-Math.PI / 2)
      .translate(0, y, 0)
  return {
    ring: ring(0, -COVE.wide, COVE.thick, -COVE.drop),
    lip: ring(-COVE.wide + 0.025, -COVE.wide, COVE.lip - COVE.thick, -COVE.drop + COVE.thick),
  }
}
/** Places for small ceiling lights along the edge of a room, about 1.2 m apart. */
export function downlights(points: Point[], inset = COVE.wide / 2): Point[] {
  return edges(offsetOutline(points, -inset)).flatMap((e) => {
    const n = Math.max(1, Math.round(e.length / 1.25))
    return Array.from({ length: n }, (_, i): Point => {
      const t = ((i + 0.5) / n) * e.length
      return [e.a[0] + e.dir[0] * t, e.a[1] + e.dir[1] * t]
    })
  })
}

export interface Block {
  size: V3
  at: V3
}
export interface Bar {
  from: V3
  to: V3
}
/** The parts of a staircase around the middle of its footprint, starting at the front (+z) and climbing to the back. */
export function stairParts(
  s: Pick<Stairs, 'shape' | 'width'>,
  rise: number,
): { treads: Block[]; risers: Block[]; bars: Bar[] } {
  const { steps, first, w, d } = stairPlan(s, rise),
    h = rise / steps,
    treads: Block[] = [],
    risers: Block[] = [],
    bars: Bar[] = []
  const T = 0.04,
    R = 0.9,
    straight = s.shape === 'straight',
    left = straight ? 0 : -(w - s.width) / 2
  const step = (k: number, x: number, z: number, depth: number, width = s.width) => {
    const top = (k + 1) * h
    treads.push({ size: [width, T, depth + 0.02], at: [x, top - T / 2, z] })
    risers.push({
      size: [width - 0.03, h - T, 0.02],
      at: [x, top - T - (h - T) / 2, z + (depth / 2 - 0.03) * (x > 0.01 ? -1 : 1)],
    })
  }
  const rail = (x: number, z0: number, y0: number, z1: number, y1: number) => {
    const n = Math.max(1, Math.round(Math.abs(z1 - z0) / 0.4))
    bars.push({ from: [x, y0 + R, z0], to: [x, y1 + R, z1] })
    for (let i = 0; i <= n; i++)
      bars.push({
        from: [x, y0 + ((y1 - y0) * i) / n, z0 + ((z1 - z0) * i) / n],
        to: [x, y0 + R + ((y1 - y0) * i) / n, z0 + ((z1 - z0) * i) / n],
      })
  }
  const flight = straight ? steps - 1 : first - 1,
    front = d / 2 - TREAD / 2
  for (let k = 0; k < flight; k++) step(k, left, front - k * TREAD, TREAD)
  const edge = straight ? s.width / 2 - 0.04 : left + s.width / 2 - 0.02
  rail(edge, front, h, front - (flight - 1) * TREAD, flight * h)
  if (straight) rail(-edge, front, h, front - (flight - 1) * TREAD, flight * h)
  else {
    step(first - 1, 0, -d / 2 + s.width / 2, s.width, w)
    const back = -d / 2 + s.width + TREAD / 2,
      n = steps - first - 1
    for (let k = 0; k < n; k++) step(first + k, -left, back + k * TREAD, TREAD)
    if (n > 1) rail(-edge, back, (first + 1) * h, back + (n - 1) * TREAD, (first + n) * h)
  }
  return { treads, risers, bars }
}
