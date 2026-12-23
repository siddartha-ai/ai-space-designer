import { describe, expect, test } from 'vitest'
import { PLAIN_BUDGET, type Budget } from './budget'
import { mergeBudget, takeOver } from './merge'
import * as plan from './plan'
import { rect } from './geometry'
import { PLAIN_LAMP, surface, type Scene } from './scene'
import { buildScene, starterScene } from './starters'

const base = starterScene('cafe'),
  room = base.rooms[0],
  [first, second] = base.objects
const floor = (s: Scene, material: 'terrazzo' | 'slate') => plan.editRoom(s, room.id, { floor: surface(material) })
const turn = (s: Scene, id: string, rotation: number) => plan.editObject(s, id, { rotation })
const get = (s: Scene, id: string) => s.objects.find((o) => o.id === id)
const without = (s: Scene, id: string): Scene => ({ ...s, objects: s.objects.filter((o) => o.id !== id) })

describe('two people at once', () => {
  test('different changes are both kept', () => {
    const mine = turn(base, first.id, 33),
      theirs = floor(turn(base, second.id, 77), 'terrazzo'),
      r = takeOver(base, theirs)(mine)!
    expect(get(r.scene, first.id)!.rotation).toBe(33)
    expect(get(r.scene, second.id)!.rotation).toBe(77)
    expect(r.scene.rooms[0].floor.material).toBe('terrazzo')
    expect(r.clashes).toEqual([])
  })
  test('different sides of one thing are both kept', () => {
    const r = takeOver(base, plan.editObject(base, first.id, { color: '#112233' }))(turn(base, first.id, 33))!
    expect(get(r.scene, first.id)).toMatchObject({ rotation: 33, color: '#112233' })
    expect(r.clashes).toEqual([])
  })
  test('mine wins when both changed the same, and it is told', () => {
    const r = takeOver(base, floor(base, 'terrazzo'))(floor(base, 'slate'))!
    expect(r.scene.rooms[0].floor.material).toBe('slate')
    expect(r.clashes).toEqual([room.name])
  })
  test('the same change twice is no clash', () => {
    expect(takeOver(base, floor(base, 'terrazzo'))(floor(base, 'terrazzo'))!.clashes).toEqual([])
  })
  test('a place is one thing: never the x of one and the z of the other', () => {
    const at = (x: number, z: number): Scene => ({
      ...base,
      objects: base.objects.map((o) => (o.id === first.id ? { ...o, x, z } : o)),
    })
    const r = takeOver(base, at(first.x, first.z + 0.2))(at(first.x + 0.1, first.z))!
    expect(get(r.scene, first.id)).toMatchObject({ x: first.x + 0.1, z: first.z })
    expect(r.clashes).toHaveLength(1)
  })
  test('new things of both are there', () => {
    const [mine, a] = plan.addObject(base, 'plainrug', room.id),
      [theirs, b] = plan.addObject(base, 'plainrug', room.id),
      s = takeOver(base, theirs)(mine)!.scene
    expect(get(s, a) && get(s, b)).toBeTruthy()
    expect(s.objects).toHaveLength(base.objects.length + 2)
  })
  test('removed things go, unless the other one worked on them', () => {
    expect(get(takeOver(base, without(base, first.id))(base)!.scene, first.id)).toBeUndefined()
    expect(get(takeOver(base, base)(without(base, first.id))!.scene, first.id)).toBeUndefined()
    expect(get(takeOver(base, without(base, first.id))(turn(base, first.id, 9))!.scene, first.id)!.rotation).toBe(9)
    expect(get(takeOver(base, turn(base, first.id, 9))(without(base, first.id))!.scene, first.id)!.rotation).toBe(9)
  })
  test('what the server writes out is not a change', () => {
    const full: Scene = {
      ...base,
      lighting: { sun: 1, ambient: 1, turn: null, height: null, ...base.lighting },
      objects: base.objects.map((o) => ({ ...o, scale: [1, 1, 1] as [number, number, number], rough: null, polish: 0, lamp: null, locked: false })), // prettier-ignore
      rooms: base.rooms.map((r) => ({ ...r, own_walls: {}, floor: { ...r.floor, rough: null, polish: 0, scale: 1 } })),
    }
    expect(takeOver(base, full)(floor(base, 'slate'))!.clashes).toEqual([])
    const lit = plan.editObject(base, first.id, { lamp: PLAIN_LAMP })
    expect(takeOver(base, full)(lit)!.clashes).toEqual([])
  })
})

