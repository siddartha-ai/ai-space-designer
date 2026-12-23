// How the picture is made: light from the surroundings, sun and lamps, soft shading in corners, and quality levels.
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { area, boundsOf, worldPoints } from './geometry'
import type { Quality } from './quality'
import { glow, liveLamps, type LitBulb } from './lamps'
import type { Room, Scene, Time } from './scene'
import { arrived, onArrival } from './textures'

/* ---------- surroundings ---------- */
type Sky = 'day' | 'evening' | 'garden'
const skies: Record<Sky, () => Promise<{ default: string }>> = {
  day: () => import('@pmndrs/assets/hdri/apartment.exr'),
  evening: () => import('@pmndrs/assets/hdri/night.exr'),
  garden: () => import('@pmndrs/assets/hdri/park.exr'),
}
const loaded = new Map<string, Promise<THREE.Texture | null>>()
function sky(name: Sky) {
  let p = loaded.get(name)
  if (!p) {
    p = skies[name]()
      .then(({ default: url }) => {
        const raw = atob(url.slice(url.indexOf(',') + 1)),
          bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
        const d = new EXRLoader().parse(bytes.buffer),
          t = new THREE.DataTexture(
            d.data as Uint16Array<ArrayBuffer>,
            d.width,
            d.height,
            d.format as THREE.PixelFormat,
            d.type,
          )
        t.mapping = THREE.EquirectangularReflectionMapping
        t.colorSpace = THREE.LinearSRGBColorSpace
        t.minFilter = t.magFilter = THREE.LinearFilter
        t.flipY = false
        t.needsUpdate = true
        return t
      })
      .catch(() => {
        loaded.delete(name)
        return null
      })
    loaded.set(name, p)
  }
  return p
}
/* oxlint-disable react/immutability -- the scene and renderer belong to three.js and are changed in place */
export function Surroundings({
  evening,
  inside,
  ambient = 1,
}: {
  evening: boolean
  inside: boolean
  ambient?: number
}) {
  const scene = useThree((s) => s.scene),
    gl = useThree((s) => s.gl),
    invalidate = useThree((s) => s.invalidate)
  useEffect(() => onArrival(invalidate), [invalidate])
  useLayoutEffect(() => {
    gl.toneMapping = THREE.NeutralToneMapping
    gl.toneMappingExposure = evening ? 1.15 : 1
    scene.environmentIntensity = (evening ? 0.35 : inside ? 0.62 : 0.8) * ambient
    invalidate()
  }, [gl, scene, evening, inside, ambient, invalidate])
  useEffect(() => {
    let live = true
    void sky(evening ? 'evening' : 'day').then((t) => {
      if (live && t) {
        scene.environment = t
        arrived()
      }
    })
    return () => {
      live = false
    }
  }, [scene, evening])
  // what is seen through the windows, a little out of focus
  useEffect(() => {
    if (!inside) return
    let live = true
    const plain = new THREE.Color(evening ? '#26304f' : '#d3e8f3')
    scene.background = plain
    void sky(evening ? 'evening' : 'garden').then((t) => {
      if (!live || !t) return
      scene.background = t
      scene.backgroundBlurriness = 0.035
      scene.backgroundIntensity = evening ? 0.5 : 3.2
      scene.backgroundRotation.y = 2.4
      arrived()
    })
    return () => {
      live = false
      scene.background = null
    }
  }, [scene, evening, inside])
  return null
}

