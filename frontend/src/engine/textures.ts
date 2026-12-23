// Turns a finish into a three.js material, with colour, roughness and relief.
// The pictures in public/materials are made by scripts/textures.py.
import * as THREE from 'three'
import type { MaterialKey, Surface } from './scene'
import { lum, mix } from './surfaces'

/** `file` is the picture set. w and h are the metres one picture covers, or the number of tiles in it. */
interface Look {
  file: string
  w: number
  h?: number
  tiles?: boolean
  relief?: number
  over?: 'own' | 'vein'
  /** Width of the pictures in pixels, 1024 when left out */
  px?: number
}
/** Finishes used on furniture only */
export type Matter = 'grain' | 'leather' | 'linen'
const LOOKS: Record<MaterialKey | Matter, Look> = {
  marble: { file: 'marble', w: 4, tiles: true, relief: 0.5, over: 'vein' },
  travertine: { file: 'travertine', w: 4, tiles: true },
  granite: { file: 'granite', w: 4, tiles: true, relief: 0.5 },
  slate: { file: 'slate', w: 4, tiles: true },
  terrazzo: { file: 'terrazzo', w: 1.6, over: 'own' },
  tile: { file: 'tile', w: 6, tiles: true, relief: 0.7, over: 'own' },
  hexagon: { file: 'hexagon', w: 8, h: 8 * 0.866, tiles: true, relief: 0.7, over: 'own' },
  zellige: { file: 'zellige', w: 8, tiles: true, over: 'own' },
  terracotta: { file: 'terracotta', w: 6, tiles: true, over: 'own' },
  checker: { file: 'marble', w: 4, tiles: true, relief: 0.5, over: 'vein' },
  wood: { file: 'wood', w: 2.2, h: 1.1, px: 2048 },
  herringbone: { file: 'herringbone', w: 0.96, px: 2048 },
  concrete: { file: 'concrete', w: 3, relief: 0.6 },
  carpet: { file: 'carpet', w: 0.7 },
  paint: { file: 'paint', w: 1.2, relief: 0.35 },
  plaster: { file: 'plaster', w: 2.6, relief: 0.7 },
  brick: { file: 'brick', w: 0.96, h: 0.9, over: 'own' },
  stone: { file: 'stone', w: 1.8 },
  subway: { file: 'subway', w: 0.8, over: 'own' },
  panel: { file: 'panel', w: 1.6, h: 2.6, px: 2048 },
  oakpanel: { file: 'oakpanel', w: 2.4, h: 3.4, px: 2048 },
  stripe: { file: 'fabric', w: 0.6, relief: 0.4 },
  fabric: { file: 'fabric', w: 0.45, relief: 0.8 },
  metal: { file: 'metal', w: 1, relief: 0.5 },
  grain: { file: 'grain', w: 1.3, relief: 0.6, px: 2048 },
  linen: { file: 'fabric', w: 0.2, relief: 0.35 },
  leather: { file: 'leather', w: 0.6, relief: 0.8 },
}
export interface FinishOf {
  material: MaterialKey | Matter
  color: string
  tile_cm: number
  rough?: number | null
  polish?: number
  scale?: number
}

const images = new Map<string, Promise<HTMLImageElement | null>>()
/** One of the pictures, or null when it cannot be loaded. */
function image(name: string): Promise<HTMLImageElement | null> {
  let p = images.get(name)
  if (!p) {
    p = new Promise((done) => {
      const i = new Image()
      i.onload = () => done(i)
      i.onerror = () => {
        images.delete(name)
        done(null)
      }
      i.src = `${import.meta.env.BASE_URL}materials/${name}.webp`
    })
    images.set(name, p)
  }
  return p
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
function pixels(i: HTMLImageElement, size: number, rows = 1) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size * rows
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(i, 0, 0, size, size * rows)
  return { canvas: c, g, data: g.getImageData(0, 0, size, size * rows) }
}

