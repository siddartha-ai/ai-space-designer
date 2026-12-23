import * as THREE from 'three'
import { KINDS, type Kind, type SceneObject } from './scene'
import { mix, rng } from './surfaces'

const std = (c: string, r = 0.75, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })
function rbox(w: number, h: number, d: number, r: number) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)
  const s = new THREE.Shape(),
    a = w / 2 - r,
    b = d / 2 - r,
    k = Math.min(r, a * 0.6, b * 0.6)
  s.moveTo(-a + k, -b)
  s.lineTo(a - k, -b)
  s.quadraticCurveTo(a, -b, a, -b + k)
  s.lineTo(a, b - k)
  s.quadraticCurveTo(a, b, a - k, b)
  s.lineTo(-a + k, b)
  s.quadraticCurveTo(-a, b, -a, b - k)
  s.lineTo(-a, -b + k)
  s.quadraticCurveTo(-a, -b, -a + k, -b)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: h - 2 * r,
    bevelSize: r,
    bevelThickness: r,
    bevelSegments: 3,
    curveSegments: 4,
  })
  g.rotateX(-Math.PI / 2)
  g.translate(0, r, 0)
  return g
}
const WOOD = '#8a5a37',
  INK = '#2b2627'
function maker(grp: THREE.Group) {
  const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    grp.add(o)
    return o
  }
  return {
    box: (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, r = 0.02) =>
      put(r ? rbox(w, h, d, r) : new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), m, x, y, z),
    cyl: (r1: number, r2: number, h: number, x: number, y: number, z: number, m: THREE.Material) =>
      put(new THREE.CylinderGeometry(r1, r2, h, 28).translate(0, h / 2, 0), m, x, y, z),
    ball: (r: number, x: number, y: number, z: number, m: THREE.Material) =>
      put(new THREE.SphereGeometry(r, 20, 14), m, x, y, z),
    put,
  }
}
type Maker = ReturnType<typeof maker>
function chair(x: number, z: number, rot: number, c: string) {
  const g = new THREE.Group(),
    k = maker(g),
    m = std(c),
    l = std(WOOD)
  k.box(0.44, 0.06, 0.44, 0, 0.44, 0, m, 0.025)
  k.box(0.44, 0.4, 0.05, 0, 0.52, -0.2, m, 0.022)
  for (const i of [-1, 1]) for (const j of [-1, 1]) k.cyl(0.018, 0.013, 0.44, i * 0.18, 0, j * 0.18, l)
  g.position.set(x, 0, z)
  g.rotation.y = rot
  return g
}
const legs = (b: Maker, w: number, d: number, h: number, m: THREE.Material, r = 0.02) => {
  for (const i of [-1, 1]) for (const j of [-1, 1]) b.cyl(r, r * 0.8, h, (i * w) / 2, 0, (j * d) / 2, m)
}
function sofa(b: Maker, w: number, c: string) {
  const m = std(c, 0.9),
    s = std(mix(c, '#ffffff', 0.1), 0.9),
    n = w > 1.2 ? (w > 2 ? 3 : 2) : 1,
    iw = (w - 0.36) / n
  legs(b, w - 0.2, 0.7, 0.12, std(WOOD))
  b.box(w, 0.24, 0.88, 0, 0.1, 0, m, 0.05)
  b.box(w, 0.66, 0.2, 0, 0.14, -0.36, m, 0.07)
  for (const i of [-1, 1]) b.box(0.18, 0.46, 0.88, i * (w / 2 - 0.09), 0.12, 0, m, 0.07)
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * iw
    b.box(iw - 0.01, 0.17, 0.66, x, 0.32, 0.09, s, 0.06)
    b.box(iw - 0.03, 0.36, 0.16, x, 0.46, -0.2, s, 0.07).rotation.x = -0.15
  }
}
const glow = () => new THREE.MeshStandardMaterial({ color: '#fff0d2', emissive: '#ffdc9e', emissiveIntensity: 0.8 })

