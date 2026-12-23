// Makes a picture by following light rays on the graphics card of the person's own computer. It takes over when the
// server cannot render, and uses the same light and camera as the server does.
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { DenoiseMaterial, PhysicalCamera, WebGLPathTracer } from 'three-gpu-pathtracer'
import type { RenderQuality } from '../lib/api'
import { solids, type Stage } from './exportScene'
import type { Setup } from './shoot'

type V3 = [number, number, number]
const SAMPLES: Record<RenderQuality, number> = { preview: 60, high: 400, ultra: 1500 }

/** The colour of light with this temperature, as linear RGB with green at 1. The same sum as in picture.py. */
export function temperature(kelvin: number): V3 {
  const t = kelvin / 100
  const rgb = [
    t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332,
    t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755,
    t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04,
  ].map((c) => (Math.min(255, Math.max(0, c)) / 255) ** 2.2)
  return rgb.map((c) => c / Math.max(rgb[1], 1e-3)) as V3
}

/** A sky that is bright above and dark below the horizon, as a small panorama. */
function skyOf(top: V3, power: number, tint: V3) {
  const W = 32,
    H = 64,
    data = new Float32Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    const up = Math.sin(((y + 0.5) / H - 0.5) * Math.PI)
    for (let x = 0; x < W; x++)
      for (let k = 0; k < 3; k++) {
        const c = up < 0 ? top[k] * 0.2 : (1 + top[k]) / 2 + (top[k] - (1 + top[k]) / 2) * up
        data[(y * W + x) * 4 + k] = c * power * tint[k]
        data[(y * W + x) * 4 + 3] = 1
      }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.wrapS = THREE.RepeatWrapping
  t.needsUpdate = true
  return t
}

/** Glass and thin cloth let light through. The tracer does that with opacity. */
function clear(m: THREE.Material): THREE.Material {
  const name = m.name.toLowerCase(),
    opacity = name.startsWith('glass') ? 0.06 : name.startsWith('sheer') ? 0.55 : name.startsWith('shade') ? 0.7 : 1
  if (opacity === 1) return m
  const out = m.clone()
  out.transparent = true
  out.opacity = opacity
  out.side = THREE.DoubleSide
  return out
}

/** The tracer only reads plain numbers, while models come packed in fewer bits. */
function unpack(g: THREE.BufferGeometry) {
  if (Object.values(g.attributes).every((a) => a.array instanceof Float32Array && !('data' in a))) return g
  const out = new THREE.BufferGeometry()
  if (g.index) out.setIndex(g.index.clone())
  for (const g0 of g.groups) out.addGroup(g0.start, g0.count, g0.materialIndex)
  for (const [name, a] of Object.entries(g.attributes)) {
    const data = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = a.getComponent(i, k)
    out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize))
  }
  return out
}

function build(stage: Stage, { light, backdrop }: Setup) {
  const scene = new THREE.Scene(),
    root = solids(stage.scene)
  // the camera is set for a colour of light, so every light is divided by that colour
  const white = temperature(light.white),
    tint = (kelvin: number) => {
      const c = temperature(kelvin).map((v, i) => v / white[i])
      return new THREE.Color(...(c as V3))
    }
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry = unpack(o.geometry as THREE.BufferGeometry)
    o.material = Array.isArray(o.material) ? o.material.map(clear) : clear(o.material)
  })
  scene.add(root)
  if (backdrop) {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(...backdrop.color), roughness: 0.8 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = backdrop.y
    scene.add(floor)
  }
  const day = tint(6500)
  scene.environment = skyOf(light.sky_color, light.sky, [day.r, day.g, day.b])
  const garden = stage.scene.background
  scene.background = garden instanceof THREE.Texture ? garden : scene.environment
  if (garden instanceof THREE.Texture) {
    scene.backgroundIntensity = light.view * 1.6
    scene.backgroundRotation.copy(stage.scene.backgroundRotation)
  }
  if (light.sun) {
    const sun = new THREE.DirectionalLight(tint(light.sun.kelvin), light.sun.power)
    sun.position.set(...light.sun.from).multiplyScalar(50)
    scene.add(sun, sun.target)
  }
  // watts of a lamp that shines all around, turned into light in one direction
  const candela = 1 / (4 * Math.PI ** 2),
    warm = tint(light.lamp_kelvin)
  for (const l of light.lamps) {
    const p = new THREE.PointLight(warm, l.power * candela)
    p.position.set(...l.at)
    scene.add(p)
  }
  for (const s of light.spots) {
    const p = new THREE.SpotLight(warm, s.power * candela, 0, (37.5 * Math.PI) / 180, 0.8)
    p.position.set(...s.at)
    p.target.position.set(s.at[0], s.at[1] - 1, s.at[2])
    scene.add(p, p.target)
  }
  for (const s of light.strips) {
    const a = new THREE.RectAreaLight(warm, s.power / (Math.PI * s.size[0] * s.size[1]), ...s.size)
    const z = new THREE.Vector3(...s.to).normalize().negate(),
      x = new THREE.Vector3(...s.along).normalize(),
      y = z.clone().cross(x).normalize()
    a.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
    a.position.set(...s.at)
    scene.add(a)
  }
  return scene
}