export interface Extent {
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
}
const SUNS: Record<Time, { color: string; power: number; low: number }> = {
  morning: { color: '#ffe6c6', power: 1.05, low: 0.7 },
  day: { color: '#fff1dd', power: 1, low: 1 },
  golden: { color: '#ffc48a', power: 1.15, low: 0.42 },
  evening: { color: '#8ea6d8', power: 0.35, low: 1 },
  night: { color: '#7088c0', power: 0.1, low: 1 },
}
export function Lights({
  scene,
  box,
  rooms,
  evening,
  inside,
  base,
  quality,
}: {
  scene: Scene
  box: Extent
  rooms: { room: Room; y: number }[]
  evening: boolean
  inside: boolean
  base: number
  quality: Quality
}) {
  const L = box.x1 - box.x0,
    W = box.z1 - box.z0,
    H = box.y1 - box.y0,
    r = Math.hypot(L, W, H) / 2 + 0.5
  const sun = useRef<THREE.DirectionalLight>(null),
    target = useMemo(() => new THREE.Object3D(), []),
    map = quality === 'high' ? 4096 : 2048
  const c: [number, number, number] = [(box.x0 + box.x1) / 2, base, (box.z0 + box.z1) / 2]
  useLayoutEffect(() => {
    target.position.set(...c)
    target.updateMatrixWorld()
    sun.current!.target = target
    sun.current!.shadow.camera.updateProjectionMatrix()
    sun.current!.shadow.needsUpdate = true
  })
  // lamps in the biggest rooms; every light costs time on small computers
  const set = scene.lighting,
    look = SUNS[set.preset]
  const placed = liveLamps(scene, new Set(rooms.map((r) => r.room.id)), quality === 'high' ? 12 : 8),
    own = new Set(placed.map((p) => p.room))
  const lit = evening ? [...rooms].sort((a, b) => area(b.room.points) - area(a.room.points)).slice(0, 8) : []
  // seen from inside, a low sun reaches in through the windows
  let from = inside ? [-r * 1.1, (H + r * 0.55) * look.low, -r * 0.35] : [-r * 0.6, (H + r * 1.3) * look.low, r * 0.95]
  if (set.turn != null || set.height != null) {
    const far = Math.hypot(...from),
      a = set.turn != null ? Math.PI - (set.turn * Math.PI) / 180 : Math.atan2(from[0], from[2]),
      h = set.height != null ? (set.height * Math.PI) / 180 : Math.asin(from[1] / far)
    from = [Math.sin(a) * Math.cos(h) * far, Math.sin(h) * far, Math.cos(a) * Math.cos(h) * far]
  }
  return (
    <>
      <hemisphereLight
        args={[
          evening ? '#ffe6cf' : '#ffffff',
          inside ? '#efe6de' : '#d8cbc2',
          (set.preset === 'night' ? 0.2 : evening ? 0.45 : inside ? 1.5 : 0.6) * (set.ambient ?? 1),
        ]}
      />
      <directionalLight
        key={map}
        ref={sun}
        castShadow
        color={look.color}
        intensity={(evening ? 1 : inside ? 5 : 2.6) * look.power * (set.sun ?? 1)}
        position={[c[0] + from[0], c[1] + from[1], c[2] + from[2]]}
        shadow-mapSize={[map, map]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
        shadow-radius={quality === 'high' ? 3 : 2}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={0.1}
        shadow-camera-far={H + r * 5}
      />
      {lit.map(({ room, y }, i) => {
        const b = boundsOf(worldPoints(room)),
          a = area(room.points)
        return (
          <pointLight
            key={room.id}
            castShadow={quality === 'high' && i < 2}
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.002}
            shadow-normalBias={0.03}
            color="#ffd3a3"
            // where lamps were placed they do most of the work
            intensity={6 * Math.max(0.6, a / 26) * (own.has(room.id) ? 0.4 : 1) * (set.preset === 'night' ? 0.7 : 1)}
            decay={1.7}
            distance={Math.max(7, Math.sqrt(a) * 2.4)}
            position={[(b.x0 + b.x1) / 2, y + room.height * 0.78, (b.z0 + b.z1) / 2]}
          />
        )
      })}
      {placed.map((p, i) => (
        <Bulb key={p.object} lamp={p} shadow={quality === 'high' && i < 3} />
      ))}
    </>
  )
}

/** The light of one lamp that was placed in the room. */
function Bulb({ lamp: p, shadow }: { lamp: LitBulb; shadow: boolean }) {
  const color = glow(p.kelvin),
    aim = useMemo(() => new THREE.Object3D(), []),
    spot = useRef<THREE.SpotLight>(null)
  useLayoutEffect(() => {
    aim.position.set(p.at[0] + p.to[0], p.at[1] + p.to[1], p.at[2] + p.to[2])
    aim.updateMatrixWorld()
    if (spot.current) spot.current.target = aim
  })
  if (p.kind === 'spot' || (p.kind === 'area' && p.area[1] > 0.1))
    return (
      <spotLight
        ref={spot}
        key={String(shadow)}
        castShadow={shadow}
        shadow-bias={-0.001}
        shadow-normalBias={0.02}
        color={color}
        position={p.at}
        intensity={p.power * (p.kind === 'spot' ? 1.1 : 0.55)}
        angle={p.kind === 'spot' ? 0.66 : 1.35}
        penumbra={0.9}
        decay={1.8}
        distance={9}
      />
    )
  return (
    <pointLight
      key={String(shadow)}
      castShadow={shadow}
      shadow-bias={-0.002}
      shadow-normalBias={0.03}
      color={color}
      position={p.at}
      intensity={p.power * 0.26}
      decay={1.7}
      distance={8}
    />
  )
}

