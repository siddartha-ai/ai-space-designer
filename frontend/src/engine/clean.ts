// Takes the grain out of a traced picture. The colour of the surfaces and the way they face are known exactly, so the
// light can be smoothed along each surface while patterns and edges stay sharp.
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

const VERT = /* glsl */ `varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const START = /* glsl */ `
  varying vec2 at;
  uniform sampler2D picture, paint, facing;
  uniform vec2 px;
  uniform float peel;
  vec3 light(vec2 p) { return texture2D(picture, p).rgb / mix(vec3(1.0), max(texture2D(paint, p).rgb, 0.03), peel); }
  float grey(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    vec3 c = light(at);
    // a single point that is much brighter or darker than everything around it is grain
    float high = 0.0, next = 0.0, low = 1e9, prev = 1e9;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) continue;
      float g = grey(light(at + vec2(x, y) * px));
      if (g > high) { next = high; high = g; } else next = max(next, g);
      if (g < low) { prev = low; low = g; } else prev = min(prev, g);
    }
    float g = max(grey(c), 1e-5);
    c *= clamp(g, min(prev, next), max(prev, next)) / g;
    gl_FragColor = vec4(c, 1.0);
  }`
const SMOOTH = /* glsl */ `
  varying vec2 at;
  uniform sampler2D picture, facing;
  uniform vec2 px;
  uniform float reach, strict;
  float grey(vec3 c) { return log(dot(c, vec3(0.2126, 0.7152, 0.0722)) + 0.01); }
  void main() {
    vec4 f = texture2D(facing, at);
    vec3 c = texture2D(picture, at).rgb;
    if (f.a == 0.0) { gl_FragColor = vec4(c, 1.0); return; }
    // how fast the distance changes across this surface
    vec2 slope = vec2(texture2D(facing, at + vec2(px.x, 0.0)).a - f.a, texture2D(facing, at + vec2(0.0, px.y)).a - f.a);
    slope = min(abs(slope), vec2(0.02 * f.a));
    float g = grey(c), sum = 0.0;
    vec3 all = vec3(0.0);
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 d = vec2(x, y) * reach, p = at + d * px;
      vec4 q = texture2D(facing, p);
      if (q.a == 0.0) continue;
      vec3 v = texture2D(picture, p).rgb;
      float w = exp(-0.35 * float(x * x + y * y));
      w *= pow(max(0.0, dot(f.xyz, q.xyz)), 48.0);
      w *= exp(-abs(q.a - f.a) / (dot(slope, abs(d)) * 1.5 + 0.004 * f.a));
      w *= exp(-abs(grey(v) - g) * strict);
      all += v * w;
      sum += w;
    }
    gl_FragColor = vec4(sum > 0.0 ? all / sum : c, 1.0);
  }`
const END = /* glsl */ `
  varying vec2 at;
  uniform sampler2D picture, paint;
  uniform float peel;
  void main() {
    gl_FragColor = vec4(texture2D(picture, at).rgb * mix(vec3(1.0), max(texture2D(paint, at).rgb, 0.03), peel), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
const FACING_VERT = /* glsl */ `
  varying vec3 n, v;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    n = normalMatrix * normal;
    v = p.xyz;
    gl_Position = projectionMatrix * p;
  }`
const FACING_FRAG = /* glsl */ `
  varying vec3 n, v;
  void main() { gl_FragColor = vec4(normalize(n) * (gl_FrontFacing ? 1.0 : -1.0), max(1e-3, -v.z)); }`

const pass = (fragmentShader: string, names: string[]) =>
  new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader,
    uniforms: Object.fromEntries(names.map((n) => [n, { value: null as unknown }])),
    depthTest: false,
    depthWrite: false,
  })

export class Cleaner {
  private gl: THREE.WebGLRenderer
  private paint: THREE.WebGLRenderTarget
  private facing: THREE.WebGLRenderTarget
  private a: THREE.WebGLRenderTarget
  private b: THREE.WebGLRenderTarget
  private start = pass(START, ['picture', 'paint', 'px', 'peel'])
  private smooth = pass(SMOOTH, ['picture', 'facing', 'px', 'reach', 'strict'])
  private end = pass(END, ['picture', 'paint', 'peel'])
  private quad = new FullScreenQuad()
  private peel: number