function cameraFor({ camera: c }: Setup, aspect: number) {
  let cam: THREE.PerspectiveCamera | THREE.OrthographicCamera
  if (c.height) {
    const h = c.height / 2
    cam = new THREE.OrthographicCamera(-h * aspect, h * aspect, h, -h, c.near, 500)
  } else if (c.focus) {
    const p = new PhysicalCamera(c.fov, aspect, c.near, 500)
    p.fStop = c.fstop ?? 4
    p.focusDistance = c.focus
    cam = p
  } else cam = new THREE.PerspectiveCamera(c.fov, aspect, c.near, 500)
  new THREE.Matrix4().fromArray(c.matrix).decompose(cam.position, cam.quaternion, cam.scale)
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  return cam
}

/** Sets the exposure like a camera does, from the middle brightness of the picture so far. */
function meter(gl: THREE.WebGLRenderer, picture: THREE.Texture, stops: number) {
  const N = 96,
    small = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType }),
    quad = new FullScreenQuad(new THREE.MeshBasicMaterial({ map: picture, toneMapped: false }))
  gl.setRenderTarget(small)
  quad.render(gl)
  gl.setRenderTarget(null)
  const px = new Float32Array(N * N * 4)
  gl.readRenderTargetPixels(small, 0, 0, N, N, px)
  small.dispose()
  quad.dispose()
  return exposureOf(px) * 2 ** stops
}
export function exposureOf(px: Float32Array) {
  const light: number[] = []
  for (let i = 0; i < px.length; i += 4) light.push(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2])
  light.sort((a, b) => a - b)
  const some = light.slice(Math.floor(light.length * 0.05), Math.floor(light.length * 0.92))
  return 0.23 / Math.exp(some.reduce((n, l) => n + Math.log(l + 1e-4), 0) / (some.length || 1))
}

export class NotSupported extends Error {}

export async function trace(
  stage: Stage,
  setup: Setup,
  size: [number, number],
  quality: RenderQuality,
  {
    signal,
    onProgress,
    show,
    samples = SAMPLES[quality],
  }: {
    signal: AbortSignal
    onProgress: (part: number) => void
    show?: (c: HTMLCanvasElement) => void
    samples?: number
  },
): Promise<Blob> {
  let gl: THREE.WebGLRenderer
  try {
    gl = new THREE.WebGLRenderer({ preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  } catch {
    throw new NotSupported('This browser cannot show 3D, so it cannot make the picture.')
  }
  const lost = { now: false },
    canvas = gl.domElement
  canvas.addEventListener('webglcontextlost', () => (lost.now = true))
  let tracer: WebGLPathTracer | undefined
  const quad = new FullScreenQuad(new DenoiseMaterial())
  const smooth = quad.material as DenoiseMaterial
  let scene: THREE.Scene | undefined
  try {
    if (!gl.extensions.has('EXT_color_buffer_float') || size.some((n) => n > gl.capabilities.maxTextureSize))
      throw new NotSupported('This graphics card cannot make a picture of this kind. Try a smaller size.')
    gl.setPixelRatio(1)
    gl.setSize(...size, false)
    gl.toneMapping = THREE.AgXToneMapping
    tracer = new WebGLPathTracer(gl)
    tracer.renderToCanvas = false
    tracer.renderDelay = 0
    tracer.bounces = 7
    tracer.transmissiveBounces = 4
    tracer.filterGlossyFactor = 0.5
    tracer.textureSize.set(1024, 1024)
    // small tiles keep the computer usable while it works
    tracer.tiles.set(Math.max(1, Math.ceil(size[0] / 640)), Math.max(1, Math.ceil(size[1] / 640)))
    scene = build(stage, setup)
    tracer.setScene(scene, cameraFor(setup, size[0] / size[1]))
    const draw = () => {
      const map = tracer!.target.texture
      gl.toneMappingExposure = meter(gl, map, setup.exposure)
      const n = tracer!.samples
      smooth.uniforms.map.value = map
      smooth.uniforms.sigma.value = n > 800 ? 1.5 : 3
      smooth.uniforms.threshold.value = Math.min(0.12, 0.7 / Math.sqrt(Math.max(1, n)))
      quad.render(gl)
    }
    let drawn = 0
    while (tracer.samples < samples) {
      signal.throwIfAborted()
      if (lost.now) throw new NotSupported('The graphics card stopped. Try a smaller size or a lower quality.')
      const until = performance.now() + 24
      do tracer.renderSample()
      while (performance.now() < until && tracer.samples < samples)
      onProgress(Math.min(1, tracer.samples / samples))
      if (show && tracer.samples >= 2 && performance.now() - drawn > 1500) {
        draw()
        show(canvas)
        drawn = performance.now()
      }
      // a tab in the background gets no animation frames, but the work goes on
      await new Promise((r) => (document.hidden ? setTimeout(r) : requestAnimationFrame(r)))
    }
    draw()
    const out = document.createElement('canvas')
    out.width = size[0]
    out.height = size[1]
    const g = out.getContext('2d')!
    if (setup.contrast === 'strong') g.filter = 'contrast(1.12) saturate(1.08)'
    g.drawImage(canvas, 0, 0)
    return await new Promise<Blob>((ok, no) =>
      out.toBlob((b) => (b ? ok(b) : no(new NotSupported('The picture could not be saved.'))), 'image/jpeg', 0.94),
    )
  } finally {
    tracer?.dispose()
    quad.dispose()
    smooth.dispose()
    scene?.environment?.dispose()
    gl.dispose()
    gl.forceContextLoss()
  }
}
