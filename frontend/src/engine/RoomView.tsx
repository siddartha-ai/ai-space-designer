import { Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Orbit } from 'three-stdlib'
import { buildObject } from './furniture'
import { MATERIALS, type Room, type Scene, type SceneObject, type Surface } from './scene'
import { surfaceTexture } from './textures'

export type CameraView = 'cutaway' | 'top' | 'inside'
const T = 0.12 // wall thickness

/** A plane covered with a finish at real-world scale. */
function Finish({
  w,
  h,
  surface,
  ...rest
}: {
  w: number
  h: number
  surface: Surface
  position?: [number, number, number]
  rotation?: [number, number, number]
}) {
  const tex = surfaceTexture(surface)
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, h),
      uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tex.w, ((uv.getY(i) - 1) * h) / tex.h)
    return g
  }, [w, h, tex.w, tex.h])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} receiveShadow {...rest}>
      <meshStandardMaterial map={tex.map} roughness={MATERIALS[surface.material].rough} />
    </mesh>
  )
}

function Box({
  size,
  position,
  color,
  rough = 0.6,
}: {
  size: [number, number, number]
  position: [number, number, number]
  color: string
  rough?: number
}) {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={rough} />
    </mesh>
  )
}

const WALLS = [
  { id: 'n', nx: 0, nz: 1, ry: 0 },
  { id: 's', nx: 0, nz: -1, ry: Math.PI },
  { id: 'w', nx: 1, nz: 0, ry: Math.PI / 2 },
  { id: 'e', nx: -1, nz: 0, ry: -Math.PI / 2 },
] as const

/** Hides a wall, and what hangs on it, while the camera is behind it. */
function FacingGroup({
  nx,
  nz,
  children,
  ...rest
}: {
  nx: number
  nz: number
  position: [number, number, number]
  rotation: [number, number, number]
  children: React.ReactNode
}) {
  const ref = useRef<THREE.Group>(null),
    p = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }) => {
    const g = ref.current!
    g.getWorldPosition(p)
    g.visible = (camera.position.x - p.x) * nx + (camera.position.z - p.z) * nz > 0
  })
  return (
    <group ref={ref} {...rest}>
      {children}
    </group>
  )
}

function Shell({ room, evening }: { room: Room; evening: boolean }) {
  const { length: L, width: W, height: H } = room.size,
    ceiling = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => {
    ceiling.current!.visible = camera.position.y < H
  })
  return (
    <>
      <Finish w={L} h={W} surface={room.floor} rotation={[-Math.PI / 2, 0, 0]} />
      <Box size={[L + 2 * T, 0.16, W + 2 * T]} position={[0, -0.085, 0]} color="#f0e2dc" rough={0.9} />
      {WALLS.map(({ id, nx, nz, ry }) => {
        const len = nz ? L : W
        const ww = Math.min(2.4, len * 0.45),
          wh = Math.min(1.5, H - 1.3),
          wy = 0.9 + wh / 2
        return (
          <FacingGroup key={id} nx={nx} nz={nz} position={[(-nx * L) / 2, 0, (-nz * W) / 2]} rotation={[0, ry, 0]}>
            <Finish w={len} h={H} surface={room.walls} position={[0, H / 2, 0]} />
            <Box
              size={[len + (nz ? 2 * T : 0), H, T - 0.01]}
              position={[0, H / 2, -T / 2 - 0.005]}
              color="#f0e2dc"
              rough={0.95}
            />
            <Box size={[len, 0.09, 0.018]} position={[0, 0.045, 0.009]} color="#fbf6f2" />
            {id === 'w' && len > 2.2 && (
              <>
                <Box size={[ww + 0.14, wh + 0.14, 0.05]} position={[0, wy, 0.01]} color="#fbf6f2" />
                <mesh position={[0, wy, 0.035]}>
                  <boxGeometry args={[ww, wh, 0.02]} />
                  <meshBasicMaterial color={evening ? '#2f3f66' : '#dff1fb'} />
                </mesh>
                {[-1, 1].map((k) => (
                  <Box key={k} size={[0.04, wh, 0.03]} position={[(k * ww) / 6, wy, 0.045]} color="#fbf6f2" />
                ))}
                <Box size={[ww + 0.2, 0.04, 0.16]} position={[0, wy - wh / 2 - 0.08, 0.06]} color="#fbf6f2" />
              </>
            )}
            {id === 'e' && len > 1.6 && (
              <>
                <Box size={[1, 2.08, 0.05]} position={[0.75 - len / 2, 1.04, 0.01]} color="#fbf6f2" />
                <Box size={[0.86, 2, 0.04]} position={[0.75 - len / 2, 1, 0.03]} color="#a56b45" />
              </>
            )}
          </FacingGroup>
        )
      })}
      <mesh ref={ceiling} rotation={[Math.PI / 2, 0, 0]} position={[0, H, 0]}>
        <planeGeometry args={[L, W]} />
        <meshStandardMaterial color={room.ceiling.color} roughness={1} />
      </mesh>
    </>
  )
}

