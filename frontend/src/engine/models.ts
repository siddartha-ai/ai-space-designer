// Real furniture models. Sources and licences: docs/CREDITS.md
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import PRODUCTS from './products.json'
import { print } from './print'
import { arrived, finish, picture, track } from './textures'

export type ModelName =
  'potted-plant' | 'flowers' | 'pillow' | 'basket' | 'books' | 'mug' | 'vase' | 'small-plant' | 'cactus'
/** A model in public/products, made by scripts/products.mjs */
export type ProductName = keyof typeof PRODUCTS
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((parser) => {
  // the usual loader fetches the pictures inside a model as blob: addresses, which strict content rules refuse
  parser.textureLoader = new THREE.TextureLoader(parser.options.manager)
  return { name: 'plain-pictures' }
})
const ready = new Map<ModelName | ProductName, THREE.Group>(),
  waiting = new Map<ModelName | ProductName, Promise<THREE.Group | null>>()

/**
 * Models made for this project come without pictures. Their materials say what they are made of, and get the
 * same finishes as the rest of the room. Their texture coordinates are metres.
 */
function dress(root: THREE.Group) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const m = o.material as THREE.MeshStandardMaterial,
      kind = m.name.split('.')[0],
      color = `#${m.color.getHexString()}`
    const matter = { wood: 'grain', cloth: 'linen', tint: 'linen' }[kind] as 'grain' | 'linen' | undefined
    if (matter && o.geometry.attributes.uv) {
      const f = finish({ material: matter, color, tile_cm: 0 }),
        uv = o.geometry.attributes.uv
      const at = new Float32Array(uv.count * 2)
      for (let i = 0; i < uv.count; i++) {
        at[i * 2] = uv.getX(i) / f.w
        at[i * 2 + 1] = uv.getY(i) / f.h
      }
      o.geometry.setAttribute('uv', new THREE.BufferAttribute(at, 2))
      if (kind === 'tint') o.userData.dye = matter
      o.userData.finish = { matter, color }
    } else if (kind === 'marble') o.material = picture('slab', 0.1)
    else if (kind === 'print') {
      o.material = print(color, m.name.length)
      o.material.userData.shared = true
    } else if (kind === 'sheer') {
      Object.assign(m, { transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
    } else if (kind === 'glass') Object.assign(m, { transparent: true, opacity: 0.08, depthWrite: false })
    else if (kind === 'shade') {
      m.side = THREE.DoubleSide
      m.emissive.copy(m.color)
      m.emissiveIntensity = 0.12
    }
  })
}

