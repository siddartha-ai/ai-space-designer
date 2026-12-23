import * as THREE from 'three'
import type { Surface } from './scene'
import { drawSurface } from './surfaces'

export interface SurfaceTexture {
  map: THREE.CanvasTexture
  w: number
  h: number
}
const cache = new Map<string, SurfaceTexture>()

/** Shared between every surface with the same finish; callers must not dispose of it. */
export function surfaceTexture(s: Surface): SurfaceTexture {
  const key = `${s.material}|${s.color}|${s.tile_cm}`
  let t = cache.get(key)
  if (!t) {
    const { canvas, w, h } = drawSurface(s)
    const map = new THREE.CanvasTexture(canvas)
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    t = { map, w, h }
    if (cache.size >= 32) {
      const oldest = cache.keys().next().value!
      cache.get(oldest)!.map.dispose() // re-uploads by itself if something still shows it
      cache.delete(oldest)
    }
    cache.set(key, t)
  }
  return t
}
