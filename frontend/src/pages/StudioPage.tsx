import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { buildObject } from '../engine/furniture'
import { Surroundings } from '../engine/Look'
import { KINDS, type Kind } from '../engine/scene'
import { onArrival } from '../engine/textures'

interface Shot {
  kind: Kind
  color?: string
  turn?: number
}
declare global {
  interface Window {
    shoot?: (shot: Shot) => void
  }
}

/** One piece, seen from the front and a little to the side, filling the picture. */
function Piece({ kind, color, turn = 32 }: Shot) {
  const { camera, size, invalidate, scene } = useThree()
  useEffect(() => {
    const g = buildObject({ kind, color: color ?? null }, 0)
    scene.add(g)
    const frame = () => {
      const box = new THREE.Box3().setFromObject(g)
      if (box.isEmpty()) return
      const flat = ['hang', 'flat'].includes(KINDS[kind].place),
        mid = box.getCenter(new THREE.Vector3()),
        way = new THREE.Vector3(
          Math.sin((turn * Math.PI) / 180) * (flat ? 0.4 : 1),
          KINDS[kind].place === 'flat' ? 1.4 : flat ? 0.1 : 0.42,
          Math.cos((turn * Math.PI) / 180),
        ).normalize()
      const cam = camera as THREE.PerspectiveCamera
      cam.fov = 24
      cam.aspect = size.width / size.height
      cam.near = 0.05
      cam.position.copy(mid).addScaledVector(way, 10)
      cam.lookAt(mid)
      cam.updateMatrixWorld()
      // how far back the camera has to stand to see every corner
      const inv = cam.matrixWorldInverse.copy(cam.matrixWorld).invert(),
        k = Math.tan((12 * Math.PI) / 180) * 0.92
      let back = 0
      for (let i = 0; i < 8; i++) {
        const c = new THREE.Vector3(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z,
        ).applyMatrix4(inv)
        back = Math.max(back, Math.abs(c.x) / k / cam.aspect + c.z + 10, Math.abs(c.y) / k + c.z + 10)
      }
      cam.position.copy(mid).addScaledVector(way, back)
      cam.updateProjectionMatrix()
      invalidate()
    }
    frame()
    const stop = onArrival(frame)
    return () => {
      stop()
      scene.remove(g)
    }
  }, [kind, color, turn, camera, size, invalidate, scene])
  return null
}

/** Development only: scripts/thumbs.mjs photographs every piece of furniture here for the library. */
export default function StudioPage() {
  const [shot, setShot] = useState<Shot | null>(null)
  useEffect(() => {
    window.shoot = setShot
  }, [])
  return (
    <div className="fixed inset-0 bg-white">
      <Canvas frameloop="demand" dpr={1} gl={{ preserveDrawingBuffer: true, alpha: true }}>
        <Surroundings evening={false} inside={false} />
        <directionalLight position={[3, 5, 4]} intensity={1.6} />
        {shot && <Piece {...shot} />}
      </Canvas>
    </div>
  )
}