function Item({ object: o, ceiling }: { object: SceneObject; ceiling: number }) {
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
  return o.kind === 'art' ? (
    <FacingGroup nx={Math.sin(r)} nz={Math.cos(r)} position={[o.x, o.y, o.z]} rotation={[0, r, 0]}>
      {body}
    </FacingGroup>
  ) : (
    <group position={[o.x, o.y, o.z]} rotation={[0, r, 0]}>
      {body}
    </group>
  )
}

function Lights({ L, W, H, evening }: { L: number; W: number; H: number; evening: boolean }) {
  const r = Math.hypot(L, W) / 2 + 0.5,
    sun = useRef<THREE.DirectionalLight>(null)
  useLayoutEffect(() => {
    sun.current!.shadow.camera.updateProjectionMatrix()
    sun.current!.shadow.needsUpdate = true
  }, [r, H])
  return (
    <>
      <hemisphereLight args={[evening ? '#ffd3a8' : '#ffffff', '#d8b9ae', evening ? 0.32 : 1.35]} />
      <directionalLight
        ref={sun}
        castShadow
        color={evening ? '#ffc58a' : '#fff4e6'}
        intensity={evening ? 0.55 : 1.95}
        position={[-L * 0.35, H + r * 1.3, W * 0.45 + r * 0.5]}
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
      {evening && (
        <pointLight
          color="#ffb868"
          intensity={3.4 * Math.max(1, (L * W) / 28)}
          decay={1.6}
          position={[0, H * 0.8, 0]}
        />
      )}
      <Environment resolution={128} frames={1} environmentIntensity={evening ? 0.25 : 0.68}>
        <color attach="background" args={['#8f8d8c']} />
        <Lightformer intensity={1.7} position={[0, 6, 0]} scale={5} target={[0, 0, 0]} />
        <Lightformer intensity={1.7} position={[-6, 2, 0]} scale={[3, 4, 1]} target={[0, 0, 0]} />
        <Lightformer intensity={1.7} color="#ffe9d8" position={[4, 3, 5]} scale={3} target={[0, 0, 0]} />
      </Environment>
    </>
  )
}

/* oxlint-disable react/immutability -- the camera belongs to three.js and is moved in place */
/** Puts the camera as close as it can be with the whole room on screen. */
function CameraRig({ L, W, H, view }: { L: number; W: number; H: number; view: CameraView }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as Orbit | null
  const aspect = useThree((s) => s.size.width / s.size.height),
    invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    if (!controls) return
    if (view === 'inside') {
      camera.fov = 62
      camera.position.set(L / 2 - 0.35, 1.6, W / 2 - 0.35)
      controls.target.set(L / 2 - 0.75, 1.5, W / 2 - 0.7)
    } else {
      camera.fov = 32
      const dir = view === 'top' ? new THREE.Vector3(0, 1, 0.001) : new THREE.Vector3(0.62, 0.72, 1)
      dir.normalize()
      const target = new THREE.Vector3(0, view === 'top' ? 0 : H * 0.4, 0)
      camera.position.copy(dir)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      const X = new THREE.Vector3(),
        Y = new THREE.Vector3(),
        Z = new THREE.Vector3()
      camera.matrixWorld.extractBasis(X, Y, Z)
      const th = Math.tan((camera.fov * Math.PI) / 360) * 0.9
      let d = 2
      for (const x of [-L / 2, L / 2])
        for (const y of [0, H])
          for (const z of [-W / 2, W / 2]) {
            const v = new THREE.Vector3(x, y, z).sub(target)
            d = Math.max(d, v.dot(Z) + Math.abs(v.dot(X)) / (th * aspect), v.dot(Z) + Math.abs(v.dot(Y)) / th)
          }
      camera.position.copy(target).addScaledVector(dir, d)
      controls.target.copy(target)
    }
    camera.updateProjectionMatrix()
    controls.update()
    invalidate()
  }, [camera, controls, aspect, invalidate, L, W, H, view])
  return null
}

/** Shows the first room of a scene. Phase 2 extends this to many rooms and floors. */
export default function RoomView({
  scene,
  view = 'cutaway',
  zoom = true,
  label,
}: {
  scene: Scene
  view?: CameraView
  zoom?: boolean
  label: string
}) {
  const room = scene.rooms[0],
    { length: L, width: W, height: H } = room.size,
    evening = scene.lighting.preset === 'evening',
    inside = view === 'inside'
  return (
    <div role="img" aria-label={label} className="absolute inset-0">
      <Canvas frameloop="demand" shadows="percentage" flat dpr={[1, 2]} camera={{ near: 0.05, far: 300 }}>
        <Lights L={L} W={W} H={H} evening={evening} />
        <Shell room={room} evening={evening} />
        {scene.objects
          .filter((o) => o.room_id === room.id)
          .map((o) => (
            <Item key={o.id} object={o} ceiling={H} />
          ))}
        <OrbitControls
          makeDefault
          enableDamping={false}
          enableZoom={zoom && !inside}
          enablePan={zoom && !inside}
          rotateSpeed={inside ? -0.35 : 1}
          maxPolarAngle={inside ? 2.2 : 1.55}
        />
        <CameraRig L={L} W={W} H={H} view={view} />
      </Canvas>
    </div>
  )
}
