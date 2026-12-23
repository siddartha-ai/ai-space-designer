// Simpler shapes for large designs seen from outside, so that a whole hotel still moves smoothly.
import * as THREE from 'three'

const simple = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>(),
  whole = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
/** The shape with all its detail, for pictures. */
export const fullOf = (g: THREE.BufferGeometry) => whole.get(g) ?? g

type Simplifier = (typeof import('three/examples/jsm/libs/meshopt_simplifier.module.js'))['MeshoptSimplifier']
let tool: Promise<Simplifier | null> | null = null
const load = () =>
  (tool ??= import('three/examples/jsm/libs/meshopt_simplifier.module.js')
    .then(async ({ MeshoptSimplifier: s }) => {
      await s.ready
      return s.supported ? s : null
    })
    .catch(() => null)) // without it every shape keeps its detail

const FEW = 1500
/** About a tenth of the triangles. The corners are shared with the full shape, so it takes little memory. */
function reduce(g: THREE.BufferGeometry, s: Simplifier): THREE.BufferGeometry {
  let out = simple.get(g)
  if (out) return out
  out = g
  const p = g.attributes.position,
    n = g.index?.count ?? 0
  if (n > FEW * 3) {
    const at = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) at.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3)
    const want = Math.max(FEW, Math.floor(n / 30)) * 3
    const [index] = s.simplify(Uint32Array.from(g.index!.array), at, 3, want, 0.03, ['Permissive'])
    if (index.length > 30 && index.length < n * 0.8) {
      out = new THREE.BufferGeometry()
      for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a)
      out.setIndex(new THREE.BufferAttribute(index, 1))
      whole.set(out, g)
    }
  }
  simple.set(g, out)
  return out
}

/** Gives every downloaded model in a view its simple shape, or its full one again. Resolves to whether anything changed. */
export async function setDetail(root: THREE.Object3D, low: boolean): Promise<boolean> {
  const s = low ? await load() : null
  let changed = false
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData.shared) return
    const g = s ? reduce(fullOf(o.geometry), s) : fullOf(o.geometry)
    if (g === o.geometry) return
    o.geometry = g
    changed = true
  })
  return changed
}
