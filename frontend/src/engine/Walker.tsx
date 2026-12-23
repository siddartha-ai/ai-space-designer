import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Point, Scene } from './scene'
import { clear, EYE, placeIn, walkable, walkBy, type Place } from './walk'

/** Where the person pushes on the screen: right and forwards, each from -1 to 1 */
export interface Drive {
  x: number
  z: number
}
export interface Walk {
  /** The room to begin in. Change `n` to go there again. */
  start: { room: string; n: number }
  drive: { current: Drive }
  /** The person is in another room or on another floor */
  onRoom: (room: string) => void
  /** There is no space to stand in the room */
  onFull: () => void
}
const KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
}
const typing = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)

/* oxlint-disable react/immutability -- the camera belongs to three.js and is moved in place */
/** Walks the camera through the design at eye level. */
export function Walker({ scene, walk, stand }: { scene: Scene; walk: Walk; stand: { at: Point; to: Point } | null }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera,
    canvas = useThree((s) => s.gl.domElement),
    aspect = useThree((s) => s.size.width / s.size.height),
    invalidate = useThree((s) => s.invalidate)
  const world = useMemo(() => walkable(scene), [scene])
  const me = useRef<{ at: Place; eye: number; yaw: number; pitch: number; vx: number; vz: number } | null>(null),
    held = useRef(new Set<string>()),
    now = useRef({ scene, world, walk, stand })
  useEffect(() => {
    now.current = { scene, world, walk, stand }
  })
  // the design can change around the person, for example from the Ask tab
  useEffect(() => {
    const m = me.current
    if (!m || clear(world, [m.at.x, m.at.z], m.at.y)) return
    const at = placeIn(world, now.current.scene, m.at.room, [m.at.x, m.at.z])
    if (at) me.current = { ...m, at }
    invalidate()
  }, [world, invalidate])
  const { room, n } = walk.start
  useEffect(() => {
    const { scene: s, world: w, walk: k, stand: st } = now.current,
      at = placeIn(w, s, room, st?.at)
    if (!at) return k.onFull()
    const to = st?.to ?? [at.x, at.z - 1]
    me.current = { at, eye: at.y + EYE, yaw: Math.atan2(at.x - to[0], at.z - to[1]), pitch: -0.06, vx: 0, vz: 0 }
    invalidate()
  }, [room, n, invalidate])
  useEffect(() => {
    camera.near = 0.05
    camera.fov = aspect < 0.8 ? 78 : 66
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, aspect, invalidate])
  useEffect(() => {
    const keys = held.current
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return
      if (KEYS[e.code]) e.preventDefault()
      else if (!e.code.startsWith('Shift')) return
      keys.add(e.code)
      invalidate()
    }
    const up = (e: KeyboardEvent) => void keys.delete(e.code),
      drop = () => keys.clear(),
      wake = () => invalidate()
    const turn = (e: PointerEvent, by: number) => {
      if (!me.current) return
      me.current.yaw -= e.movementX * by
      me.current.pitch = Math.max(-1.35, Math.min(1.35, me.current.pitch - e.movementY * by))
      invalidate()
    }
    let pressed = 0
    const press = (e: PointerEvent) => {
      pressed = 0
      canvas.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) turn(e, 0.0022)
      else if (e.buttons || (e.pointerType === 'touch' && canvas.hasPointerCapture(e.pointerId))) {
        pressed += Math.hypot(e.movementX, e.movementY)
        // dragging pulls the room along
        turn(e, -0.0036)
      }
    }
    // a click without a drag gives the mouse to the view, until Escape
    const click = (e: MouseEvent) => {
      const mouse = !(e instanceof PointerEvent) || e.pointerType === 'mouse'
      if (pressed < 5 && mouse && document.pointerLockElement !== canvas)
        void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {})
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', drop)
    window.addEventListener('walk', wake)
    const touch = canvas.style.touchAction
    canvas.style.touchAction = 'none'
    canvas.addEventListener('pointerdown', press)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('click', click)
    return () => {
      keys.clear()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', drop)
      window.removeEventListener('walk', wake)
      canvas.style.touchAction = touch
      canvas.removeEventListener('pointerdown', press)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('click', click)
      if (document.pointerLockElement === canvas) document.exitPointerLock()
    }
  }, [canvas, invalidate])

  const turned = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), [])
  useFrame((_, dt) => {
    const m = me.current
    if (!m) return
    const t = Math.min(dt, 0.05),
      push = [walk.drive.current.x, walk.drive.current.z]
    for (const k of held.current)
      if (KEYS[k]) {
        push[0] += KEYS[k][0]
        push[1] += KEYS[k][1]
      }
    const long = Math.hypot(push[0], push[1]),
      fast = held.current.has('ShiftLeft') || held.current.has('ShiftRight'),
      speed = long ? ((fast ? 3 : 1.5) * Math.min(1, long)) / long : 0,
      [c, s] = [Math.cos(m.yaw), Math.sin(m.yaw)],
      soft = 1 - Math.exp(-t * 11)
    // forwards is -z when the yaw is 0
    m.vx += ((push[0] * c - push[1] * s) * speed - m.vx) * soft
    m.vz += ((-push[0] * s - push[1] * c) * speed - m.vz) * soft
    const moving = Math.hypot(m.vx, m.vz) > 0.01
    if (moving) {
      const was = m.at
      m.at = walkBy(world, was, m.vx * t, m.vz * t)
      if (m.at.room !== was.room) walk.onRoom(m.at.room)
    }
    // steps are climbed smoothly
    const eye = m.at.y + EYE
    m.eye += (eye - m.eye) * (1 - Math.exp(-t * 9))
    camera.position.set(m.at.x, m.eye, m.at.z)
    camera.quaternion.setFromEuler(turned.set(m.pitch, m.yaw, 0))
    if (moving || long || Math.abs(eye - m.eye) > 0.002) invalidate()
  })
  return null
}
