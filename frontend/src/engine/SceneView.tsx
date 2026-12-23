import { Environment, Lightformer, Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Orbit } from 'three-stdlib'
import { buildObject } from './furniture'
import {
  area,
  boundsOf,
  dist,
  edges,
  elevation,
  holesIn,
  holesInFloor,
  offsetOutline,
  panelsOf,
  PARTITION,
  partitionHoles,
  riseOf,
  sharedWith,
  SLAB,
  stairOutline,
  WALL,
  worldPoints,
  type Hole,
} from './geometry'
import { footprint } from './plan'
import {
  MATERIALS,
  type Opening,
  type Partition,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Selection,
  type Stairs,
  type Surface,
} from './scene'
import { surfaceTexture } from './textures'
import {
  flatGeometry,
  partitionGeometry,
  skirtingGeometry,
  slabGeometry,
  stairParts,
  wallGeometry,
  type Bar,
  type Block,
} from './wallMesh'

export type CameraView = 'cutaway' | 'top' | 'inside'
const TRIM = '#fbf6f2',
  PLASTER = '#f0e2dc',
  PICK = '#ff8a6b'
export const LOW = 1.15 // height walls are cut to when they are lowered

const useGeometry = <T extends object>(make: () => T, deps: unknown[]): T => {
  // oxlint-disable-next-line react/exhaustive-deps, react/use-memo -- the caller lists what the geometry depends on
  const g = useMemo(make, deps)
  useEffect(
    () => () =>
      Object.values(g instanceof THREE.BufferGeometry ? { g } : g).forEach(
        (x) => x instanceof THREE.BufferGeometry && x.dispose(),
      ),
    [g],
  )
  return g
}
function FinishMaterial({ surface, side, glow }: { surface: Surface; side?: THREE.Side; glow?: boolean }) {
  return (
    <meshStandardMaterial
      map={surfaceTexture(surface).map}
      roughness={MATERIALS[surface.material].rough}
      side={side ?? THREE.FrontSide}
      emissive={PICK}
      emissiveIntensity={glow ? 0.28 : 0}
    />
  )
}
function Box({
  size,
  at,
  color,
  rough = 0.6,
  metal = 0,
}: {
  size: Block['size']
  at: Block['at']
  color: string
  rough?: number
  metal?: number
}) {
  return (
    <mesh position={at} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} />
    </mesh>
  )
}

/** Hides its contents while the camera is behind it. `out` points out of the room. */
function Facing({
  out,
  on,
  position,
  rotation,
  children,
}: {
  out: Point
  on: boolean
  position: [number, number, number]
  rotation: number
  children: ReactNode
}) {
  const ref = useRef<THREE.Group>(null),
    p = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }) => {
    const g = ref.current!
    g.getWorldPosition(p)
    g.visible = !on || (camera.position.x - p.x) * out[0] + (camera.position.z - p.z) * out[1] < 0
  })
  return (
    <group ref={ref} position={position} rotation={[0, rotation, 0]}>
      {children}
    </group>
  )
}

