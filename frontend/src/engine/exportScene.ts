// Turns what the 3D view shows into one GLB file, for the render server and for the light tracer.
import * as THREE from 'three'
import { fullOf } from './detail'
import PRODUCTS from './products.json'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

/** The parts of a running 3D view that other tools need. */
export interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  gl: THREE.WebGLRenderer
  /** The view as it is on screen, as a PNG picture this many pixels wide */
  picture?: (width: number) => Promise<Blob>
}
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255))

/** Lampshades glow in the live view. In a picture the light of the bulb does that. */
const plainOf = (m: THREE.MeshStandardMaterial) =>
  m.userData.plain instanceof THREE.Material ? (m.userData.plain as THREE.MeshStandardMaterial) : m
const dyed = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>()
/** A plain copy of a dyed material: the colour goes into the picture instead of the shader. */
function bake(shown: THREE.MeshStandardMaterial, lamp: boolean): THREE.MeshStandardMaterial {
  const m = plainOf(shown)
  const dye = m.userData.dye as { color: string; light: number } | undefined
  let out = dyed.get(m)
  if (out) return out
  if (!dye || !m.map) {
    if (!lamp) return m
    // light shines through lampshades
    out = m.clone()
    out.name = 'shade'
    dyed.set(m, out)
    return out
  }
  const image = m.map.image as HTMLImageElement,
    c = document.createElement('canvas')
  c.width = image.width
  c.height = image.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(image, 0, 0)
  const px = g.getImageData(0, 0, c.width, c.height),
    d = px.data,
    col = new THREE.Color(dye.color)
  const to = [col.r, col.g, col.b]
  for (let i = 0; i < d.length; i += 4) {
    const mask = Math.min(1, Math.max(0, (d[i + 3] / 255) * 2 - 1))
    if (mask > 0) {
      const mean = (LIN[d[i]] + LIN[d[i + 1]] + LIN[d[i + 2]]) / 3,
        shade = Math.min(1.9, (mean ** 0.4545 / dye.light) ** 1.8)
      for (let k = 0; k < 3; k++) d[i + k] = 255 * gamma(Math.min(1, LIN[d[i + k]] * (1 - mask) + to[k] * shade * mask))
    }
    d[i + 3] = 255
  }
  g.putImageData(px, 0, 0)
  out = m.clone()
  out.name = 'cloth'
  const t = m.map.clone()
  t.image = c
  t.source = new THREE.Source(c)
  t.needsUpdate = true
  out.map = t
  dyed.set(m, out)
  return out
}

const LAMPS = new Set(Object.entries(PRODUCTS).flatMap(([k, v]) => (v.group === 'Lighting' ? [k] : [])))
/** Copies the visible, solid parts of a view. Marks, handles and lines on top of the design are left out. */
export function solids(scene: THREE.Scene): THREE.Group {
  scene.updateMatrixWorld(true)
  const out = new THREE.Group()
  const walk = (o: THREE.Object3D, lamp: boolean) => {
    lamp ||= LAMPS.has(o.userData.model as string)
    if (!o.visible || o.userData.helper) return
    if (
      o instanceof THREE.Mesh &&
      o.type === 'Mesh' &&
      !(o.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry
    ) {
      const list = Array.isArray(o.material) ? o.material : [o.material]
      // things that are drawn without light are marks, not part of the room
      if (!list.some((m) => m instanceof THREE.MeshBasicMaterial || m instanceof THREE.ShaderMaterial)) {
        const m = new THREE.Mesh(
          fullOf(o.geometry),
          Array.isArray(o.material) ? list.map((x) => bake(x, lamp)) : bake(o.material, lamp),
        )
        m.matrixAutoUpdate = false
        m.matrix.copy(o.matrixWorld)
        m.name = o.name
        out.add(m)
      }
    }
    o.children.forEach((c) => walk(c, lamp))
  }
  walk(scene, false)
  return out
}

/** One GLB file of the view. Pictures are kept as WebP, so that it stays small. */
export async function toGlb(stage: Stage): Promise<Blob> {
  const root = solids(stage.scene)
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.MeshStandardMaterial[])
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap])
        if (t) t.userData.mimeType = 'image/webp'
  })
  const buffer = (await new GLTFExporter().parseAsync(root, {
    binary: true,
    onlyVisible: false,
    maxTextureSize: 2048,
  })) as ArrayBuffer
  return new Blob([buffer], { type: 'model/gltf-binary' })
}
