import { describe, expect, it } from 'vitest'
import { LIBRARY, samples, surfaceOf } from './library'
import { bulbsOf, glow, isOn, liveLamps } from './lamps'
import { KINDS, type Scene, type SceneObject } from './scene'
import { blueBedroom } from './showrooms'

const lamp = (more: Partial<SceneObject>): SceneObject => ({
  id: 'l',
  kind: 'downspot',
  room_id: 'room-1',
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  color: null,
  ...more,
})
const withLamps = (preset: Scene['lighting']['preset'], ...objects: SceneObject[]): Scene => ({
  ...blueBedroom(),
  lighting: { preset },
  objects,
})

describe('lamps', () => {
  it('are on in the evening unless a person decides otherwise', () => {
    const auto = lamp({}),
      on = lamp({ lamp: { on: true, level: 1, kelvin: 2900 } }),
      off = lamp({ lamp: { on: false, level: 1, kelvin: 2900 } })
    const day = withLamps('day'),
      night = withLamps('night')
    expect([auto, on, off].map((o) => isOn(day, o))).toEqual([false, true, false])
    expect([auto, on, off].map((o) => isOn(night, o))).toEqual([true, true, false])
    expect(bulbsOf(withLamps('night', off))).toEqual([])
  })
  it('hang from the ceiling and point where they are turned', () => {
    const [b] = bulbsOf(withLamps('evening', lamp({ x: 0.5 })))
    expect(b.at[0]).toBeCloseTo(0.5)
    expect(b.at[1]).toBeCloseTo(blueBedroom().rooms[0].height - 0.045)
    // the spots of a track shine at the wall behind it, and turn with it
    const aim = (rotation: number) => bulbsOf(withLamps('evening', lamp({ kind: 'tracklight', rotation })))[0].to
    expect(aim(0)[2]).toBeLessThan(0)
    expect(aim(90)[0]).toBeLessThan(0)
    expect(aim(90)[2]).toBeCloseTo(0)
  })
  it('get stronger with brightness, and strips also with length', () => {
    const power = (o: Partial<SceneObject>) => bulbsOf(withLamps('evening', lamp(o)))[0].power
    expect(power({ lamp: { on: null, level: 2, kelvin: 2900 } })).toBeCloseTo(2 * power({}))
    expect(power({ kind: 'ledstrip', scale: [3, 1, 1] })).toBeCloseTo(3 * power({ kind: 'ledstrip' }))
  })
  it('become one light each in the live view, up to a limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => lamp({ id: `l${i}`, kind: 'tracklight' })),
      rooms = new Set(['room-1'])
    expect(liveLamps(withLamps('evening', many[0]), rooms, 8)).toHaveLength(1)
    expect(liveLamps(withLamps('evening', ...many), rooms, 8)).toHaveLength(8)
    expect(liveLamps(withLamps('day', ...many), rooms, 8)).toHaveLength(0)
  })
  it('look warmer at a lower colour temperature', () => {
    const blue = (k: number) => parseInt(glow(k).slice(5), 16)
    expect(blue(2200)).toBeLessThan(blue(4000))
    expect(blue(4000)).toBeLessThan(blue(6500))
  })
  it('exist for every lamp in the library', () => {
    for (const [kind, k] of Object.entries(KINDS))
      if (k.group === 'Lighting')
        expect(bulbsOf(withLamps('evening', lamp({ kind: kind as SceneObject['kind'] }))), kind).not.toEqual([])
  })
})

describe('finishes', () => {
  it('have names of their own and can be used somewhere', () => {
    expect(new Set(LIBRARY.map((s) => s.name)).size).toBe(LIBRARY.length)
    const all = new Set((['floor', 'wall', 'ceiling'] as const).flatMap((p) => samples(p)))
    expect(all.size).toBe(LIBRARY.length)
  })
  it('are found by any word and only where they fit', () => {
    expect(samples('floor', '', 'black marble').map((s) => s.name)).toEqual(['Black marble'])
    expect(samples('floor', '', 'wallpaper')).toEqual([])
    expect(surfaceOf(samples('floor', '', 'polished white')[0])).toMatchObject({ material: 'marble', polish: 0.8 })
  })
})