/* ---------- walls ---------- */
/** Frame, glass or door in a hole. The origin is the bottom middle of the hole, on the inside face of the wall. */
function Joinery({
  o,
  top,
  depth,
  cut,
  evening,
  shared,
  onPick,
  picked,
}: {
  o: Opening
  top: number
  depth: number
  cut: number
  evening: boolean
  shared: boolean
  onPick?: () => void
  picked: boolean
}) {
  const w = o.width,
    h = Math.min(top, cut) - o.sill,
    whole = cut >= top,
    F = 0.05,
    mid = -depth / 2,
    D = depth + 0.03,
    color = picked ? PICK : TRIM
  if (h <= 0.02) return null
  const panes = Math.max(1, Math.round(w / 0.9))
  return (
    <group
      onClick={
        onPick &&
        ((e) => {
          if (e.delta < 4) {
            e.stopPropagation()
            onPick()
          }
        })
      }
    >
      {[-1, 1].map((k) => (
        <Box key={k} size={[F, h, D]} at={[k * (w / 2 - F / 2), h / 2, mid]} color={color} />
      ))}
      {whole && <Box size={[w, F, D]} at={[0, h - F / 2, mid]} color={color} />}
      {o.sill < 0.02 ? (
        <Box size={[w, 0.012, depth]} at={[0, 0.004, mid]} color="#8a6a52" />
      ) : (
        <Box size={[w + 0.08, 0.035, depth + 0.1]} at={[0, 0.018, mid + 0.03]} color={color} />
      )}
      {o.kind === 'window' && (
        <>
          <mesh position={[0, h / 2, mid]}>
            <boxGeometry args={[w - 2 * F, h - (whole ? F : 0), 0.012]} />
            <meshStandardMaterial
              color={evening ? '#2f3f66' : '#e4f3fb'}
              transparent
              opacity={evening ? 0.6 : 0.22}
              roughness={0.05}
              metalness={0.1}
            />
          </mesh>
          {Array.from({ length: panes - 1 }, (_, i) => (
            <Box key={i} size={[0.04, h, 0.05]} at={[((i + 1) / panes - 0.5) * w, h / 2, mid]} color={color} />
          ))}
        </>
      )}
      {o.kind === 'door' && whole && (
        <group position={[-w / 2 + F, 0, shared ? 0.005 : mid]} rotation={[0, shared ? -1.35 : 0, 0]}>
          <Box
            size={[w - 2 * F, h - F - 0.02, 0.04]}
            at={[w / 2 - F, (h - F) / 2 + 0.005, 0]}
            color={picked ? PICK : '#a56b45'}
            rough={0.5}
          />
          {[0.28, 0.72].map((k) => (
            <Box
              key={k}
              size={[w - 0.36, h * 0.36, 0.048]}
              at={[w / 2 - F, h * k, 0]}
              color={picked ? PICK : '#96603c'}
              rough={0.5}
            />
          ))}
          {[-1, 1].map((k) => (
            <Box
              key={k}
              size={[0.12, 0.02, 0.02]}
              at={[w - 0.22, 1, k * 0.05]}
              color="#c9c6c4"
              rough={0.25}
              metal={0.9}
            />
          ))}
        </group>
      )}
    </group>
  )
}

interface Shared3D {
  scene: Scene
  inside: boolean
  low: boolean
  evening: boolean
  pick?: (s: Selection) => void
  selected?: Selection | null
}
function Wall({ room, index, scene, inside, low, evening, pick, selected }: Shared3D & { room: Room; index: number }) {
  const e = edges(room.points)[index],
    height = low ? Math.min(LOW, room.height) : room.height
  const holes = holesIn(scene, room, index),
    shared = sharedWith(scene.rooms, room, index),
    tex = surfaceTexture(room.walls)
  const thickness = shared.length ? WALL / 2 : WALL - 0.005
  const key = JSON.stringify([room.points, height, thickness, holes.map((h) => [h.from, h.to, h.bottom, h.top])])
  const g = useGeometry(
    () => ({
      ...wallGeometry(room.points, index, panelsOf(e.length, height, holes), thickness, tex),
      skirting: skirtingGeometry(e.length, holes),
    }),
    [key, tex, index],
  )
  const place = {
    out: e.out,
    position: [e.a[0], 0, e.a[1]] as [number, number, number],
    rotation: Math.atan2(-e.dir[1], e.dir[0]),
  }
  const chosen = selected?.type === 'wall' && selected.id === room.id && selected.wall === index
  const own = holes.filter((h) => h.own),
    joined = (h: Hole) => shared.some((s) => h.from < s.to && h.to > s.from)
  const joinery = (list: Hole[]) =>
    list.map((h) => (
      <group key={h.id} position={[(h.from + h.to) / 2, h.bottom, 0]}>
        <Joinery
          o={h.opening}
          top={h.top}
          depth={WALL}
          cut={height}
          evening={evening}
          shared={joined(h)}
          picked={selected?.type === 'opening' && selected.id === h.id}
          onPick={pick && (() => pick({ type: 'opening', id: h.id }))}
        />
      </group>
    ))
  return (
    <>
      <Facing {...place} on={!inside}>
        <mesh
          geometry={g.finish}
          receiveShadow
          castShadow
          onClick={pick && ((ev) => choose(ev, () => pick({ type: 'wall', id: room.id, wall: index })))}
        >
          <FinishMaterial surface={room.walls} glow={chosen} />
        </mesh>
        <mesh geometry={g.solid} castShadow receiveShadow>
          <meshStandardMaterial color={PLASTER} roughness={0.95} />
        </mesh>
        <mesh geometry={g.skirting} receiveShadow>
          <meshStandardMaterial color={TRIM} roughness={0.55} />
        </mesh>
        {joinery(own.filter((h) => !joined(h)))}
      </Facing>
      <group position={place.position} rotation={[0, place.rotation, 0]}>
        {joinery(own.filter(joined))}
      </group>
    </>
  )
}
/** Hidden meshes still take clicks, and a drag to turn the view is not a click. */
function choose(e: ThreeEvent<MouseEvent>, f: () => void) {
  if (e.delta > 4) return
  for (let o: THREE.Object3D | null = e.object; o; o = o.parent) if (!o.visible) return
  e.stopPropagation()
  f()
}
function Inner({ p, room, scene, low, evening, pick, selected }: Shared3D & { p: Partition; room: Room }) {
  const length = dist(p.a, p.b),
    height = low ? Math.min(LOW, room.height) : room.height,
    holes = partitionHoles(scene, p, room.height),
    tex = surfaceTexture(room.walls)
  const g = useGeometry(
    () => partitionGeometry(panelsOf(length, height, holes), PARTITION, tex),
    [length, height, tex, JSON.stringify(holes)],
  )
  return (
    <group position={[p.a[0], 0, p.a[1]]} rotation={[0, Math.atan2(-(p.b[1] - p.a[1]), p.b[0] - p.a[0]), 0]}>
      <mesh
        geometry={g}
        castShadow
        receiveShadow
        onClick={pick && ((e) => choose(e, () => pick({ type: 'partition', id: p.id })))}
      >
        <FinishMaterial surface={room.walls} glow={selected?.type === 'partition' && selected.id === p.id} />
      </mesh>
      {holes.map((h) => (
        <group key={h.id} position={[(h.from + h.to) / 2, h.bottom, PARTITION / 2]}>
          <Joinery
            o={h.opening}
            top={h.top}
            depth={PARTITION}
            cut={height}
            evening={evening}
            shared
            picked={selected?.type === 'opening' && selected.id === h.id}
            onPick={pick && (() => pick({ type: 'opening', id: h.id }))}
          />
        </group>
      ))}
    </group>
  )
}

