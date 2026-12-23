import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Stage } from './exportScene'
import { inside, worldPoints } from './geometry'
import { SHOWROOMS } from './showrooms'
import { cameraOf, lens, setupFor, shotFrom, shotOf, type CameraName } from './shoot'
import { exposureOf, temperature } from './trace'

const scene = SHOWROOMS.oak(),
  room = scene.rooms[0]
const stageAt = (name: Exclude<CameraName, 'now'>, turn = 0) => {
  const shot = shotOf(scene, room, name, 16 / 9, turn),
    camera = new THREE.PerspectiveCamera(shot.fov)
  camera.position.set(...shot.at)
  camera.lookAt(...shot.to)
  camera.updateMatrixWorld()
  return { shot, stage: { scene: new THREE.Scene(), camera } as unknown as Stage }
}

describe('camera', () => {
  it('stands inside the room at eye level for every indoor view, from every corner', () => {
    for (const name of ['corner', 'wide', 'front', 'detail'] as const)
      for (let turn = 0; turn < 4; turn++) {
        const { at } = shotOf(scene, room, name, 1.5, turn)
        expect(inside([at[0], at[2]], worldPoints(room))).toBe(true)
        expect(at[1]).toBeGreaterThan(1)
        expect(at[1]).toBeLessThan(1.6)
      }
  })
  it('moves to another corner', () => {
    expect(shotOf(scene, room, 'corner', 1.5, 1).at).not.toEqual(shotOf(scene, room, 'corner', 1.5).at)
    expect(shotOf(scene, room, 'isometric', 1.5, 1).at).not.toEqual(shotOf(scene, room, 'isometric', 1.5).at)
  })
  it('fits the room in views without perspective, whatever the shape of the picture', () => {
    const w = Math.max(...room.points.map((p) => p[0])) - Math.min(...room.points.map((p) => p[0]))
    for (const aspect of [16 / 9, 1, 0.8])
      expect(shotOf(scene, room, 'top', aspect).height! * aspect).toBeGreaterThan(w)
  })
  it('knows lenses', () => {
    expect(lens(24)).toBeCloseTo(53.1, 1)
    expect(lens(50)).toBeLessThan(lens(24))
  })
  it('can be read back from a live view', () => {
    const { shot, stage } = stageAt('corner'),
      again = shotFrom(stage)
    expect(again.at.map((v) => +v.toFixed(2))).toEqual(shot.at.map((v) => +v.toFixed(2)))
    expect(again.fov).toBeCloseTo(shot.fov)
    expect(cameraOf(null, stage).matrix).toHaveLength(16)
  })
})

describe('light', () => {
  it('lets the sun in through the window by day and switches the lamps on in the evening', () => {
    const { stage } = stageAt('corner'),
      day = setupFor(scene, stage, { light: 'morning' }),
      night = setupFor(scene, stage, { light: 'evening' })
    const out = day.light.windows[0].in.map((v) => -v),
      from = day.light.sun!.from
    expect(from[0] * out[0] + from[2] * out[2]).toBeGreaterThan(0.3)
    expect(from[1]).toBeGreaterThan(0)
    expect(day.light.strips).toHaveLength(0)
    expect(night.light.sun).toBeNull()
    expect(night.light.strips).toHaveLength(4)
    expect(night.light.spots.length).toBeGreaterThan(0)
  })
  it('puts a studio floor under a room that is seen from outside, and none inside', () => {
    expect(setupFor(scene, stageAt('isometric').stage, { light: 'soft', height: 6 }).backdrop).toBeDefined()
    expect(setupFor(scene, stageAt('corner').stage, { light: 'soft' }).backdrop).toBeUndefined()
  })
  it('makes the picture warmer or cooler', () => {
    const { stage } = stageAt('corner'),
      white = (warmth: number) => setupFor(scene, stage, { light: 'golden', warmth }).light.white
    expect(white(1)).toBeGreaterThan(white(0))
    expect(white(-1)).toBeLessThan(white(0))
  })
  it('has warm lamps and cool skies', () => {
    const [r, , b] = temperature(2700),
      [r2, , b2] = temperature(10000)
    expect(r).toBeGreaterThan(b)
    expect(b2).toBeGreaterThan(r2)
  })
  it('meters dark pictures brighter', () => {
    const grey = (v: number) => new Float32Array(400).fill(v)
    expect(exposureOf(grey(0.23))).toBeCloseTo(1, 2)
    expect(exposureOf(grey(0.05))).toBeGreaterThan(4)
  })
})