describe('the building', () => {
  const house = buildScene({
    category: 'home',
    units: 'm',
    length: 9,
    width: 7,
    height: 2.8,
    rooms: 4,
    floors: 2,
  }).scene!
  const top = house.rooms.find((r) => r.level === 1)!,
    ground = house.rooms.find((r) => r.level === 0 && house.objects.some((o) => o.room_id === r.id))!,
    chair = house.objects.find((o) => o.room_id === ground.id)!

  test('a removed room comes back when the other one worked in it', () => {
    const mine = plan.removeRooms(house, [ground.id]),
      same = takeOver(house, house)(mine)!.scene,
      kept = takeOver(house, turn(house, chair.id, 5))(mine)!.scene
    expect(same.rooms.some((r) => r.id === ground.id)).toBe(false)
    expect(kept.rooms.some((r) => r.id === ground.id)).toBe(true)
    expect(get(kept, chair.id)!.rotation).toBe(5)
  })
  test('nothing is left without a room or a wall', () => {
    const theirs = plan.removeRooms(house, [ground.id]),
      { scene } = takeOver(house, theirs)(plan.editRoom(house, top.id, { name: 'Attic' }))!
    const rooms = new Set(scene.rooms.map((r) => r.id))
    expect(scene.objects.every((o) => rooms.has(o.room_id))).toBe(true)
    expect(scene.openings.every((o) => rooms.has(o.host) || scene.partitions.some((p) => p.id === o.host))).toBe(true)
    expect(scene.rooms.find((r) => r.id === top.id)!.name).toBe('Attic')
  })
  test('furniture stays inside a room that the other one made smaller', () => {
    const [s, id] = plan.addObject(house, 'plainrug', ground.id),
      far = plan.moveObject(s, id, ground.x + 9, ground.z, true),
      small = plan.editRoom(house, ground.id, { points: rect(2, 2) }),
      { scene } = takeOver(house, small)(far)!
    expect(plan.fitsIn(rect(2, 2), get(scene, id)!)).toBe(true)
  })
  test('a removed floor and a changed room above need a person to choose', () => {
    const fewer = plan.removeLevel(house, 0)
    expect(takeOver(house, fewer)(plan.editRoom(house, top.id, { name: 'Attic' }))).toBeNull()
    expect(takeOver(house, fewer)(house)!.scene.levels).toHaveLength(1)
    expect(takeOver(house, plan.addLevel(house))(plan.addLevel(house))).toBeNull()
  })
  test('large designs are quick', () => {
    const big: Scene = {
      ...house,
      objects: Array.from({ length: 1500 }, (_, i) => ({ ...chair, id: `n${i}` })),
    }
    const theirs = structuredClone(turn(big, 'n3', 8)),
      start = performance.now(),
      merge = takeOver(big, theirs)
    for (let i = 0; i < 10; i++) merge(turn(big, 'n9', i))
    expect(performance.now() - start).toBeLessThan(1500)
  })
})

test('prices of two people go together', () => {
  const extra = (id: string, name: string) => ({ id, name, quantity: 1, price: null })
  const start: Budget = {
    ...PLAIN_BUDGET,
    lines: { a: { price: 1 } },
    extras: [extra('x', 'Delivery'), extra('y', 'Tax')],
  }
  const mine: Budget = {
      ...start,
      lines: { a: { price: 1, quantity: 4 }, b: { price: 5 } },
      extras: [extra('x', 'Van')],
    },
    theirs: Budget = { ...start, limit: 900, lines: { a: { price: 2 } }, extras: [...start.extras, extra('z', 'Lift')] }
  const r = mergeBudget(start, mine, theirs)
  expect(r.limit).toBe(900)
  expect(r.lines).toEqual({ a: { price: 2, quantity: 4 }, b: { price: 5, quantity: null } })
  expect(r.extras.map((x) => x.name)).toEqual(['Van', 'Lift'])
})
