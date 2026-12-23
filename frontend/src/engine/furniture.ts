// Every piece of furniture, at real size. The front faces +z and the origin is on the floor in the middle.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { addModel, type ModelName, type Placed, type ProductName, type Sheen } from './models'
import { glow } from './lamps'
import { KINDS, type Kind, type MaterialKey, type SceneObject } from './scene'
import { print } from './print'
import { rng } from './surfaces'
import type { Matter } from './paint'
import { finish, picture } from './textures'

const plains = new Map<string, THREE.MeshStandardMaterial>()
/** A smooth material in one colour */
function plain(color: string, rough = 0.6, metal = 0, shine = 0, light = '#ffd9a0') {
  const key = [color, rough, metal, shine, light].join()
  let m = plains.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      emissive: shine ? light : '#000000',
      emissiveIntensity: shine,
    })
    m.userData.shared = true
    plains.set(key, m)
  }
  return m
}
interface Stuff {
  m: THREE.Material
  w: number
  h: number
}
const stuff = (material: MaterialKey | Matter, color: string): Stuff => {
  const f = finish({ material, color, tile_cm: 0 })
  return { m: f.material, w: f.w, h: f.h }
}
const wood = (c: string) => stuff('grain', c)
const solid = (color: string, rough?: number, metal?: number, shine?: number, light?: string): Stuff => ({
  m: plain(color, rough, metal, shine, light),
  w: 1,
  h: 1,
})
const steel = () => solid('#c4c2c0', 0.28, 1),
  black = () => solid('#1d1b1c', 0.45, 0.6),
  brass = () => solid('#b98d45', 0.3, 1)