/* ---------- a room ---------- */
function RoomShell({ room, ...rest }: Shared3D & { room: Room }) {
  const { scene, inside, pick, selected } = rest,
    ceiling = useRef<THREE.Mesh>(null),
    up = elevation(scene, room.level) + room.height
  const local = (p: Point): Point => [p[0] - room.x, p[1] - room.z]
  const below = holesInFloor(scene, room).map((h) => h.map(local)),
    above = scene.stairs.filter((s) => s.room_id === room.id).map((s) => stairOutline(scene, s).map(local))
  const tex = surfaceTexture(room.floor)
  const g = useGeometry(
    () => ({
      floor: flatGeometry(room.points, below, tex),
      slab: slabGeometry(room.points, below, SLAB - 0.01),
      ceiling: flatGeometry(room.points, scene.levels.length > room.level + 1 ? above : [], { w: 1, h: 1 }),
    }),
    [JSON.stringify([room.points, below, above]), tex, scene.levels.length],
  )
  useFrame(({ camera }) => {
    ceiling.current!.visible = camera.position.y < up
  })
  const chosen = selected?.type === 'room' && selected.id === room.id
  return (
    <>
      <mesh
        geometry={g.floor}
        receiveShadow
        onClick={pick && ((e) => choose(e, () => pick({ type: 'room', id: room.id })))}
      >
        <FinishMaterial surface={room.floor} />
      </mesh>
      <mesh geometry={g.slab} position={[0, -0.006, 0]} receiveShadow castShadow>
        <meshStandardMaterial color={PLASTER} roughness={0.9} />
      </mesh>
      <mesh ref={ceiling} geometry={g.ceiling} position={[0, room.height, 0]}>
        <meshStandardMaterial color={room.ceiling.color} roughness={1} side={THREE.BackSide} />
      </mesh>
      {room.points.map((_, i) => (
        <Wall key={i} room={room} index={i} {...rest} />
      ))}
      {scene.partitions
        .filter((p) => p.room_id === room.id)
        .map((p) => (
          <Inner key={p.id} p={p} room={room} {...rest} />
        ))}
      {chosen && !inside && (
        <Line
          points={[...room.points, room.points[0]].map(([x, z]): [number, number, number] => [x, 0.03, z])}
          color={PICK}
          lineWidth={4}
        />
      )}
    </>
  )
}