const isProduct = (name: string): name is ProductName => Object.hasOwn(PRODUCTS, name)
function load(name: ModelName | ProductName) {
  let p = waiting.get(name)
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}${isProduct(name) ? 'products' : 'models'}/${name}.glb`).then(
      ({ scene }) => {
        if (isProduct(name) && 'own' in PRODUCTS[name]) dress(scene)
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return
          o.castShadow = o.receiveShadow = true
          o.userData.shared = true
          const m = o.material as THREE.MeshStandardMaterial
          if (/Emissive|Lampshade|^shade|^glass|^sheer/.test(m.name)) o.castShadow = false
        })
        ready.set(name, scene)
        return scene
      },
      () => {
        waiting.delete(name)
        return null
      },
    )
    void track(p)
    waiting.set(name, p)
  }
  return p
}
const tinted = new Map<string, THREE.Material>()
export interface Sheen {
  rough?: number | null
  polish?: number
}
/** The model's own material in the chosen colour, and as dull or shiny as chosen. */
function tint(m: THREE.MeshStandardMaterial, color: string | undefined, light?: number, sheen: Sheen = {}) {
  const key = [m.uuid, color, sheen.rough, sheen.polish].join('|')
  let t = tinted.get(key) as THREE.MeshPhysicalMaterial | undefined
  if (!t) {
    if (sheen.polish) {
      t = new THREE.MeshPhysicalMaterial({ clearcoat: sheen.polish, clearcoatRoughness: 0.04 })
      THREE.MeshStandardMaterial.prototype.copy.call(t, m)
      t.defines = { STANDARD: '', PHYSICAL: '' }
    } else t = m.clone() as THREE.MeshPhysicalMaterial
    if (sheen.rough != null) {
      t.roughness = sheen.rough
      t.roughnessMap = null
    }
    if (!color) {
      // keeps its own colour
    } else if (light) {
      // products: the picture's alpha says where the cloth is, and its light and dark give the weave and the folds
      const dye = { value: new THREE.Color(color) }
      t.userData.dye = { color, light }
      t.onBeforeCompile = (shader) => {
        shader.uniforms.dye = dye
        shader.fragmentShader = `uniform vec3 dye;\n${shader.fragmentShader}`.replace(
          '#include <map_fragment>',
          `vec4 cloth = texture2D(map, vMapUv);
          float shade = pow(max(dot(cloth.rgb, vec3(0.333)), 0.0), 0.4545) / ${light.toFixed(3)};
          diffuseColor.rgb *= mix(cloth.rgb, dye * clamp(pow(shade, 1.8), 0.0, 1.9), clamp(cloth.a * 2.0 - 1.0, 0.0, 1.0));`,
        )
      }
      t.customProgramCacheKey = () => `dye${light}`
    } else {
      // pictures in the other models are light, so the chosen colour can go on top of them
      t.color.set(color)
      if (t.map) t.color.multiplyScalar(1.35)
    }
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
  sheen?: Sheen
  /** Colour of the light in its shade, when it is on */
  lit?: string
}
const glowing = new Map<string, THREE.MeshStandardMaterial>()
/** A lampshade with light inside. The render server gets the plain one, because it follows the light itself. */
function lightUp(m: THREE.MeshStandardMaterial, light: string) {
  const key = `${m.uuid}|${light}`
  let g = glowing.get(key)
  if (!g) {
    g = m.clone()
    g.emissive.set(light).multiply(m.color)
    g.emissiveIntensity = 0.9
    g.userData.plain = m
    glowing.set(key, g)
  }
  return g
}
/** A plain block of the right size and colour, for a model that could not be downloaded. */
function standIn(name: ProductName, x: number, y: number, z: number, rot: number, scale: number) {
  const { w, h, d, place, color } = PRODUCTS[name] as { w: number; h: number; d: number; place: string; color?: string }
  const g = new THREE.Group(),
    m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: color ?? '#cfc6bd', roughness: 0.9 }),
    )
  m.position.set(0, place === 'ceiling' ? -h / 2 : place === 'hang' ? 0 : h / 2, place === 'hang' ? d / 2 : 0)
  g.add(m)
  g.position.set(x, y, z)
  g.rotation.y = rot
  g.scale.setScalar(scale)
  return g
}
/** Puts a model in a group, now or as soon as it has been downloaded. */
export function addModel(
  to: THREE.Group,
  name: ModelName | ProductName,
  { x = 0, y = 0, z = 0, rot = 0, scale = 1, color, sheen, lit }: Placed = {},
) {
  const light = isProduct(name) ? (PRODUCTS[name] as { light?: number }).light : undefined
  const put = (source: THREE.Group) => {
    const g = source.clone()
    g.userData = { ...g.userData, model: name }
    g.position.set(x, y, z)
    g.rotation.y = rot
    g.scale.multiplyScalar(scale)
    g.traverse((o) => {
      const f = o.userData.finish as { matter: 'grain' | 'linen'; color: string } | undefined
      if (f && o instanceof THREE.Mesh)
        o.material = finish({
          material: f.matter,
          color: (o.userData.dye && color) || f.color,
          tile_cm: 0,
          ...(o.userData.dye ? sheen : {}),
        }).material
    })
    if (color || sheen?.rough != null || sheen?.polish)
      g.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material.name === 'tint') o.material = tint(o.material, color, light, sheen)
      })
    if (lit)
      g.traverse((o) => {
        if (o instanceof THREE.Mesh && /^shade|Lampshade|Emissive/.test(o.material.name))
          o.material = lightUp(o.material, lit)
      })
    to.add(g)
  }
  const now = ready.get(name)
  if (now) return put(now)
  void load(name).then((m) => {
    if (m) put(m)
    else if (isProduct(name)) to.add(standIn(name, x, y, z, rot, scale))
    arrived()
  })
}