/** Lays a pattern on a shape in real size, from the side each face looks to. `along` is the axis that wood grain follows. */
function wrap(g: THREE.BufferGeometry, s: Stuff, along: 'x' | 'y' | 'z', shift: number) {
  const p = g.attributes.position,
    n = g.attributes.normal,
    uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const v = { x: p.getX(i), y: p.getY(i), z: p.getZ(i) },
      a = Math.abs(n.getX(i)),
      b = Math.abs(n.getY(i)),
      c = Math.abs(n.getZ(i))
    const face = b >= a && b >= c ? (['x', 'z'] as const) : a >= c ? (['z', 'y'] as const) : (['x', 'y'] as const)
    const [u, w] = face[1] === along ? [face[1], face[0]] : face
    uv[i * 2] = (v[u] + shift) / s.w
    uv[i * 2 + 1] = (v[w] + shift * 0.7) / s.h
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}
/** Lays one picture over the top of a flat piece. */
function cover(g: THREE.BufferGeometry, w: number, d: number) {
  const { position: p, uv } = g.attributes
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, 0.5 - p.getZ(i) / d)
}
function maker(grp: THREE.Group, sheen: Sheen = {}, lit?: string) {
  let count = 0
  const put = (g: THREE.BufferGeometry, s: Stuff, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, s.m)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    grp.add(o)
    return o
  }
  return {
    /** y is the underside; r rounds the edges */
    box: (w: number, h: number, d: number, x: number, y: number, z: number, s: Stuff, r = 0.004) => {
      const g = new RoundedBoxGeometry(w, h, d, r > 0.02 ? 5 : 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).translate(
        0,
        h / 2,
        0,
      )
      return put(wrap(g, s, w >= h && w >= d ? 'x' : h >= d ? 'y' : 'z', ++count * 0.37), s, x, y, z)
    },
    /** A cushion: a rounded box that swells in the middle */
    soft: (w: number, h: number, d: number, x: number, y: number, z: number, s: Stuff, puff = 0.12) => {
      const g = new RoundedBoxGeometry(w, h, d, 6, Math.min(0.06, h / 2.1, w / 2.1, d / 2.1)),
        p = g.attributes.position
      const [A, B, C] = [w / 2, h / 2, d / 2],
        thin = Math.min(w, h, d)
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i) / A,
          b = p.getY(i) / B,
          c = p.getZ(i) / C,
          k = puff * thin
        if (thin === h) p.setY(i, p.getY(i) + Math.sign(b) * k * (1 - a * a) * (1 - c * c))
        else if (thin === d) p.setZ(i, p.getZ(i) + Math.sign(c) * k * (1 - a * a) * (1 - b * b))
        else p.setX(i, p.getX(i) + Math.sign(a) * k * (1 - b * b) * (1 - c * c))
      }
      g.computeVertexNormals()
      g.translate(0, h / 2, 0)
      return put(wrap(g, s, 'x', ++count * 0.37), s, x, y, z)
    },
    cyl: (r1: number, r2: number, h: number, x: number, y: number, z: number, s: Stuff, open = false) => {
      const g = new THREE.CylinderGeometry(r1, r2, h, 40, 1, open).translate(0, h / 2, 0)
      return put(r1 > 0.1 ? wrap(g, s, 'x', ++count * 0.37) : g, s, x, y, z)
    },
    ball: (r: number, x: number, y: number, z: number, s: Stuff) =>
      put(new THREE.SphereGeometry(r, 24, 16), s, x, y, z),
    model: (name: ModelName | ProductName, at: Placed = {}) =>
      addModel(grp, name, 'color' in at ? { ...at, sheen } : at),
    /** The finish of the part that takes another colour, as dull or shiny as chosen */
    main: (material: MaterialKey | Matter, color: string): Stuff => {
      const f = finish({ material, color, tile_cm: 0, ...sheen })
      return { m: f.material, w: f.w, h: f.h }
    },
    paint: (color: string, metal = 0): Stuff => solid(color, sheen.rough ?? 0.45, metal),
    /** The face of a lamp that light comes out of */
    lens: (): Stuff => solid('#f3efe8', 0.35, 0, lit ? 3 : 0, lit),
    put,
  }
}
type Maker = ReturnType<typeof maker>
/** Heights of the bookcase's boards */
const BOARDS = [0.62, 0.95, 1.26, 1.57]
// Pieces made of several parts. b places parts and c is the main colour, undefined for the usual one.
const BUILD: Partial<Record<Kind, (b: Maker, c?: string) => unknown>> = {
  cafeset: (b, c) => {
    b.cyl(0.36, 0.36, 0.025, 0, 0.72, 0, stuff('marble', '#f1efec'))
    b.cyl(0.362, 0.362, 0.018, 0, 0.7, 0, black(), true)
    b.cyl(0.028, 0.028, 0.7, 0, 0.02, 0, black())
    b.cyl(0.2, 0.23, 0.022, 0, 0, 0, black())
    b.model('mug', { x: 0.14, y: 0.745, z: 0.08, rot: 0.8, color: '#f3eee9' })
    b.model('mug', { x: -0.16, y: 0.745, z: -0.06, rot: 3.4, color: '#f3eee9' })
    b.model('shellchair', { x: -0.58, rot: Math.PI / 2, color: c })
    b.model('shellchair', { x: 0.58, rot: -Math.PI / 2, color: c })
  },
  dining: (b, c) => {
    b.model('smalldining')
    b.model('flowers', { x: 0.02, y: 0.765, z: 0, scale: 1.25 })
    for (const x of [-0.4, 0.4]) {
      b.model('chair', { x, z: -0.67, color: c })
      b.model('chair', { x, z: 0.67, rot: Math.PI, color: c })
    }
  },
  counter: (b, c = KINDS.counter.color) => {
    b.box(2.86, 0.08, 0.52, 0, 0, 0, black())
    b.box(2.9, 0.9, 0.56, 0, 0.08, 0, b.main('grain', c))
    for (let i = 0; i < 36; i++) b.box(0.042, 0.88, 0.028, -1.4 + i * 0.08, 0.09, 0.292, b.main('grain', c), 0.006)
    b.box(3, 0.04, 0.75, 0, 0.98, 0, stuff('marble', '#f1efec'), 0.006)
    // coffee machine
    b.box(0.68, 0.05, 0.46, -0.85, 1.03, -0.03, black(), 0.012)
    b.box(0.66, 0.2, 0.3, -0.85, 1.2, -0.09, steel(), 0.02)
    b.box(0.66, 0.14, 0.1, -0.85, 1.07, -0.18, steel(), 0.01)
    b.box(0.6, 0.012, 0.24, -0.85, 1.4, -0.08, brass())
    for (const x of [-1, -0.7]) {
      b.cyl(0.032, 0.032, 0.05, x, 1.15, 0.08, brass())
      b.box(0.025, 0.02, 0.15, x, 1.165, 0.17, black(), 0.008)
    }
    for (let i = 0; i < 6; i++)
      b.model('mug', {
        x: -1.08 + (i % 3) * 0.14,
        y: 1.412,
        z: -0.14 + ((i / 3) | 0) * 0.11,
        scale: 0.75,
        color: '#f3eee9',
      })
    // display case
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.16,
      roughness: 0.02,
    })
    b.box(0.9, 0.02, 0.42, 0.7, 1.02, 0, wood('#8a5a37'))
    b.box(0.9, 0.3, 0.42, 0.7, 1.04, 0, { m: glass, w: 1, h: 1 }).castShadow = false
    for (let i = 0; i < 10; i++) {
      const o = b.ball(
        0.055,
        0.36 + (i % 5) * 0.17,
        1.07,
        i < 5 ? 0.09 : -0.09,
        solid(['#c98645', '#8a5530', '#dba765'][i % 3], 0.7),
      )
      o.scale.set(1.15, 0.62, 0.85)
    }
    b.model('small-plant', { x: 1.32, y: 1.02, z: 0.05, scale: 0.8 })
  },
  nightstand: (b) => {
    b.model('nightstand')
    b.model('tablelamp', { y: 0.618, x: 0.05, z: -0.03, scale: 0.72 })
    b.model('books', { x: -0.11, y: 0.618, z: 0.06, rot: 0.25, scale: 0.6 })
  },
  desk: (b, c) => {
    b.model('desktable', { z: -0.31 })
    const y = 0.755
    b.box(0.33, 0.014, 0.23, -0.05, y, -0.22, steel(), 0.005)
    b.box(0.33, 0.22, 0.008, -0.05, y + 0.009, -0.335, steel(), 0.003).rotation.x = -0.25
    b.box(0.31, 0.2, 0.002, -0.05, y + 0.019, -0.331, solid('#1a2430', 0.15)).rotation.x = -0.25
    b.model('globelamp', { x: 0.45, y, z: -0.36 })
    b.model('mug', { x: 0.27, y, z: -0.14, scale: 0.9, color: '#c98a7d' })
    b.model('taskchair', { z: 0.26, rot: Math.PI, color: c })
  },
  tv: (b) => {
    b.model('tvbench')
    b.box(1.36, 0.78, 0.035, 0, 0.47, -0.08, black(), 0.008)
    b.box(1.33, 0.75, 0.004, 0, 0.485, -0.061, solid('#0c0d10', 0.08), 0.001)
    b.box(0.5, 0.015, 0.2, 0, 0.415, -0.07, black())
    b.box(0.06, 0.08, 0.03, 0, 0.42, -0.09, black())
    b.model('vase', { x: 0.78, y: 0.415, z: 0, color: '#c9bba8' })
  },
  shelf: (b) => {
    const R = rng(3),
      covers = ['#8f3a3d', '#e7ddd2', '#b98545', '#39434a', '#c9998a', '#6d7a63', '#d8cbb8']
    b.model('bookcase')
    BOARDS.forEach((y, s) => {
      let x = s % 2 ? -0.12 : -0.36
      const end = s % 2 ? 0.36 : 0.12
      while (x < end) {
        const t = 0.018 + R() * 0.028,
          h = 0.17 + R() * 0.07
        b.box(t, h, 0.15 + R() * 0.05, x + t / 2, y, 0.04, solid(covers[(R() * covers.length) | 0], 0.75), 0.003)
        x += t + 0.0015
      }
      const at = { x: s % 2 ? -0.26 : 0.26, y, z: 0.04 }
      if (s % 2) b.model('small-plant', { ...at, scale: 0.8 })
      else b.model('vase', { ...at, scale: 0.75, color: '#a7b3a4' })
    })
  },
  georug: (b) => {
    const o = b.box(3, 0.018, 2.2, 0, 0, 0, { m: picture('georug', 1, 0.8), w: 3, h: 2.2 }, 0.006)
    cover(o.geometry, 3, 2.2)
  },
  plainrug: (b, c = KINDS.plainrug.color) => b.box(1.2, 0.018, 0.7, 0, 0, 0, b.main('carpet', c), 0.008),
  shelfset: (b) => {
    b.model('floatshelf')
    b.model('cactus', { x: 0.38, y: 0.025, z: 0.12, scale: 1.15 })
    const pages = solid('#f3efe6', 0.9)
    for (const [w, h, d, y, r, c] of [
      [0.25, 0.026, 0.18, 0.025, 0.12, '#d9c7a4'],
      [0.24, 0.03, 0.17, 0.051, -0.1, '#a9343a'],
    ] as const) {
      b.box(w - 0.008, h - 0.006, d - 0.01, 0.02, y + 0.003, 0.12, pages, 0.001).rotation.y = r
      for (const k of [y, y + h - 0.003]) b.box(w, 0.003, d, 0.02, k, 0.12, solid(c, 0.6), 0.001).rotation.y = r
      const spine = b.box(
        0.004,
        h,
        d,
        0.02 - Math.cos(r) * (w / 2),
        y,
        0.12 + Math.sin(r) * (w / 2),
        solid(c, 0.6),
        0.001,
      )
      spine.rotation.y = r
    }
    // a small picture that leans on the wall
    const f = b.box(0.2, 0.27, 0.014, -0.36, 0.026, 0.075, solid('#d6d3cd', 0.4), 0.003)
    f.rotation.x = -0.2
    const p = b.put(new THREE.PlaneGeometry(0.17, 0.24), { m: print('#c9a05a', 5), w: 1, h: 1 }, 0, 0.135, 0.0075)
    f.add(p)
  },
  bedsideset: (b) => {
    b.model('floatnight')
    b.model('flowers', { x: -0.14, y: 0.17, z: 0.2, scale: 1.9 })
    b.model('books', { x: 0.13, y: 0.17, z: 0.2, rot: 0.15, scale: 0.7 })
  },
  plant: (b) => b.model('potted-plant', { x: 0.05, z: 0.09, scale: 1.45 }),
  basket: (b) => b.model('basket'),
  singlebed: (b, c) => {
    b.model('singlebed', { color: c })
    b.box(0.96, 0.2, 1.98, 0, 0.36, 0.05, stuff('fabric', '#f4f1ec'), 0.05)
    b.box(1, 0.06, 1.3, 0, 0.53, 0.42, stuff('fabric', c ?? '#8d9a91'), 0.03)
    b.model('pillow', { y: 0.6, z: -0.68, color: '#f4f1ec' })
  },
  whitepot: (b) => {
    b.model('whitepot')
    b.model('small-plant', { y: 0.36, scale: 2.1 })
  },
  downspot: (b, c = KINDS.downspot.color) => {
    b.cyl(0.045, 0.043, 0.01, 0, -0.01, 0, b.paint(c))
    b.cyl(0.03, 0.03, 0.003, 0, -0.012, 0, b.lens())
  },
  flushlight: (b, c = KINDS.flushlight.color) => {
    b.cyl(0.19, 0.19, 0.03, 0, -0.03, 0, b.paint(c))
    const dome = b.put(
      new THREE.SphereGeometry(0.205, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      b.lens(),
      0,
      -0.03,
      0,
    )
    dome.scale.y = 0.34
    dome.castShadow = false
  },
  panellight: (b, c = KINDS.panellight.color) => {
    b.box(0.6, 0.014, 0.6, 0, -0.014, 0, b.paint(c), 0.002)
    b.box(0.56, 0.004, 0.56, 0, -0.018, 0, b.lens(), 0.001)
  },
  tracklight: (b, c = KINDS.tracklight.color) => {
    b.box(1.3, 0.03, 0.035, 0, -0.03, 0, b.paint(c, 0.4), 0.002)
    for (const x of [-0.45, 0, 0.45]) {
      b.cyl(0.008, 0.008, 0.06, x, -0.09, 0, b.paint(c, 0.4))
      const head = b.cyl(0.032, 0.032, 0.13, x, -0.09, 0, b.paint(c, 0.4))
      // the head hangs from its middle and points at the wall behind
      head.geometry.translate(0, -0.12, 0)
      head.rotation.x = 0.53
      const face = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.003, 28).translate(0, -0.1215, 0),
        b.lens().m,
      )
      head.add(face)
    }
  },
  ledstrip: (b) => {
    b.box(1.2, 0.018, 0.016, 0, -0.009, 0.008, b.paint('#e9e6e1'), 0.002)
    b.box(1.18, 0.01, 0.003, 0, -0.005, 0.0165, b.lens(), 0.001)
  },
  art: (b, c = KINDS.art.color) => {
    const w = 0.88,
      h = 1.1,
      f = wood('#4a3022')
    for (const i of [-1, 1]) {
      b.box(0.03, h + 0.06, 0.035, (i * (w + 0.03)) / 2, -h / 2 - 0.03, 0.02, f, 0.003)
      b.box(w + 0.06, 0.03, 0.035, 0, (i * (h + 0.03)) / 2 - 0.015, 0.02, f, 0.003)
    }
    b.box(w, h, 0.012, 0, -h / 2, 0.008, solid('#f7f3ee', 0.9), 0.001)
    b.put(new THREE.PlaneGeometry(w - 0.2, h - 0.24), { m: print(c), w: 1, h: 1 }, 0, 0, 0.016).castShadow = false
  },
}
export function buildObject(
  o: Pick<SceneObject, 'kind' | 'color' | 'rough' | 'polish'>,
  ceiling: number,
  /** The colour of its light in kelvin when it is on */
  kelvin?: number,
): THREE.Group {
  const g = new THREE.Group(),
    lit = kelvin ? glow(kelvin) : undefined
  // hanging things are drawn down from the ceiling
  const top = KINDS[o.kind].place === 'ceiling' ? ceiling : 0
  const b = maker(g, { rough: o.rough, polish: o.polish }, lit),
    set = BUILD[o.kind],
    color = o.color ?? undefined
  if (set) {
    set(b, color)
    for (const part of g.children) part.position.y += top
  } else b.model(o.kind as ProductName, { y: top, color, lit })
  return g
}
/** Frees what belongs to this piece alone. Models and finishes are shared and stay. */
export function disposeObject(g: THREE.Group) {
  g.traverse((m) => {
    if (!(m instanceof THREE.Mesh) || m.userData.shared) return
    m.geometry.dispose()
    if (!m.material.userData.shared) {
      m.material.map?.dispose()
      m.material.dispose()
    }
  })
}