  /** `soft` pictures have a blurred background, so the exact surface colours do not fit them. */
  constructor(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    size: [number, number],
    soft: boolean,
  ) {
    const target = (type: THREE.TextureDataType, depthBuffer = false) =>
      new THREE.WebGLRenderTarget(...size, {
        type,
        depthBuffer,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
      })
    this.gl = gl
    this.peel = soft ? 0 : 1
    this.paint = target(THREE.HalfFloatType, true)
    this.facing = target(THREE.FloatType, true)
    this.a = target(THREE.HalfFloatType)
    this.b = target(THREE.HalfFloatType)
    this.look(scene, camera)
  }

  /** Draws the scene twice without light: once its colours, once which way everything faces. */
  private look(scene: THREE.Scene, camera: THREE.Camera) {
    const { gl } = this,
      back = scene.background,
      lit = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(),
      hidden: THREE.Mesh[] = [],
      made: THREE.Material[] = []
    const plain = (m: THREE.Material) => {
      const s = m as THREE.MeshStandardMaterial,
        // metal has its colour in its reflections, which follow no surface pattern
        out = new THREE.MeshBasicMaterial({ color: s.color, map: s.map, side: s.side, toneMapped: false })
      made.push(out)
      return out
    }
    const facing = new THREE.ShaderMaterial({
      vertexShader: FACING_VERT,
      fragmentShader: FACING_FRAG,
      side: THREE.DoubleSide,
    })
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const m = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.Material
      if (m.opacity < 0.2) {
        o.visible = false
        hidden.push(o)
      } else lit.set(o, o.material as THREE.Material)
    })
    const color = gl.getClearColor(new THREE.Color()),
      alpha = gl.getClearAlpha()
    scene.background = null
    for (const [o, m] of lit) o.material = Array.isArray(m) ? m.map(plain) : plain(m)
    gl.setClearColor('#ffffff', 1)
    gl.setRenderTarget(this.paint)
    gl.clear()
    gl.render(scene, camera)
    for (const o of lit.keys()) o.material = facing
    gl.setClearColor('#000000', 0)
    gl.setRenderTarget(this.facing)
    gl.clear()
    gl.render(scene, camera)
    gl.setRenderTarget(null)
    gl.setClearColor(color, alpha)
    for (const [o, m] of lit) o.material = m
    for (const o of hidden) o.visible = true
    scene.background = back
    facing.dispose()
    made.forEach((m) => m.dispose())
  }

  private run(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, values: Record<string, unknown>) {
    for (const [k, v] of Object.entries(values)) m.uniforms[k].value = v
    this.quad.material = m
    this.gl.setRenderTarget(to)
    this.quad.render(this.gl)
    this.gl.setRenderTarget(null)
  }

  /** Cleans `picture`, made with `samples` rays for every point. `show` then draws the result. */
  clean(picture: THREE.Texture, samples: number) {
    const { paint, facing, peel } = this,
      px = new THREE.Vector2(1 / paint.width, 1 / paint.height)
    this.run(this.start, this.a, { picture, paint: paint.texture, px, peel })
    // with more rays there is less grain, so less has to be smoothed
    const strict = Math.min(8, Math.sqrt(samples) / 5)
    // first a little without looking at the light, because single points say nothing yet
    for (const [reach, k] of [
      [1, 0],
      [2, 0.3],
      [1, 0.6],
      [4, 1],
      [8, 1.4],
      [2, 1.4],
    ]) {
      this.run(this.smooth, this.b, { picture: this.a.texture, facing: facing.texture, px, reach, strict: strict * k })
      ;[this.a, this.b] = [this.b, this.a]
    }
  }
  /** Draws the clean picture on the screen, or its plain light values into `to`. */
  show(to: THREE.WebGLRenderTarget | null = null) {
    this.run(this.end, to, { picture: this.a.texture, paint: this.paint.texture, peel: this.peel })
  }

  dispose() {
    for (const x of [this.paint, this.facing, this.a, this.b, this.start, this.smooth, this.end, this.quad]) x.dispose()
  }
}