// b places parts, c is the main colour, g the group, H the ceiling height
const BUILD: Record<Kind, (b: Maker, c: string, g: THREE.Group, H: number) => unknown> = {
  sofa: (b, c) => sofa(b, 2.2, c),
  armchair: (b, c) => sofa(b, 0.9, c),
  coffeetable: (b, c) => {
    b.box(1.1, 0.05, 0.6, 0, 0.36, 0, std(c, 0.45), 0.02)
    legs(b, 0.9, 0.42, 0.36, std(INK))
  },
  cafeset: (b, c, g) => {
    b.cyl(0.36, 0.36, 0.035, 0, 0.72, 0, std('#f3eee9', 0.2))
    b.cyl(0.03, 0.03, 0.72, 0, 0, 0, std(INK, 0.4, 0.5))
    b.cyl(0.21, 0.23, 0.025, 0, 0, 0, std(INK, 0.4, 0.5))
    b.cyl(0.04, 0.032, 0.08, 0.12, 0.755, 0.06, std('#ffffff', 0.3))
    g.add(chair(-0.6, 0, Math.PI / 2, c), chair(0.6, 0, -Math.PI / 2, c))
  },
  dining: (b, c, g) => {
    b.box(1.5, 0.045, 0.85, 0, 0.71, 0, std(c, 0.5), 0.02)
    legs(b, 1.3, 0.68, 0.71, std(c), 0.03)
    for (const x of [-0.38, 0.38])
      g.add(chair(x, -0.65, 0, mix(c, '#ffffff', 0.35)), chair(x, 0.65, Math.PI, mix(c, '#ffffff', 0.35)))
  },
  chair: (_b, c, g) => g.add(chair(0, 0, 0, c)),
  stool: (b, c) => {
    b.cyl(0.18, 0.18, 0.05, 0, 0.7, 0, std(c))
    legs(b, 0.25, 0.25, 0.7, std(INK, 0.4, 0.5), 0.013)
  },
  counter: (b, c) => {
    b.box(2.9, 0.98, 0.6, 0, 0, 0, std(c, 0.6), 0.02)
    for (let i = 0; i < 24; i++)
      b.box(0.05, 0.86, 0.03, -1.38 + i * 0.12, 0.08, 0.31, std(mix(c, '#ffffff', 0.08), 0.6), 0)
    b.box(3, 0.05, 0.75, 0, 0.98, 0, std('#f1ece7', 0.2), 0.015)
    const s = std('#c9c6c4', 0.25, 0.8)
    b.box(0.62, 0.34, 0.42, -0.8, 1.03, -0.03, s, 0.03)
    b.box(0.56, 0.05, 0.36, -0.8, 1.39, -0.03, std(INK), 0.015)
    b.cyl(0.02, 0.02, 0.1, -0.95, 1.1, 0.2, std(INK))
    b.cyl(0.02, 0.02, 0.1, -0.65, 1.1, 0.2, std(INK))
    b.box(
      0.8,
      0.3,
      0.4,
      0.7,
      1.03,
      0,
      new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, roughness: 0.05 }),
      0.02,
    )
    for (let i = 0; i < 4; i++)
      b.ball(0.06, 0.42 + i * 0.19, 1.09, 0, std(['#c98645', '#7a4526', '#e0b27a', '#b5533c'][i]))
  },
  bed: (b, c) => {
    b.box(1.75, 0.28, 2.1, 0, 0.06, 0, std(WOOD), 0.03)
    b.box(1.8, 1.05, 0.1, 0, 0, -1.02, std(c, 0.9), 0.045)
    b.box(1.66, 0.22, 1.96, 0, 0.32, 0.03, std('#f7f2ee', 0.95), 0.08)
    b.box(1.72, 0.14, 1.3, 0, 0.45, 0.38, std(c, 0.95), 0.06)
    for (const i of [-1, 1]) b.box(0.66, 0.15, 0.4, i * 0.4, 0.52, -0.7, std('#ffffff', 0.95), 0.07)
  },
  nightstand: (b, c) => {
    b.box(0.46, 0.46, 0.4, 0, 0.08, 0, std(c), 0.02)
    b.box(0.4, 0.17, 0.02, 0, 0.3, 0.2, std(mix(c, '#ffffff', 0.12)), 0)
    b.cyl(0.06, 0.07, 0.18, 0, 0.54, 0, std('#e9dcd2'))
    b.cyl(0.1, 0.15, 0.18, 0, 0.72, 0, glow())
  },
  wardrobe: (b, c) => {
    b.box(1.6, 2.1, 0.58, 0, 0.02, 0, std(c), 0.015)
    for (let i = 0; i < 3; i++) {
      b.box(0.5, 2, 0.02, (i - 1) * 0.525, 0.07, 0.29, std(mix(c, '#ffffff', 0.12)), 0)
      b.box(0.015, 0.3, 0.025, (i - 1) * 0.525 + 0.2, 0.95, 0.31, std(INK), 0)
    }
  },
  desk: (b, c, g) => {
    const m = std(c)
    b.box(1.2, 0.04, 0.55, 0, 0.72, -0.27, m, 0.015)
    for (const i of [-1, 1]) b.box(0.04, 0.72, 0.5, i * 0.56, 0, -0.27, m, 0)
    b.cyl(0.07, 0.08, 0.02, 0.42, 0.76, -0.35, std(INK))
    b.cyl(0.01, 0.01, 0.3, 0.42, 0.76, -0.35, std(INK))
    b.cyl(0.05, 0.1, 0.12, 0.42, 1.04, -0.35, glow())
    g.add(chair(0, 0.28, Math.PI, '#c8b2a4'))
  },
  tv: (b, c) => {
    b.box(1.7, 0.42, 0.4, 0, 0.08, 0, std(c), 0.02)
    b.box(1.3, 0.76, 0.04, 0, 0.62, -0.05, std('#171517', 0.15), 0.01)
    b.box(0.4, 0.12, 0.1, 0, 0.5, -0.05, std(INK), 0)
  },
  shelf: (b, c) => {
    const m = std(c),
      R = rng(3)
    for (let i = 0; i < 5; i++) b.box(1.1, 0.03, 0.32, 0, 0.05 + i * 0.44, 0, m, 0)
    for (const i of [-1, 1]) b.box(0.03, 1.84, 0.32, i * 0.535, 0, 0, m, 0)
    for (let s = 0; s < 4; s++) {
      let x = -0.48
      while (x < 0.36) {
        if (R() < 0.18) {
          x += 0.16
          continue
        }
        const w = 0.03 + R() * 0.03,
          h = 0.2 + R() * 0.14
        b.box(
          w,
          h,
          0.2,
          x,
          0.08 + s * 0.44,
          0,
          std(['#9e3b3f', '#e7ddd2', '#c98645', '#3d3436', '#d9a08f'][(R() * 5) | 0]),
          0,
        )
        x += w + 0.004
      }
    }
  },
  plant: (b, c) => {
    b.cyl(0.2, 0.15, 0.34, 0, 0, 0, std(c))
    b.cyl(0.18, 0.18, 0.02, 0, 0.325, 0, std('#3a2a22'))
    const R = rng(5)
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4,
        l = 0.45 + R() * 0.5,
        g = new THREE.SphereGeometry(1, 10, 8).scale(0.075, l / 2, 0.018).translate(0, l / 2, 0),
        o = b.put(g, std(i % 3 ? '#3f7a4d' : '#5d9a5f', 0.7), 0, 0.34, 0)
      o.rotation.set(0, a, 0)
      o.rotateX(0.25 + R() * 0.65)
    }
  },
  rug: (b, c) => {
    b.box(2.4, 0.012, 1.7, 0, 0.002, 0, std(c, 1), 0)
    b.box(2.16, 0.013, 1.46, 0, 0.004, 0, std(mix(c, '#ffffff', 0.5), 1), 0)
    b.box(2.04, 0.014, 1.34, 0, 0.006, 0, std(c, 1), 0)
  },
  lamp: (b, c) => {
    b.cyl(0.15, 0.16, 0.025, 0, 0, 0, std(c))
    b.cyl(0.013, 0.013, 1.45, 0, 0, 0, std(c))
    b.cyl(0.14, 0.21, 0.28, 0, 1.4, 0, glow())
  },
  pendant: (b, c, _g, H) => {
    const y = Math.max(1.7, H - 0.95)
    b.cyl(0.006, 0.006, H - y - 0.2, 0, y + 0.2, 0, std(INK))
    b.cyl(0.05, 0.24, 0.22, 0, y, 0, std(c, 0.35, 0.4))
    b.ball(0.07, 0, y + 0.01, 0, glow())
  },
  art: (b, c) => {
    const w = 0.88,
      h = 1.1
    b.box(w + 0.08, h + 0.08, 0.035, 0, -h / 2 - 0.04, 0.02, std(INK), 0)
    const cv = document.createElement('canvas')
    cv.width = 320
    cv.height = 400
    const g = cv.getContext('2d')!
    g.fillStyle = '#f3e6dc'
    g.fillRect(0, 0, 320, 400)
    g.fillStyle = c
    g.beginPath()
    g.arc(170, 150, 85, 0, 7)
    g.fill()
    g.fillStyle = mix(c, '#2a0d12', 0.6)
    g.beginPath()
    g.moveTo(0, 400)
    g.quadraticCurveTo(90, 190, 320, 330)
    g.lineTo(320, 400)
    g.fill()
    const t = new THREE.CanvasTexture(cv)
    t.colorSpace = THREE.SRGBColorSpace
    b.put(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), 0, 0, 0.042)
  },
}

export function buildObject(o: Pick<SceneObject, 'kind' | 'color'>, ceiling: number): THREE.Group {
  const g = new THREE.Group()
  BUILD[o.kind](maker(g), o.color ?? KINDS[o.kind].color, g, ceiling)
  return g
}
