// Turns a finish into a three.js material, with colour, roughness and relief.
import * as THREE from 'three'
import { image, LOOKS, paint, type FinishOf } from './paint'
import type { Surface } from './scene'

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
