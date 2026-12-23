// Real furniture models. Sources and licences: docs/CREDITS.md
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { arrived } from './textures'

export type ModelName =
  | 'velvet-sofa'
  | 'leather-sofa'
  | 'lounge-chair'
  | 'potted-plant'
  | 'flowers'
  | 'pouf'
  | 'chair'
  | 'coffee-table'
  | 'nightstand'
  | 'side-table'
  | 'floor-lamp'
  | 'table-lamp'
  | 'pillow'
  | 'basket'
  | 'books'
  | 'mug'
  | 'vase'
  | 'cactus'
  | 'small-plant'
  | 'kettle'
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((parser) => {
  // the usual loader fetches the pictures inside a model as blob: addresses, which strict content rules refuse
  parser.textureLoader = new THREE.TextureLoader(parser.options.manager)
  return { name: 'plain-pictures' }
})
const ready = new Map<ModelName, THREE.Group>(),
  waiting = new Map<ModelName, Promise<THREE.Group | null>>()

function load(name: ModelName) {
  let p = waiting.get(name)
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).then(
      ({ scene }) => {
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return
          o.castShadow = o.receiveShadow = true
          o.userData.shared = true
          const m = o.material as THREE.MeshStandardMaterial
          if (/Emissive|Lampshade/.test(m.name)) o.castShadow = false
        })
        ready.set(name, scene)
        return scene
      },
      () => {
        waiting.delete(name)
        return null
      },
    )
    waiting.set(name, p)
  }
  return p
}
const tinted = new Map<string, THREE.Material>()
/** The model's own material in the chosen colour. */
function tint(m: THREE.MeshStandardMaterial, color: string) {
  const key = `${m.uuid}|${color}`
  let t = tinted.get(key) as THREE.MeshPhysicalMaterial | undefined
  if (!t) {
    t = m.clone() as THREE.MeshPhysicalMaterial
    // pictures in the models are light, so the chosen colour can go on top of them
    t.color.set(color)
    if (t.map) t.color.multiplyScalar(1.35)
    if (t.sheenColor) t.sheenColor.set(color).lerp(new THREE.Color('#ffffff'), 0.25)
    if (tinted.size > 200) tinted.clear()
    tinted.set(key, t)
  }
  return t
}

export interface Placed {
  x?: number
  y?: number
  z?: number
  rot?: number
  scale?: number
  color?: string
}
/** Puts a model in a group, now or as soon as it has been downloaded. */
export function addModel(
  to: THREE.Group,
  name: ModelName,
  { x = 0, y = 0, z = 0, rot = 0, scale = 1, color }: Placed = {},
) {
  const put = (source: THREE.Group) => {
    const g = source.clone()
    g.position.set(x, y, z)
    g.rotation.y = rot
    g.scale.multiplyScalar(scale)
    if (color)
      g.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material.name === 'tint') o.material = tint(o.material, color)
      })
    to.add(g)
  }
  const now = ready.get(name)
  if (now) return put(now)
  void load(name).then((m) => {
    if (m) {
      put(m)
      arrived()
    }
  })
}