function Rod({ bar, color }: { bar: Bar; color: string }) {
  const a = new THREE.Vector3(...bar.from),
    b = new THREE.Vector3(...bar.to),
    d = b.clone().sub(a)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())
  return (
    <mesh position={a.add(b).multiplyScalar(0.5)} quaternion={q} castShadow>
      <cylinderGeometry
        args={[
          bar.from[0] === bar.to[0] && bar.from[2] === bar.to[2] ? 0.009 : 0.022,
          bar.from[2] === bar.to[2] ? 0.009 : 0.022,
          d.length(),
          10,
        ]}
      />
      <meshStandardMaterial color={color} roughness={0.4} metalness={0.5} />
    </mesh>
  )
}
const Staircase = memo(function Staircase({
  s,
  rise,
  picked,
  onPick,
}: {
  s: Stairs
  rise: number
  picked: boolean
  onPick?: () => void
}) {
  const p = useMemo(() => stairParts(s, rise), [s, rise])
  return (
    <group
      position={[s.x, 0, s.z]}
      rotation={[0, (s.rotation * Math.PI) / 180, 0]}
      onClick={onPick && ((e) => choose(e, onPick))}
    >
      {p.treads.map((b, i) => (
        <Box key={i} size={b.size} at={b.at} color={picked ? PICK : '#a9764a'} rough={0.45} />
      ))}
      {p.risers.map((b, i) => (
        <Box key={i} size={b.size} at={b.at} color={TRIM} />
      ))}
      {p.bars.map((b, i) => (
        <Rod key={i} bar={b} color="#2b2627" />
      ))}
    </group>
  )
})

const Item = memo(function Item({
  object: o,
  ceiling,
  inside,
  picked,
  onPick,
}: {
  object: SceneObject
  ceiling: number
  inside: boolean
  picked: boolean
  onPick?: () => void
}) {
  const group = useMemo(() => buildObject({ kind: o.kind, color: o.color }, ceiling), [o.kind, o.color, ceiling])
  useEffect(
    () => () =>
      group.traverse((m) => {
        if (m instanceof THREE.Mesh) {
          m.geometry.dispose()
          m.material.map?.dispose()
          m.material.dispose()
        }
      }),
    [group],
  )
  const r = (o.rotation * Math.PI) / 180,
    body = <primitive object={group} />
  const click = onPick && ((e: ThreeEvent<MouseEvent>) => choose(e, onPick))
  const f = footprint({ ...o, x: 0, z: 0 })
  return (
    <group position={[o.x, o.y, o.z]} onClick={click}>
      {o.kind === 'art' ? (
        <Facing out={[-Math.sin(r), -Math.cos(r)]} on={!inside} position={[0, 0, 0]} rotation={r}>
          {body}
        </Facing>
      ) : (
        <group rotation={[0, r, 0]}>{body}</group>
      )}
      {picked && (
        <Line
          points={[...f, f[0]].map(([x, z]): [number, number, number] => [x, 0.04 - (o.kind === 'art' ? o.y : 0), z])}
          color={PICK}
          lineWidth={4}
        />
      )}
    </group>
  )
})

/* ---------- light and camera ---------- */
interface Extent {
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
}
function Lights({
  box,
  rooms,
  evening,
  base,
}: {
  box: Extent
  rooms: { room: Room; y: number }[]
  evening: boolean
  base: number
}) {
  const L = box.x1 - box.x0,
    W = box.z1 - box.z0,
    H = box.y1 - box.y0,
    r = Math.hypot(L, W, H) / 2 + 0.5
  const sun = useRef<THREE.DirectionalLight>(null),
    target = useMemo(() => new THREE.Object3D(), [])
  const c: [number, number, number] = [(box.x0 + box.x1) / 2, base, (box.z0 + box.z1) / 2]
  useLayoutEffect(() => {
    target.position.set(...c)
    target.updateMatrixWorld()
    sun.current!.target = target
    sun.current!.shadow.camera.updateProjectionMatrix()
    sun.current!.shadow.needsUpdate = true
  })
  // lamps in the biggest rooms; every light costs time on small computers
  const lit = evening ? [...rooms].sort((a, b) => area(b.room.points) - area(a.room.points)).slice(0, 8) : []
  return (
    <>
      <hemisphereLight args={[evening ? '#ffd3a8' : '#ffffff', '#d8b9ae', evening ? 0.32 : 1.35]} />
      <directionalLight
        ref={sun}
        castShadow
        color={evening ? '#ffc58a' : '#fff4e6'}
        intensity={evening ? 0.55 : 1.95}
        position={[c[0] - r * 0.6, c[1] + H + r * 1.3, c[2] + r * 0.95]}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={0.1}
        shadow-camera-far={H + r * 4}
      />
      {lit.map(({ room, y }) => {
        const b = boundsOf(worldPoints(room)),
          a = area(room.points)
        return (
          <pointLight
            key={room.id}
            color="#ffb868"
            intensity={3.4 * Math.max(0.6, a / 28)}
            decay={1.6}
            distance={Math.max(6, Math.sqrt(a) * 2.2)}
            position={[(b.x0 + b.x1) / 2, y + room.height * 0.8, (b.z0 + b.z1) / 2]}
          />
        )
      })}
      <Environment resolution={128} frames={1} environmentIntensity={evening ? 0.25 : 0.68}>
        <color attach="background" args={['#8f8d8c']} />
        <Lightformer intensity={1.7} position={[0, 6, 0]} scale={5} target={[0, 0, 0]} />
        <Lightformer intensity={1.7} position={[-6, 2, 0]} scale={[3, 4, 1]} target={[0, 0, 0]} />
        <Lightformer intensity={1.7} color="#ffe9d8" position={[4, 3, 5]} scale={3} target={[0, 0, 0]} />
      </Environment>
    </>
  )
}

