import { Html, Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Orbit } from 'three-stdlib'
import type { Stage } from './exportScene'
import { setDetail } from './detail'
import { buildObject, disposeObject } from './furniture'
import { Lights, SoftShading, Surroundings, type Extent } from './Look'
import { useQuality } from './quality'
import {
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
import type { Shot } from './shoot'
import {
  formatLength,
  FURNITURE,
  hangs,
  KINDS,
  offFloor,
  PLAIN_TRIM,
  sizeOf,
  wallSurface,
  type Kind,
  type Opening,
  type Partition,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Selection,
  type Stairs,
  isDark,
  PLAIN_LAMP,
} from './scene'
import { givesLight, isOn } from './lamps'
import { Walker, type Walk } from './Walker'
import type { FinishOf } from './paint'
import { finish, onArrival } from './textures'
import {
  COVE,
  coveGeometry,
  downlights,
  flatGeometry,
  hasCove,
  partitionGeometry,
  skirtingGeometry,
  slabGeometry,
  stairParts,
  wallGeometry,
  type Bar,
  type Block,
} from './wallMesh'

/** The kind of thing that is dragged from the furniture list */
export type CameraView = 'cutaway' | 'top' | 'inside' | 'walk'
const TRIM = '#fbf6f2',
  PLASTER = '#e9e4dd',
  PICK = '#ff8a6b'
/** Pieces of furniture in one view that are drawn in full detail */
const MANY = 30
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
function FinishMaterial({ surface }: { surface: FinishOf }) {
  return <primitive object={finish(surface).material} attach="material" />
}
/** Colours what is picked, on top of its own finish */
const Glow = ({ geometry }: { geometry: THREE.BufferGeometry }) => (
  <mesh geometry={geometry} raycast={() => null}>
    <meshBasicMaterial
      color={PICK}
      transparent
      opacity={0.32}
      depthWrite={false}
      polygonOffset
      polygonOffsetFactor={-2}
      polygonOffsetUnits={-2}
    />
  </mesh>
)
/** Wood with its grain, for doors and stairs. The pattern is laid over the middle of the piece. */
function Timber({
  size,
  at,
  color,
  picked = false,
}: {
  size: Block['size']
  at: Block['at']
  color: string
  picked?: boolean
}) {
  const f = finish({ material: 'grain', color, tile_cm: 0 }),
    [x, y, z] = size
  const g = useGeometry(() => {
    const g = new THREE.BoxGeometry(x, y, z),
      p = g.attributes.position,
      n = g.attributes.normal,
      uv = g.attributes.uv,
      tall = y > x
    for (let i = 0; i < uv.count; i++) {
      const [a, b] =
        Math.abs(n.getY(i)) > 0.5
          ? [p.getX(i), p.getZ(i)]
          : Math.abs(n.getX(i)) > 0.5
            ? [p.getZ(i), p.getY(i)]
            : [p.getX(i), p.getY(i)]
      uv.setXY(i, (tall ? b : a) / f.w + at[1] * 0.37, (tall ? a : b) / f.h + at[1] * 0.61)
    }
    return g
  }, [x, y, z, at[1]])
  return (
    <mesh position={at} geometry={g} castShadow receiveShadow>
      {picked ? <meshStandardMaterial color={PICK} /> : <primitive object={f.material} attach="material" />}
    </mesh>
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

/** Seen from outside, pictures and curtains go away together with their wall. */
const withWall = (k: Kind) => hangs(k) || k === 'curtain' || k === 'sheer'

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
    color = picked ? PICK : (o.frame ?? TRIM)
  if (h <= 0.02) return null
  const panes = Math.max(1, Math.round(w / (o.bar ? 1.7 : 0.9)))
  const style = o.style ?? 'standard',
    glazed = style === 'glass' || style === 'sliding',
    inner = w - 2 * F,
    tall = h - F - 0.02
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
              name="glass"
              color={evening ? '#2f3f66' : '#eef6fa'}
              transparent
              opacity={evening ? 0.45 : 0.12}
              depthWrite={false}
              roughness={0.05}
              metalness={0.1}
            />
          </mesh>
          {style === 'sliding'
            ? // two sashes that pass each other
              [-1, 1].map((k) => (
                <Sash
                  key={k}
                  w={inner / 2 + 0.03}
                  h={h - 2 * F}
                  x={(k * (inner / 2 - 0.03)) / 2}
                  y={F}
                  z={mid + k * 0.025}
                  color={color}
                />
              ))
            : Array.from({ length: panes - 1 }, (_, i) => (
                <Box key={i} size={[0.04, h, 0.05]} at={[((i + 1) / panes - 0.5) * w, h / 2, mid]} color={color} />
              ))}
          {o.bar && o.bar < h - 0.1 ? <Box size={[inner, 0.05, 0.05]} at={[0, o.bar, mid]} color={color} /> : null}
        </>
      )}
      {o.kind === 'door' && whole && style === 'sliding' && (
        <>
          {[-1, 1].map((k) => (
            <group key={k}>
              <Sash
                w={inner / 2 + 0.04}
                h={tall}
                // stands open between two rooms
                x={shared && k > 0 ? -inner / 4 + 0.06 : (k * (inner / 2 - 0.04)) / 2}
                y={0.005}
                z={mid + k * 0.03}
                color={color}
              />
              <Pane w={inner / 2} h={tall} x={shared && k > 0 ? -inner / 4 : (k * inner) / 4} z={mid + k * 0.03} />
            </group>
          ))}
        </>
      )}
      {o.kind === 'door' &&
        whole &&
        style !== 'sliding' &&
        (style === 'double' || (glazed && w > 1.3) ? ([1, -1] as const) : ([1] as const)).map((side, _, both) => {
          const lw = inner / both.length
          return (
            <group
              key={side}
              position={[side * (-w / 2 + F), 0, shared ? 0.005 : mid]}
              rotation={[0, shared ? -1.35 * side : 0, 0]}
            >
              {glazed ? (
                <>
                  <Sash w={lw} h={tall} x={(side * lw) / 2} y={0.005} z={0} color={color} />
                  <Pane w={lw} h={tall} x={(side * lw) / 2} z={0} />
                </>
              ) : (
                <>
                  <Timber
                    size={[lw - 0.004, tall, 0.04]}
                    at={[(side * lw) / 2, tall / 2 + 0.01, 0]}
                    color="#a9764a"
                    picked={picked}
                  />
                  {[0.28, 0.72].map((k) => (
                    <Timber
                      key={k}
                      size={[lw - 0.26, h * 0.36, 0.048]}
                      at={[(side * lw) / 2, h * k, 0]}
                      color="#a06e44"
                      picked={picked}
                    />
                  ))}
                </>
              )}
              {[-1, 1].map((k) => (
                <Box
                  key={k}
                  size={glazed ? [0.02, 0.4, 0.02] : [0.12, 0.02, 0.02]}
                  at={[side * (lw - (glazed ? 0.03 : 0.12)), 1, k * 0.05]}
                  color="#c9c6c4"
                  rough={0.25}
                  metal={0.9}
                />
              ))}
            </group>
          )
        })}
    </group>
  )
}
/** The thin frame around a sheet of glass. y is its foot. */
function Sash({ w, h, x, y, z, color }: { w: number; h: number; x: number; y: number; z: number; color: string }) {
  const t = 0.045
  return (
    <group position={[x, y, z]}>
      {[-1, 1].map((k) => (
        <Box key={k} size={[t, h, 0.035]} at={[k * (w / 2 - t / 2), h / 2, 0]} color={color} />
      ))}
      {[t / 2, h - t / 2].map((v) => (
        <Box key={v} size={[w - 2 * t, t, 0.035]} at={[0, v, 0]} color={color} />
      ))}
    </group>
  )
}
const Pane = ({ w, h, x, z }: { w: number; h: number; x: number; z: number }) => (
  <mesh position={[x, h / 2, z]}>
    <boxGeometry args={[w - 0.06, h - 0.06, 0.01]} />
    <meshStandardMaterial
      color="#eef6fa"
      transparent
      opacity={0.1}
      roughness={0.05}
      metalness={0.1}
      depthWrite={false}
    />
  </mesh>
)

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
    surface = wallSurface(room, index),
    tex = finish(surface),
    trim = room.trim ?? PLAIN_TRIM,
    { skirting, beam } = trim
  const thickness = shared.length ? WALL / 2 : WALL - 0.005
  const key = JSON.stringify([trim, room.points, height, thickness, holes.map((h) => [h.from, h.to, h.bottom, h.top])])
  const g = useGeometry(
    () => ({
      ...wallGeometry(room.points, index, panelsOf(e.length, height, holes), thickness, tex),
      skirting: skirtingGeometry(e.length, holes, skirting.height, skirting.height > 0.2 ? 0.03 : 0.015),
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
          <FinishMaterial surface={surface} />
        </mesh>
        {chosen && <Glow geometry={g.finish} />}
        <mesh geometry={g.solid} castShadow receiveShadow>
          <meshStandardMaterial color={painted.has(surface.material) ? surface.color : PLASTER} roughness={0.95} />
        </mesh>
        <mesh geometry={g.skirting} receiveShadow>
          <meshStandardMaterial color={skirting.color} roughness={0.5} />
        </mesh>
        {beam && height === room.height && (
          <Beam length={e.length} top={height - (index % 2) * 0.003} {...beam} thickness={thickness} />
        )}
        {joinery(own.filter((h) => !joined(h)))}
      </Facing>
      <group position={place.position} rotation={[0, place.rotation, 0]}>
        {joinery(own.filter(joined))}
      </group>
    </>
  )
}
/** Finishes that go around the ends of a wall */
const painted = new Set(['paint', 'plaster'])
/** A painted beam along the top of a wall, wrapped around both of its sides. */
function Beam({
  length,
  top,
  height,
  depth,
  color,
  thickness,
}: {
  length: number
  top: number
  height: number
  depth: number
  color: string
  thickness: number
}) {
  return (
    <mesh position={[length / 2, top - height / 2 + 0.006, depth / 2 - thickness / 2]} castShadow receiveShadow>
      <boxGeometry args={[length + 2 * thickness + 0.004, height, depth + thickness + 0.004]} />
      <meshStandardMaterial color={color} roughness={0.5} />
    </mesh>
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
    tex = finish(room.walls)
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
        <FinishMaterial surface={room.walls} />
      </mesh>
      {selected?.type === 'partition' && selected.id === p.id && <Glow geometry={g} />}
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
const Cove = ({ geometry, color }: { geometry: ReturnType<typeof coveGeometry>; color: string }) => (
  <>
    {[geometry.ring, geometry.lip].map((g, i) => (
      <mesh key={i} geometry={g} castShadow receiveShadow>
        <meshStandardMaterial color={color} roughness={0.95} />
      </mesh>
    ))}
  </>
)
/** The glow of the hidden strip on the ceiling. Drawn, not lit: only the live view needs it. */
function Shine({ points }: { points: Point[] }) {
  const g = useGeometry(() => {
    const outer = offsetOutline(points, -COVE.wide + 0.05),
      inner = offsetOutline(points, -COVE.wide - 0.75),
      g = new THREE.BufferGeometry(),
      at: number[] = [],
      col: number[] = []
    outer.forEach((a, i) => {
      const j = (i + 1) % outer.length,
        [b, c, d] = [outer[j], inner[j], inner[i]]
      for (const [p, k] of [
        [a, 1],
        [b, 1],
        [c, 0],
        [a, 1],
        [c, 0],
        [d, 0],
      ] as const) {
        at.push(p[0], -0.004, p[1])
        col.push(k, k * 0.72, k * 0.4)
      }
    })
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    return g
  }, [JSON.stringify(points)])
  return (
    <mesh geometry={g} raycast={() => null}>
      <meshBasicMaterial
        vertexColors
        transparent
        opacity={0.45}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  )
}
const Downlight = ({ at }: { at: [number, number, number] }) => (
  <group position={at}>
    <mesh position={[0, -0.003, 0]}>
      <cylinderGeometry args={[0.042, 0.045, 0.008, 28]} />
      <meshStandardMaterial color="#e9e6e1" roughness={0.4} />
    </mesh>
    <mesh position={[0, -0.0075, 0]}>
      <cylinderGeometry args={[0.03, 0.03, 0.002, 24]} />
      <meshStandardMaterial color="#5b5650" emissive="#ffd9a0" emissiveIntensity={0.8} roughness={0.3} />
    </mesh>
  </group>
)
/** The same surface, seen from below. */
function turnedDown(g: THREE.BufferGeometry) {
  const { normal } = g.attributes,
    n = g.index!
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, -1, 0)
  for (let i = 0; i < n.count; i += 3) {
    const a = n.getX(i)
    n.setX(i, n.getX(i + 1))
    n.setX(i + 1, a)
  }
  return g
}
/** Many pieces of furniture in one view are drawn with simpler shapes. */
function Detail({ low, of }: { low: boolean; of: unknown }) {
  const scene = useThree((s) => s.scene),
    invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    let live = true
    const run = async () => {
      if (live && (await setDetail(scene, low)) && live) invalidate()
    }
    void run()
    const stop = onArrival(() => void run())
    return () => {
      live = false
      stop()
    }
  }, [scene, low, of, invalidate])
  return null
}
function RoomShell({ room, ...rest }: Shared3D & { room: Room }) {
  const { scene, inside, pick, selected } = rest,
    ceiling = useRef<THREE.Group>(null),
    up = elevation(scene, room.level) + room.height
  const local = (p: Point): Point => [p[0] - room.x, p[1] - room.z]
  const below = holesInFloor(scene, room).map((h) => h.map(local)),
    above = scene.stairs.filter((s) => s.room_id === room.id).map((s) => stairOutline(scene, s).map(local))
  const tex = finish(room.floor),
    over = finish(room.ceiling)
  const g = useGeometry(
    () => ({
      floor: flatGeometry(room.points, below, tex),
      slab: slabGeometry(room.points, below, SLAB - 0.01),
      cove: room.trim?.cove && hasCove(room.points) ? coveGeometry(room.points) : null,
      ceiling: turnedDown(
        flatGeometry(offsetOutline(room.points, 0.04), scene.levels.length > room.level + 1 ? above : [], over),
      ),
    }),
    [JSON.stringify([room.points, below, above, room.trim?.cove]), tex, over, scene.levels.length],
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
      <group ref={ceiling} position={[0, room.height, 0]}>
        <mesh geometry={g.ceiling} castShadow receiveShadow>
          <FinishMaterial surface={room.ceiling} />
        </mesh>
        {g.cove && (
          <>
            <Cove geometry={g.cove} color={room.ceiling.color} />
            <Shine points={room.points} />
          </>
        )}
        {room.trim?.downlights &&
          downlights(room.points).map(([x, z], i) => <Downlight key={i} at={[x, g.cove ? -COVE.drop : 0, z]} />)}
      </group>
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
        <Timber key={i} size={b.size} at={b.at} color="#a9764a" picked={picked} />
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

/** What the editor does with things that are dragged in the 3D view. Points are on the plan, in metres. */
export interface Edit3D {
  move: (id: string, to: { x: number; z: number; y?: number }, free: boolean) => void
  turn: (id: string, degrees: number) => void
  /** The drag has ended */
  done: () => void
  drop: (kind: Kind, at: Point) => void
}
/** The ray from the camera through a point on the screen. */
function useAim() {
  const get = useThree((s) => s.get)
  return useCallback(
    (e: { clientX: number; clientY: number }) => {
      const { camera, gl } = get(),
        r = gl.domElement.getBoundingClientRect(),
        ray = new THREE.Raycaster()
      ray.setFromCamera(
        new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
        camera,
      )
      return ray.ray
    },
    [get],
  )
}
/** Where a ray meets a level plane, or null when it does not within a sensible distance. */
function onLevel(ray: THREE.Ray, y: number): Point | null {
  const t = (y - ray.origin.y) / ray.direction.y
  return t > 0 && t < 200 ? [ray.origin.x + ray.direction.x * t, ray.origin.z + ray.direction.z * t] : null
}
/** The point of a room's walls that a ray meets from the inside. */
function onWall(ray: THREE.Ray, room: Room, floor: number) {
  let best: { t: number; x: number; y: number; z: number } | null = null
  for (const e of edges(worldPoints(room))) {
    const facing = ray.direction.x * e.out[0] + ray.direction.z * e.out[1]
    if (facing < 0.01) continue
    const t = ((e.a[0] - ray.origin.x) * e.out[0] + (e.a[1] - ray.origin.z) * e.out[1]) / facing,
      p = ray.origin.clone().addScaledVector(ray.direction, t),
      along = (p.x - e.a[0]) * e.dir[0] + (p.z - e.a[1]) * e.dir[1]
    if (t > 0 && along > -0.3 && along < e.length + 0.3 && (!best || t < best.t))
      best = { t, x: p.x, y: p.y - floor, z: p.z }
  }
  return best
}

const Item = memo(function Item({
  object: o,
  room,
  floor,
  inside,
  lit,
  picked,
  onSelect,
  edit,
}: {
  object: SceneObject
  room: Room
  floor: number
  inside: boolean
  /** Its light is on */
  lit: boolean
  picked: boolean
  onSelect?: (s: Selection) => void
  edit?: Edit3D
}) {
  const ceiling = room.height,
    kelvin = lit ? (o.lamp ?? PLAIN_LAMP).kelvin : undefined,
    group = useMemo(
      () => buildObject({ kind: o.kind, color: o.color, rough: o.rough, polish: o.polish }, ceiling, kelvin),
      [o.kind, o.color, o.rough, o.polish, ceiling, kelvin],
    )
  useEffect(() => () => disposeObject(group), [group])
  const aim = useAim(),
    get = useThree((s) => s.get),
    stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const r = (o.rotation * Math.PI) / 180,
    scale = o.scale ?? [1, 1, 1],
    // what hangs from the ceiling stays there when its size changes
    hung = KINDS[o.kind].place === 'ceiling' ? ceiling * (1 - scale[1]) : 0,
    body = <primitive object={group} />

  /** Follows the pointer until it is let go. The camera keeps still meanwhile. */
  const follow = (e: ThreeEvent<PointerEvent>, act: (ray: THREE.Ray, e: PointerEvent) => void) => {
    if (e.button !== 0 || !e.nativeEvent.isPrimary) return
    for (let x: THREE.Object3D | null = e.object; x; x = x.parent) if (!x.visible) return
    e.stopPropagation()
    const controls = get().controls as Orbit | null,
      from = [e.clientX, e.clientY],
      pointer = e.pointerId
    if (controls) controls.enabled = false
    let moved = false
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      if (!moved && Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) < 5) return
      if (!moved) onSelect!({ type: 'object', id: o.id })
      moved = true
      act(aim(ev), ev)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (controls) controls.enabled = true
      stop.current = null
      if (moved) edit!.done()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stop.current = end
  }
  const grab =
    edit &&
    !o.locked &&
    ((e: ThreeEvent<PointerEvent>) => {
      if (hangs(o.kind))
        return follow(e, (ray, ev) => {
          const p = onWall(ray, room, floor)
          if (p) edit.move(o.id, p, ev.altKey)
        })
      const start = aim(e.nativeEvent),
        level = start.direction.y < -0.08 ? floor + 0.05 : e.point.y,
        from = onLevel(start, level),
        home: Point = [o.x + room.x, o.z + room.z]
      if (!from) return
      follow(e, (ray, ev) => {
        const p = onLevel(ray, level)
        if (p) edit.move(o.id, { x: home[0] + p[0] - from[0], z: home[1] + p[1] - from[1] }, ev.altKey)
      })
    })
  const f = footprint({ ...o, x: 0, z: 0 }),
    { w, d } = sizeOf(o),
    reach = Math.hypot(w, d) / 2 + 0.18
  return (
    <group position={[o.x, o.y, o.z]}>
      <group
        onClick={onSelect && ((e) => choose(e, () => onSelect({ type: 'object', id: o.id })))}
        onPointerDown={grab || undefined}
      >
        {withWall(o.kind) ? (
          <Facing out={[-Math.sin(r), -Math.cos(r)]} on={!inside} position={[0, hung, 0]} rotation={r}>
            <group scale={scale}>{body}</group>
          </Facing>
        ) : (
          <group rotation={[0, r, 0]} position={[0, hung, 0]} scale={scale}>
            {body}
          </group>
        )}
      </group>
      {picked && (
        <Line
          points={[...f, f[0]].map(([x, z]): [number, number, number] => [x, 0.04 - o.y, z])}
          color={PICK}
          lineWidth={4}
        />
      )}
      {picked && edit && !o.locked && !hangs(o.kind) && (
        <group rotation={[0, r, 0]} position={[0, 0.03 - o.y, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={8}>
            <ringGeometry args={[reach - 0.012, reach + 0.012, 72]} />
            <meshBasicMaterial color={PICK} transparent opacity={0.8} depthTest={false} toneMapped={false} />
          </mesh>
          <group
            position={[0, 0, reach]}
            onPointerDown={(e) =>
              follow(e, (ray, ev) => {
                const p = onLevel(ray, floor + 0.03)
                if (!p) return
                const a = (Math.atan2(p[0] - o.x - room.x, p[1] - o.z - room.z) * 180) / Math.PI
                edit.turn(o.id, ev.altKey ? a : Math.round(a / 15) * 15)
              })
            }
            onClick={(e) => e.stopPropagation()}
          >
            <mesh renderOrder={9}>
              <sphereGeometry args={[0.075, 20, 14]} />
              <meshBasicMaterial color="#ffffff" transparent depthTest={false} toneMapped={false} />
            </mesh>
            <mesh renderOrder={10} raycast={() => null}>
              <sphereGeometry args={[0.05, 20, 14]} />
              <meshBasicMaterial color={PICK} transparent depthTest={false} toneMapped={false} />
            </mesh>
            {/* a bigger target for fingers */}
            <mesh>
              <sphereGeometry args={[0.19, 10, 8]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        </group>
      )}
    </group>
  )
})
/** Lets things from the furniture list be dropped into the view. */
function Landing({ floor, target }: { floor: number; target: { current: ((e: DragEvent) => Point | null) | null } }) {
  const aim = useAim()
  useEffect(() => {
    target.current = (e) => onLevel(aim(e), floor)
    return () => {
      target.current = null
    }
  }, [aim, floor, target])
  return null
}
/** The colour behind the view, --color-stage in index.css */
const STAGE = '#ece6e0'
function Report({ to }: { to: (stage: Stage | null) => void }) {
  const scene = useThree((s) => s.scene),
    camera = useThree((s) => s.camera) as THREE.PerspectiveCamera,
    gl = useThree((s) => s.gl),
    get = useThree((s) => s.get)
  useEffect(() => {
    const picture = async (width: number) => {
      const { size, viewport, setDpr } = get(),
        was = viewport.dpr
      setDpr(width / size.width)
      try {
        // the soft shading makes itself ready for the new size
        await new Promise((done) => setTimeout(done, 120))
        const c = document.createElement('canvas')
        c.width = width
        c.height = Math.round((width * size.height) / size.width)
        const g = c.getContext('2d')!
        g.fillStyle = STAGE
        g.fillRect(0, 0, c.width, c.height)
        get().advance(performance.now())
        g.drawImage(gl.domElement, 0, 0, c.width, c.height)
        return await new Promise<Blob>((done, fail) =>
          c.toBlob((b) => (b ? done(b) : fail(new Error('This picture is too big for this browser.')))),
        )
      } finally {
        setDpr(was)
        get().invalidate()
      }
    }
    to({ scene, camera, gl, picture })
    return () => to(null)
  }, [to, scene, camera, gl, get])
  return null
}
type V3 = [number, number, number]
/** Lengths measured between two points that are clicked. */
function Tapes({ points, units }: { points: V3[]; units: Scene['units'] }) {
  return points.map((a, i) => {
    const b = points[i + 1]
    return (
      <group key={i}>
        <mesh position={a} renderOrder={9} raycast={() => null}>
          <sphereGeometry args={[0.035, 14, 10]} />
          <meshBasicMaterial color={PICK} transparent depthTest={false} toneMapped={false} />
        </mesh>
        {i % 2 === 0 && b && (
          <>
            <Line points={[a, b]} color={PICK} lineWidth={3} depthTest={false} renderOrder={8} />
            <Html center position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]} zIndexRange={[5, 0]}>
              <span
                data-measured
                className="pointer-events-none rounded-md bg-ink px-2 py-1 text-sm font-medium whitespace-nowrap text-white"
              >
                {formatLength(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), units)}
              </span>
            </Html>
          </>
        )}
      </group>
    )
  })
}

/* ---------- light and camera ---------- */
/** The corner of a room with the most space around it, and the direction to look. */
function standIn(scene: Scene, room: Room): { at: Point; to: Point } {
  const inner = offsetOutline(room.points, -0.45),
    b = boundsOf(room.points),
    centre: Point = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]
  const things = scene.objects.filter((o) => o.room_id === room.id && !offFloor(o.kind))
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

const startOf = (scene: Scene, id: string) => {
  const room = scene.rooms.find((r) => r.id === id)
  return room ? standIn(scene, room) : null
}

/* oxlint-disable react/immutability -- the camera belongs to three.js and is moved in place */
/** Puts the camera as close as it can be with everything on screen, whenever the view, floor or room changes. */
function CameraRig({
  box,
  view,
  stand,
  base,
  reset,
  shot,
}: {
  shot?: Shot | null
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
  const told = shot && JSON.stringify(shot)
  useLayoutEffect(() => {
    now.current = { box, stand, base }
  })
  useLayoutEffect(() => {
    if (!controls) return
    const { box: b, stand: s, base: y } = now.current
    const set = told ? (JSON.parse(told) as Shot) : null
    camera.near = set?.height ? 20 : 0.08
    if (set) {
      const at = new THREE.Vector3(...set.at),
        to = new THREE.Vector3(...set.to),
        look = to.clone().sub(at)
      if (set.height) {
        // no perspective: the live view comes close to it from very far away
        const FAR = 60
        camera.fov = (Math.atan(set.height / 2 / FAR) * 360) / Math.PI
        camera.position.copy(to).addScaledVector(look.normalize(), -FAR)
        controls.target.copy(to)
      } else {
        camera.fov = set.fov
        camera.position.copy(at)
        if (view === 'inside') controls.target.copy(at).addScaledVector(look.normalize(), 0.5)
        else controls.target.copy(to)
      }
    } else if (view === 'inside' && s) {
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
  }, [camera, controls, aspect, invalidate, view, reset, told])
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
  onSelect: onPick,
  edit,
  measuring = false,
  onStage,
  shot,
  walk,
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
  edit?: Edit3D
  /** Clicks measure the distance between two points */
  measuring?: boolean
  /** Gets the parts of the running view, for rendering a picture of it */
  onStage?: (stage: Stage | null) => void
  /** Puts the camera exactly here, instead of where the view would */
  shot?: Shot | null
  /** For the walk view */
  walk?: Walk
}) {
  const [tape, setTape] = useState<V3[]>([]),
    [was, setWas] = useState(measuring),
    landing = useRef<((e: DragEvent) => Point | null) | null>(null)
  if (was !== measuring) {
    setWas(measuring)
    setTape([])
  }
  const walking = view === 'walk' && !!walk
  const onSelect = measuring || walking ? undefined : onPick
  const quality = useQuality((q) => q.quality)
  const inside = view === 'inside' || walking,
    evening = isDark(scene.lighting)
  const standing = inside
    ? (scene.rooms.find((r) => r.id === room) ?? scene.rooms.find((r) => level === 'all' || r.level === level))
    : undefined
  const floor = standing?.level ?? level,
    stairsOn = (n: number) => scene.stairs.some((s) => scene.rooms.find((r) => r.id === s.room_id)?.level === n),
    up = standing && stairsOn(standing.level),
    // on a walk one can also look down the stairs
    down = walking && standing && stairsOn(standing.level - 1)
  const shown = scene.rooms
    .filter(
      (r) =>
        level === 'all' ||
        r.level === floor ||
        (up && r.level === standing.level + 1) ||
        (down && r.level === standing.level - 1),
    )
    .map((r) => ({ room: r, y: elevation(scene, r.level) }))
  const b = shown.length ? boundsOf(shown.flatMap((r) => worldPoints(r.room))) : { x0: -3, x1: 3, z0: -3, z1: 3 }
  const crowd = scene.objects.filter((o) => shown.some((r) => r.room.id === o.room_id)).length
  const cut = low && !inside,
    levels = [...new Set(shown.map((r) => r.room.level))]
  const base = shown.length ? Math.min(...shown.map((r) => r.y)) : 0,
    high = Math.max(base + 1, ...shown.map((r) => r.y + (cut && level !== 'all' ? LOW : r.room.height)))
  const box: Extent = { ...b, y0: Math.min(base, ...shown.map((r) => r.y)), y1: high }
  const common = { scene, inside, low: cut, evening, selected, pick: onSelect }
  const steps = scene.stairs.flatMap((s) => {
    const r = scene.rooms.find((x) => x.id === s.room_id)!
    return levels.includes(r.level) || (levels.includes(r.level + 1) && level !== 'all') ? [{ s, r }] : []
  })
  return (
    <div
      role="img"
      aria-label={label}
      className="absolute inset-0"
      style={{ cursor: measuring ? 'crosshair' : undefined }}
      onDragOver={edit && ((e) => e.dataTransfer.types.includes(FURNITURE) && e.preventDefault())}
      onDrop={
        edit &&
        ((e) => {
          const kind = e.dataTransfer.getData(FURNITURE),
            at = landing.current?.(e.nativeEvent)
          if (!Object.hasOwn(KINDS, kind) || !at) return
          e.preventDefault()
          edit.drop(kind as Kind, at)
        })
      }
    >
      <Canvas
        frameloop="demand"
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ near: 0.08, far: 400 }}
        onPointerMissed={onSelect && ((e) => e.type === 'click' && onSelect(null))}
      >
        <Surroundings evening={evening} inside={inside} ambient={scene.lighting.ambient ?? 1} />
        <Lights scene={scene} box={box} rooms={shown} evening={evening} inside={inside} base={base} quality={quality} />
        <Detail low={!inside && !shot && crowd > MANY} of={scene.objects} />
        {quality !== 'draft' && <SoftShading quality={quality} />}
        {onStage && <Report to={onStage} />}
        {edit && <Landing floor={standing ? elevation(scene, standing.level) : base} target={landing} />}
        <Tapes points={tape} units={scene.units} />
        <group
          onClick={
            measuring
              ? (e) => {
                  if (e.delta > 4) return
                  const seen = e.intersections.find((x) => {
                    for (let o: THREE.Object3D | null = x.object; o; o = o.parent) if (!o.visible) return false
                    return true
                  })
                  e.stopPropagation()
                  if (seen) setTape((t) => [...t, seen.point.toArray()])
                }
              : undefined
          }
        >
          {shown.map(({ room: r, y }) => (
            <group key={r.id} position={[r.x, y, r.z]}>
              <RoomShell room={r} {...common} />
              {scene.objects
                .filter((o) => o.room_id === r.id && !(cut && withWall(o.kind)))
                .map((o) => (
                  <Item
                    key={o.id}
                    object={o}
                    room={r}
                    floor={y}
                    inside={inside}
                    lit={givesLight(o.kind) && isOn(scene, o)}
                    picked={selected?.type === 'object' && selected.id === o.id}
                    onSelect={onSelect}
                    edit={measuring || walking ? undefined : edit}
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
        </group>
        {walking && <Walker scene={scene} walk={walk} stand={startOf(scene, walk.start.room)} />}
        {!walking && (
          <OrbitControls
            makeDefault
            enableDamping={false}
            enableZoom={zoom && !inside}
            enablePan={zoom && !inside}
            rotateSpeed={inside ? -0.35 : 1}
            maxPolarAngle={inside ? 2.2 : 1.55}
          />
        )}
        <CameraRig
          box={box}
          view={view}
          base={standing ? elevation(scene, standing.level) : base}
          stand={standing ? standIn(scene, standing) : null}
          shot={shot}
          reset={`${reset}/${level}/${standing?.id}`}
        />
      </Canvas>
    </div>
  )
}
