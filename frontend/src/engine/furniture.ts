// Every piece of furniture, at real size. The front faces +z and the origin is on the floor in the middle.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { addModel, type Placed, type ModelName } from './models'
import { KINDS, type Kind, type MaterialKey, type SceneObject } from './scene'
import { mix, rng } from './surfaces'
import { finish, type Matter } from './textures'

const plains = new Map<string, THREE.MeshStandardMaterial>()
/** A smooth material in one colour */
function plain(color: string, rough = 0.6, metal = 0, glow = 0) {
  const key = [color, rough, metal, glow].join()
  let m = plains.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      emissive: glow ? '#ffd9a0' : '#000000',
      emissiveIntensity: glow,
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
const wood = (c: string) => stuff('grain', c),
  cloth = (c: string) => stuff('fabric', c)
const solid = (color: string, rough?: number, metal?: number, glow?: number): Stuff => ({
  m: plain(color, rough, metal, glow),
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
function maker(grp: THREE.Group) {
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
    model: (name: ModelName, at?: Placed) => addModel(grp, name, at),
    put,
  }
}
type Maker = ReturnType<typeof maker>
const legs = (b: Maker, w: number, d: number, h: number, m: Stuff, r = 0.02) => {
  for (const i of [-1, 1]) for (const j of [-1, 1]) b.cyl(r, r * 0.7, h, (i * w) / 2, 0, (j * d) / 2, m)
}
function sofa(b: Maker, w: number, c: string) {
  const s = cloth(c),
    n = w > 1.2 ? (w > 2 ? 3 : 2) : 1,
    arm = 0.17,
    iw = (w - arm * 2) / n
  legs(b, w - 0.2, 0.72, 0.12, wood('#5a3a24'), 0.022)
  b.box(w - 0.04, 0.2, 0.88, 0, 0.11, 0, s, 0.03)
  b.box(w - 0.06, 0.62, 0.17, 0, 0.16, -0.37, s, 0.06).rotation.x = -0.06
  for (const i of [-1, 1]) b.box(arm, 0.48, 0.9, i * (w / 2 - arm / 2), 0.12, 0, s, 0.055)
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * iw
    b.soft(iw - 0.008, 0.17, 0.7, x, 0.3, 0.07, s, 0.1)
    b.soft(iw - 0.02, 0.42, 0.17, x, 0.45, -0.21, s, 0.35).rotation.x = -0.2
  }
  if (n > 1) {
    b.model('pillow', { x: -w / 2 + 0.42, y: 0.46, z: -0.02, rot: 0.35, scale: 0.92, color: mix(c, '#5a1f28', 0.65) })
    b.model('pillow', { x: w / 2 - 0.42, y: 0.46, z: -0.02, rot: -0.35, scale: 0.92, color: mix(c, '#ffffff', 0.55) })
  }
}

// b places parts, c is the main colour, g the group, H the ceiling height
const BUILD: Record<Kind, (b: Maker, c: string, g: THREE.Group, H: number) => unknown> = {
  sofa: (b, c) => sofa(b, 2.2, c),
  armchair: (b, c) => sofa(b, 0.95, c),
  velvetsofa: (b, c) => b.model('velvet-sofa', { z: 0.1, color: c }),
  leathersofa: (b) => b.model('leather-sofa'),
  loungechair: (b, c) => b.model('lounge-chair', { color: c }),
  pouf: (b, c) => b.model('pouf', { color: c }),
  sidetable: (b) => {
    b.model('side-table')
    b.model('vase', { y: 0.55, x: 0.05, scale: 0.7, color: '#c9bba8' })
  },
  basket: (b) => b.model('basket'),
  coffeetable: (b, c) => {
    b.model('coffee-table', { color: c })
    b.model('books', { x: -0.28, y: 0.42, z: 0.04, rot: 0.3 })
    b.model('small-plant', { x: 0.28, y: 0.42, z: -0.02, scale: 0.8 })
  },
  cafeset: (b, c) => {
    b.cyl(0.36, 0.36, 0.025, 0, 0.72, 0, stuff('marble', '#f1efec'))
    b.cyl(0.362, 0.362, 0.018, 0, 0.7, 0, black(), true)
    b.cyl(0.028, 0.028, 0.7, 0, 0.02, 0, black())
    b.cyl(0.2, 0.23, 0.022, 0, 0, 0, black())
    b.model('mug', { x: 0.14, y: 0.745, z: 0.08, rot: 0.8, color: '#f3eee9' })
    b.model('mug', { x: -0.16, y: 0.745, z: -0.06, rot: 3.4, color: '#f3eee9' })
    b.model('chair', { x: -0.55, rot: Math.PI / 2, color: c })
    b.model('chair', { x: 0.55, rot: -Math.PI / 2, color: c })
  },
  dining: (b, c) => {
    const w = wood(c)
    b.box(1.5, 0.04, 0.85, 0, 0.71, 0, w, 0.008)
    for (const i of [-1, 1]) for (const j of [-1, 1]) b.box(0.06, 0.71, 0.06, i * 0.68, 0, j * 0.36, w)
    for (const j of [-1, 1]) b.box(1.3, 0.07, 0.02, 0, 0.64, j * 0.35, w)
    b.model('flowers', { x: 0.02, y: 0.75, z: 0, scale: 1.25 })
    for (const x of [-0.38, 0.38]) {
      b.model('chair', { x, z: -0.64, color: mix(c, '#ffffff', 0.55) })
      b.model('chair', { x, z: 0.64, rot: Math.PI, color: mix(c, '#ffffff', 0.55) })
    }
  },
  chair: (b, c) => b.model('chair', { color: c }),
  stool: (b, c) => {
    b.cyl(0.18, 0.18, 0.045, 0, 0.7, 0, wood(c))
    legs(b, 0.26, 0.26, 0.7, black(), 0.012)
    for (const j of [-1, 1]) b.box(0.24, 0.014, 0.014, 0, 0.24, j * 0.12, black())
  },
  counter: (b, c) => {
    b.box(2.86, 0.08, 0.52, 0, 0, 0, black())
    b.box(2.9, 0.9, 0.56, 0, 0.08, 0, wood(c))
    for (let i = 0; i < 36; i++) b.box(0.042, 0.88, 0.028, -1.4 + i * 0.08, 0.09, 0.292, wood(c), 0.006)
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
  bed: (b, c) => {
    const frame = wood('#8a5f3d'),
      white = cloth('#f4efe9'),
      cover = cloth(c)
    b.box(1.78, 0.2, 2.06, 0, 0.12, 0.03, frame, 0.012)
    legs(b, 1.6, 1.85, 0.13, frame, 0.03)
    b.box(1.8, 1.02, 0.08, 0, 0.06, -1.035, cloth(mix(c, '#3a1a14', 0.2)), 0.035)
    for (let i = 0; i < 4; i++)
      b.soft(0.44, 0.56, 0.06, -0.67 + i * 0.446, 0.5, -0.99, cloth(mix(c, '#3a1a14', 0.2)), 0.3)
    b.box(1.68, 0.22, 1.98, 0, 0.3, 0.04, white, 0.07)
    b.soft(1.8, 0.13, 1.42, 0, 0.42, 0.36, white, 0.25)
    b.soft(1.82, 0.09, 0.72, 0, 0.48, 0.68, cover, 0.25)
    for (const i of [-1, 1]) {
      const p = b.soft(0.7, 0.17, 0.44, i * 0.41, 0.52, -0.72, white, 0.45)
      p.rotation.x = 0.28
      b.model('pillow', { x: i * 0.32, y: 0.55, z: -0.47, rot: i * -0.12, scale: 0.85, color: c })
    }
  },
  nightstand: (b, c) => {
    b.model('nightstand', { color: c })
    b.model('table-lamp', { y: 0.52, x: 0.04, z: -0.03, scale: 0.85, color: '#e6ddd2' })
    b.model('books', { x: -0.1, y: 0.27, z: 0.02, rot: 0.2, scale: 0.75 })
  },
  wardrobe: (b, c) => {
    const w = wood(c)
    b.box(1.56, 0.07, 0.52, 0, 0, 0, black())
    b.box(1.6, 2.06, 0.56, 0, 0.07, -0.01, w)
    for (let i = 0; i < 4; i++) {
      b.box(0.39, 2, 0.02, (i - 1.5) * 0.396, 0.1, 0.28, w, 0.003)
      b.box(0.012, 0.42, 0.024, (i - 1.5) * 0.396 + (i % 2 ? -0.165 : 0.165), 0.9, 0.3, brass(), 0.005)
    }
  },
  desk: (b, c) => {
    const w = wood(c)
    b.box(1.2, 0.035, 0.58, 0, 0.71, -0.25, w, 0.006)
    b.box(0.36, 0.3, 0.5, 0.4, 0.41, -0.26, w)
    for (let i = 0; i < 2; i++) {
      b.box(0.34, 0.135, 0.015, 0.4, 0.42 + i * 0.145, -0.003, w)
      b.box(0.1, 0.01, 0.015, 0.4, 0.485 + i * 0.145, 0.012, brass())
    }
    for (const i of [-1, 1]) for (const j of [-0.5, 0]) b.box(0.035, 0.71, 0.035, i * 0.56, 0, j, black())
    // laptop
    b.box(0.33, 0.014, 0.23, -0.12, 0.746, -0.2, steel(), 0.005)
    const lid = b.box(0.33, 0.22, 0.008, -0.12, 0.755, -0.315, steel(), 0.003)
    lid.rotation.x = -0.25
    const screen = b.box(0.31, 0.2, 0.002, -0.12, 0.765, -0.311, solid('#1a2430', 0.15))
    screen.rotation.x = -0.25
    b.model('table-lamp', { x: 0.42, y: 0.745, z: -0.38, scale: 0.8, color: '#3d4a44' })
    b.model('mug', { x: 0.18, y: 0.745, z: -0.12, scale: 0.9, color: '#c98a7d' })
    b.model('chair', { z: 0.24, rot: Math.PI, color: '#b9a48e' })
  },
  tv: (b, c) => {
    const w = wood(c)
    b.box(1.7, 0.36, 0.4, 0, 0.12, 0, w)
    legs(b, 1.5, 0.28, 0.13, black(), 0.014)
    for (let i = 0; i < 3; i++) {
      b.box(0.555, 0.32, 0.015, (i - 1) * 0.562, 0.14, 0.202, w, 0.003)
      b.box(0.12, 0.01, 0.015, (i - 1) * 0.562, 0.4, 0.215, brass())
    }
    b.box(1.36, 0.78, 0.035, 0, 0.56, -0.06, black(), 0.008)
    b.box(1.33, 0.75, 0.004, 0, 0.575, -0.041, solid('#0c0d10', 0.08), 0.001)
    b.box(0.5, 0.015, 0.2, 0, 0.48, -0.05, black())
    b.box(0.06, 0.08, 0.03, 0, 0.49, -0.07, black())
    b.model('vase', { x: 0.75, y: 0.48, z: 0, color: '#c9bba8' })
  },
  shelf: (b, c) => {
    const w = wood(c),
      R = rng(3),
      covers = ['#8f3a3d', '#e7ddd2', '#b98545', '#39434a', '#c9998a', '#6d7a63', '#d8cbb8']
    for (let i = 0; i < 5; i++) b.box(1.1, 0.028, 0.32, 0, 0.05 + i * 0.44, 0, w)
    for (const i of [-1, 1]) b.box(0.028, 1.86, 0.32, i * 0.536, 0, 0, w)
    b.box(1.06, 1.8, 0.008, 0, 0.05, -0.155, w, 0.002)
    for (let s = 0; s < 4; s++) {
      let x = -0.5
      const end = s % 2 ? 0.08 : 0.46,
        y = 0.078 + s * 0.44
      while (x < end) {
        const t = 0.018 + R() * 0.028,
          h = 0.2 + R() * 0.13
        b.box(t, h, 0.15 + R() * 0.05, x + t / 2, y, 0.02, solid(covers[(R() * covers.length) | 0], 0.75), 0.003)
        x += t + 0.0015
      }
    }
    b.model('vase', { x: 0.33, y: 0.518, z: 0.02, scale: 0.75, color: '#a7b3a4' })
    b.model('small-plant', { x: 0.33, y: 1.398, z: 0, scale: 0.9 })
    b.model('basket', { x: 0, y: 1.838, z: 0, scale: 0.6 })
  },
  plant: (b) => b.model('potted-plant', { x: 0.05, z: 0.09, scale: 1.45 }),
  rug: (b, c) => {
    const s = stuff('carpet', c),
      t = stuff('carpet', mix(c, '#ffffff', 0.45))
    b.box(2.4, 0.016, 1.7, 0, 0, 0, t, 0.006)
    b.box(2.2, 0.017, 1.5, 0, 0.001, 0, s, 0.003)
    b.box(2.08, 0.018, 1.38, 0, 0.002, 0, t, 0.003)
    b.box(2.03, 0.019, 1.33, 0, 0.003, 0, s, 0.003)
  },
  lamp: (b) => b.model('floor-lamp'),
  pendant: (b, c, _g, H) => {
    const y = Math.max(1.65, H - 1.05),
      out = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide })
    b.cyl(0.004, 0.004, H - y - 0.2, 0, y + 0.2, 0, black())
    b.cyl(0.05, 0.05, 0.025, 0, H - 0.025, 0, black())
    const curve = [
      [0.03, 0.24],
      [0.045, 0.215],
      [0.06, 0.2],
      [0.13, 0.15],
      [0.2, 0.075],
      [0.245, 0],
    ].map(([r, h]) => new THREE.Vector2(r, h))
    b.put(new THREE.LatheGeometry(curve, 48), { m: out, w: 1, h: 1 }, 0, y, 0)
    b.ball(0.055, 0, y + 0.07, 0, solid('#fff0d2', 0.8, 0, 2.2)).castShadow = false
  },
  art: (b, c) => {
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
/** An abstract landscape in the chosen colour */
function print(c: string) {
  const cv = document.createElement('canvas'),
    R = rng(11)
  cv.width = 340
  cv.height = 430
  const g = cv.getContext('2d')!,
    sky = g.createLinearGradient(0, 0, 0, 430)
  sky.addColorStop(0, mix(c, '#f6ebdf', 0.72))
  sky.addColorStop(1, mix(c, '#fbf4ea', 0.9))
  g.fillStyle = sky
  g.fillRect(0, 0, 340, 430)
  g.fillStyle = mix(c, '#e8b48c', 0.25)
  g.beginPath()
  g.arc(214, 138, 56, 0, 7)
  g.fill()
  for (let k = 0; k < 5; k++) {
    g.fillStyle = mix(mix(c, '#f3dcc8', 0.6 - k * 0.12), '#2a1a1c', k * 0.13)
    g.beginPath()
    g.moveTo(0, 430)
    const y = 200 + k * 46,
      a = R() * 6,
      q = 20 + R() * 22
    for (let x = 0; x <= 340; x += 5) g.lineTo(x, y + Math.sin(x / (52 + k * 9) + a) * q + Math.sin(x / 21 + a * 2) * 5)
    g.lineTo(340, 430)
    g.fill()
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${R() < 0.5 ? '255,250,240' : '60,30,25'},${R() * 0.09})`
    g.fillRect(R() * 340, R() * 430, 2, 1)
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })
}

export function buildObject(o: Pick<SceneObject, 'kind' | 'color'>, ceiling: number): THREE.Group {
  const g = new THREE.Group()
  BUILD[o.kind](maker(g), o.color ?? KINDS[o.kind].color, g, ceiling)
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