/** The corner of a room with the most space around it, and the direction to look. */
function standIn(scene: Scene, room: Room): { at: Point; to: Point } {
  const inner = offsetOutline(room.points, -0.45),
    b = boundsOf(room.points),
    centre: Point = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
  const things = scene.objects.filter(
    (o) => o.room_id === room.id && o.kind !== 'rug' && o.kind !== 'art' && o.kind !== 'pendant',
  )
  // the front right corner wins when several are equally free
  const free = (p: Point) =>
    Math.min(
      1.6,
      ...things.map((o) => {
        const f = boundsOf(footprint(o))
        return Math.hypot(Math.max(f.x0 - p[0], 0, p[0] - f.x1), Math.max(f.z0 - p[1], 0, p[1] - f.z1))
      }),
    ) +
    0.25 * dist(p, centre) +
    0.02 * p[0] +
    0.06 * p[1]
  const at = inner.reduce((best, p) => (free(p) > free(best) ? p : best))
  return { at: [at[0] + room.x, at[1] + room.z], to: [centre[0] + room.x, centre[1] + room.z] }
}

/* oxlint-disable react/immutability -- the camera belongs to three.js and is moved in place */
/** Puts the camera as close as it can be with everything on screen, whenever the view, floor or room changes. */
function CameraRig({
  box,
  view,
  stand,
  base,
  reset,
}: {
  box: Extent
  view: CameraView
  stand: { at: Point; to: Point } | null
  base: number
  reset: string
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera,
    controls = useThree((s) => s.controls) as Orbit | null
  const aspect = useThree((s) => s.size.width / s.size.height),
    invalidate = useThree((s) => s.invalidate)
  const now = useRef({ box, stand, base })
  useLayoutEffect(() => {
    now.current = { box, stand, base }
  })
  useLayoutEffect(() => {
    if (!controls) return
    const { box: b, stand: s, base: y } = now.current
    if (view === 'inside' && s) {
      camera.fov = aspect < 0.8 ? 78 : 64
      camera.position.set(s.at[0], y + 1.55, s.at[1])
      const d = dist(s.at, s.to) || 1
      controls.target.set(
        s.at[0] + ((s.to[0] - s.at[0]) / d) * 0.5,
        y + 1.48,
        s.at[1] + ((s.to[1] - s.at[1]) / d) * 0.5,
      )
    } else {
      camera.fov = 32
      const top = view === 'top',
        dir = (top ? new THREE.Vector3(0, 1, 0.001) : new THREE.Vector3(0.62, 0.72, 1)).normalize()
      const target = new THREE.Vector3((b.x0 + b.x1) / 2, top ? b.y0 : b.y0 + (b.y1 - b.y0) * 0.4, (b.z0 + b.z1) / 2)
      camera.position.copy(target).add(dir)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      const X = new THREE.Vector3(),
        Y = new THREE.Vector3(),
        Z = new THREE.Vector3()
      camera.matrixWorld.extractBasis(X, Y, Z)
      const th = Math.tan((camera.fov * Math.PI) / 360) * 0.9
      let d = 2
      for (const x of [b.x0, b.x1])
        for (const h of [b.y0, b.y1])
          for (const z of [b.z0, b.z1]) {
            const v = new THREE.Vector3(x, h, z).sub(target)
            d = Math.max(d, v.dot(Z) + Math.abs(v.dot(X)) / (th * aspect), v.dot(Z) + Math.abs(v.dot(Y)) / th)
          }
      camera.position.copy(target).addScaledVector(dir, d)
      controls.target.copy(target)
    }
    camera.updateProjectionMatrix()
    controls.update()
    invalidate()
  }, [camera, controls, aspect, invalidate, view, reset])
  return null
}

/** A design in 3D: one floor, or every floor when `level` is 'all'. */
export default function SceneView({
  scene,
  level = 0,
  view = 'cutaway',
  low = false,
  room,
  zoom = true,
  reset = 0,
  label,
  selected,
  onSelect,
}: {
  scene: Scene
  level?: number | 'all'
  view?: CameraView
  /** Cuts the walls down so that you can see over them */
  low?: boolean
  /** The room to stand in for the inside view */
  room?: string
  zoom?: boolean
  /** Change it to put the camera back */
  reset?: number
  label: string
  selected?: Selection | null
  onSelect?: (s: Selection | null) => void
}) {
  const inside = view === 'inside',
    evening = scene.lighting.preset === 'evening'
  const standing = inside
    ? (scene.rooms.find((r) => r.id === room) ?? scene.rooms.find((r) => level === 'all' || r.level === level))
    : undefined
  const floor = standing?.level ?? level,
    up = standing && scene.stairs.some((s) => scene.rooms.find((r) => r.id === s.room_id)?.level === floor)
  const shown = scene.rooms
    .filter((r) => level === 'all' || r.level === floor || (up && r.level === standing.level + 1))
    .map((r) => ({ room: r, y: elevation(scene, r.level) }))
  const b = shown.length ? boundsOf(shown.flatMap((r) => worldPoints(r.room))) : { x0: -3, x1: 3, z0: -3, z1: 3 }
  const cut = low && !inside,
    levels = [...new Set(shown.map((r) => r.room.level))]
  const base = shown[0]?.y ?? 0,
    high = Math.max(base + 1, ...shown.map((r) => r.y + (cut && level !== 'all' ? LOW : r.room.height)))
  const box: Extent = { ...b, y0: Math.min(base, ...shown.map((r) => r.y)), y1: high }
  const common = { scene, inside, low: cut, evening, selected, pick: onSelect }
  const steps = scene.stairs.flatMap((s) => {
    const r = scene.rooms.find((x) => x.id === s.room_id)!
    return levels.includes(r.level) || (levels.includes(r.level + 1) && level !== 'all') ? [{ s, r }] : []
  })
  return (
    <div role="img" aria-label={label} className="absolute inset-0">
      <Canvas
        frameloop="demand"
        shadows="percentage"
        flat
        dpr={[1, 2]}
        camera={{ near: 0.05, far: 600 }}
        onPointerMissed={onSelect && ((e) => e.type === 'click' && onSelect(null))}
      >
        {inside && <color attach="background" args={[evening ? '#26304f' : '#d3e8f3']} />}
        <Lights box={box} rooms={shown} evening={evening} base={base} />
        {shown.map(({ room: r, y }) => (
          <group key={r.id} position={[r.x, y, r.z]}>
            <RoomShell room={r} {...common} />
            {scene.objects
              .filter((o) => o.room_id === r.id && !(cut && o.kind === 'art'))
              .map((o) => (
                <Item
                  key={o.id}
                  object={o}
                  ceiling={r.height}
                  inside={inside}
                  picked={selected?.type === 'object' && selected.id === o.id}
                  onPick={onSelect && (() => onSelect({ type: 'object', id: o.id }))}
                />
              ))}
          </group>
        ))}
        {steps.map(({ s, r }) => (
          <group key={s.id} position={[r.x, elevation(scene, r.level), r.z]}>
            <Staircase
              s={s}
              rise={riseOf(scene, r)}
              picked={selected?.type === 'stairs' && selected.id === s.id}
              onPick={onSelect && (() => onSelect({ type: 'stairs', id: s.id }))}
            />
          </group>
        ))}
        <OrbitControls
          makeDefault
          enableDamping={false}
          enableZoom={zoom && !inside}
          enablePan={zoom && !inside}
          rotateSpeed={inside ? -0.35 : 1}
          maxPolarAngle={inside ? 2.2 : 1.55}
        />
        <CameraRig
          box={box}
          view={view}
          base={standing ? elevation(scene, standing.level) : base}
          stand={standing ? standIn(scene, standing) : null}
          reset={`${reset}/${level}/${standing?.id}`}
        />
      </Canvas>
    </div>
  )
}