/* ---------- soft shading where surfaces meet ---------- */
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const SHADE = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D depth; uniform mat4 inv; uniform vec2 texel; uniform float focal; uniform float reach;
  vec3 at(vec2 uv) { vec2 full = vec2(textureSize(depth, 0)); uv = (floor(uv * full) + 0.5) / full; vec4 p = inv * vec4(vec3(uv, texture2D(depth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  void main() {
    if (texture2D(depth, vUv).r >= 1.0) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }
    vec3 p = at(vUv), a = at(vUv + vec2(texel.x, 0.0)) - p, b = p - at(vUv - vec2(texel.x, 0.0)), c = at(vUv + vec2(0.0, texel.y)) - p, d = p - at(vUv - vec2(0.0, texel.y));
    vec3 n = normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d));
    float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), size = min(0.18, reach * focal / -p.z * 0.5), sum = 0.0;
    for (int i = 0; i < 24; i++) {
      float k = (float(i) + 0.5) / 24.0, t = turn + float(i) * 2.399963;
      vec2 uv = vUv + vec2(cos(t) * texel.x / texel.y, sin(t)) * size * k;
      vec3 v = at(uv) - p; float dd = dot(v, v);
      sum += max(0.0, dot(v, n) - 0.0025 * -p.z - 0.006) / (dd + 0.004) * smoothstep(reach * reach, reach * reach * 0.2, dd);
    }
    gl_FragColor = vec4(clamp(1.0 - sum * reach * 0.14, 0.0, 1.0), 0.0, 0.0, 1.0);
  }`
const MERGE = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D color; uniform sampler2D depth; uniform sampler2D shade; uniform vec2 texel; uniform float near; uniform float far; uniform float amount;
  float dist(vec2 uv) { float z = texture2D(depth, uv).r * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
  void main() {
    vec4 c = texture2D(color, vUv); float z = dist(vUv), sum = 0.0, all = 0.0;
    for (int x = -3; x <= 3; x++) for (int y = -3; y <= 3; y++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * texel; float w = exp(-abs(dist(uv) - z) * 60.0 / z) + 1e-4;
      sum += texture2D(shade, uv).r * w; all += w;
    }
    float s = mix(1.0, sum / all, amount);
    // shaded corners keep some of their own colour, as they do when light bounces
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    gl_FragColor = vec4(rgb * mix(vec3(s), pow(vec3(s), 1.0 - 0.45 * clamp(rgb, 0.0, 1.0)), 0.8), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor *= c.a;
  }`
/** Draws the scene, darkens corners and contact points, and puts it on the screen. */
export function SoftShading({ quality }: { quality: Quality }) {
  const { gl, size, viewport } = useThree()
  const w = Math.max(1, Math.floor(size.width * viewport.dpr)),
    h = Math.max(1, Math.floor(size.height * viewport.dpr)),
    half = quality === 'high' ? 1 : 2
  const p = useMemo(() => {
    const main = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    })
    const low = new THREE.WebGLRenderTarget(Math.ceil(w / half), Math.ceil(h / half), { depthBuffer: false })
    const texel = new THREE.Vector2(1 / low.width, 1 / low.height)
    const shade = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SHADE,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        depth: { value: main.depthTexture },
        inv: { value: new THREE.Matrix4() },
        texel: { value: texel },
        focal: { value: 1 },
        reach: { value: 0.55 },
      },
    })
    const merge = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: MERGE,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NoBlending,
      uniforms: {
        color: { value: main.texture },
        depth: { value: main.depthTexture },
        shade: { value: low.texture },
        texel: { value: texel },
        near: { value: 0.1 },
        far: { value: 100 },
        amount: { value: 0.62 },
      },
    })
    return { main, low, shade, merge, quad: new FullScreenQuad() }
  }, [w, h, half])
  useEffect(
    () => () => {
      p.main.depthTexture?.dispose()
      p.main.dispose()
      p.low.dispose()
      p.shade.dispose()
      p.merge.dispose()
      p.quad.dispose()
    },
    [p],
  )
  useFrame(({ scene, camera }) => {
    const c = camera as THREE.PerspectiveCamera
    p.shade.uniforms.inv.value.copy(c.projectionMatrixInverse)
    p.shade.uniforms.focal.value = c.projectionMatrix.elements[5]
    p.merge.uniforms.near.value = c.near
    p.merge.uniforms.far.value = c.far
    gl.setRenderTarget(p.main)
    gl.clear()
    gl.render(scene, camera)
    p.quad.material = p.shade
    gl.setRenderTarget(p.low)
    p.quad.render(gl)
    p.quad.material = p.merge
    gl.setRenderTarget(null)
    p.quad.render(gl)
  }, 1)
  return null
}