/** Colours a finish. Gives the colour picture, and with `full` the roughness picture too. */
export async function paint(s: FinishOf, px = 0, full = true) {
  const look = LOOKS[s.material],
    size = px || (look.px ?? 1024)
  const [map, over] = await Promise.all([image(look.file + '-map'), look.over ? image(look.file + '-over') : null])
  if (!map) return null
  const m = pixels(map, size, 2),
    a = m.data.data,
    o = over && pixels(over, size).data.data
  const cell = size / look.w,
    two = s.material === 'checker' || s.material === 'stripe'
  const base = [rgb(s.color), rgb(s.material === 'checker' ? '#f1ede8' : mix(s.color, '#ffffff', 0.6))]
  const vein = [s.color, '#f1ede8'].map((c) => rgb(lum(c) < 0.45 ? mix(c, '#ffffff', 0.6) : mix(c, '#4d4a4c', 0.7)))
  const color = document.createElement('canvas')
  color.width = color.height = size
  const cg = color.getContext('2d')!,
    out = cg.createImageData(size, size),
    c = out.data,
    n = size * size * 4
  for (let i = 0; i < n; i += 4) {
    let k = 0
    if (two) {
      const x = (i / 4) % size,
        y = (i / 4 / size) | 0
      k = s.material === 'stripe' ? ((x / size) * 8) & 1 : (((x / cell) | 0) + ((y / cell) | 0)) & 1
    }
    const b = base[k],
      shade = a[i] / 204,
      t = o ? o[i + 3] / 255 : 0
    for (let j = 0; j < 3; j++) {
      const top = t ? (look.over === 'vein' ? vein[k][j] : o![i + j]) : 0
      c[i + j] = b[j] * shade * (1 - t) + top * t
    }
    c[i + 3] = 255
  }
  cg.putImageData(out, 0, 0)
  if (!full) return { color, rough: null }
  const rough = document.createElement('canvas')
  rough.width = rough.height = size
  const rg = rough.getContext('2d')!
  if (s.rough == null) rg.drawImage(m.canvas, 0, size, size, size, 0, 0, size, size)
  else {
    // joints and pores keep their difference around the chosen roughness
    const img = rg.createImageData(size, size),
      d = img.data
    let sum = 0
    for (let i = n; i < n * 2; i += 4) sum += a[i]
    const mean = sum / (n / 4)
    for (let i = 0; i < n; i += 4) {
      d[i] = d[i + 1] = d[i + 2] = s.rough * 255 + (a[i + n] - mean) * 0.8
      d[i + 3] = 255
    }
    rg.putImageData(img, 0, 0)
  }
  return { color, rough }
}

export interface Finish {
  material: THREE.MeshStandardMaterial
  /** Metres covered by one repeat of the pattern */
  w: number
  h: number
}
const cache = new Map<string, Finish>(),
  listeners = new Set<() => void>()
/** Calls f whenever a picture or model has arrived, so that a still view can be drawn again. */
export function onArrival(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}
export const arrived = () => listeners.forEach((f) => f())
const loading = new Set<Promise<unknown>>()
/** Keeps count of a picture or model that is on its way. */
export function track<T>(p: Promise<T>): Promise<T> {
  loading.add(p)
  void p.then(
    () => loading.delete(p),
    () => loading.delete(p),
  )
  return p
}
const frame = () => new Promise((done) => setTimeout(done, 60))
/** Resolves once everything that a view asked for has arrived and is in place. */
export async function settled(): Promise<void> {
  await frame()
  while (loading.size) {
    await Promise.allSettled([...loading])
    // what arrived may ask for more, such as the pictures of a model
    await frame()
  }
}

function texture(source: HTMLCanvasElement | HTMLImageElement, color = false) {
  const t = new THREE.Texture(source)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  if (color) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}
/** Shared by everything with the same finish; callers must not change or dispose of it. */
export function finish(s: FinishOf): Finish {
  const key = [s.material, s.color, s.tile_cm, s.rough, s.polish || 0, s.scale || 1].join('|')
  let f = cache.get(key)
  if (f) return f
  const look = LOOKS[s.material] ?? LOOKS.paint,
    unit = (look.tiles ? (s.tile_cm || 60) / 100 : 1) * (s.scale || 1)
  const basic = { color: s.color, roughness: s.rough ?? 0.6 },
    material = s.polish
      ? new THREE.MeshPhysicalMaterial({ ...basic, clearcoat: s.polish, clearcoatRoughness: 0.04 })
      : new THREE.MeshStandardMaterial(basic)
  material.userData.shared = true
  material.name = s.material
  if (s.material === 'metal') material.metalness = 1
  f = { material, w: look.w * unit, h: (look.h ?? look.w) * unit }
  if (cache.size >= 80) {
    const [old, gone] = cache.entries().next().value!
    for (const k of ['map', 'roughnessMap', 'normalMap'] as const) gone.material[k]?.dispose() // comes back by itself if still in use
    cache.delete(old)
  }
  cache.set(key, f)
  const pictures = Promise.all([paint(s), image(look.file + '-normal')]).then(([p, n]) => {
    if (!p) return
    material.color.set('#ffffff')
    material.map = texture(p.color, true)
    material.roughnessMap = texture(p.rough!)
    material.roughness = 1
    if (n) {
      material.normalMap = texture(n)
      material.normalScale.setScalar(look.relief ?? 1)
    }
    material.needsUpdate = true
    arrived()
  })
  void track(pictures)
  return f
}
export const finishOf = (s: Surface) => finish(s)

/** A picture in its own colours that covers a piece once, such as a marble slab or a rug. */
export function picture(name: 'slab' | 'georug', rough: number, relief = 0): THREE.MeshStandardMaterial {
  const key = `picture|${name}`
  let f = cache.get(key)
  if (f) return f.material
  const material = new THREE.MeshStandardMaterial({ color: '#d8d2c8', roughness: rough })
  material.userData.shared = true
  material.name = name
  f = { material, w: 1, h: 1 }
  cache.set(key, f)
  const pictures = Promise.all([image(name), relief ? image(`${name}-normal`) : null]).then(([p, n]) => {
    if (!p) return
    material.color.set('#ffffff')
    material.map = texture(p, true)
    if (n) {
      material.normalMap = texture(n)
      material.normalScale.setScalar(relief)
    }
    material.needsUpdate = true
    arrived()
  })
  void track(pictures)
  return material
}
