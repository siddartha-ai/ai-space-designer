import { expect, test } from 'vitest'
import { CATALOG } from './catalog'
import { carryOutAll, describe as inWords, faultIn, readAnswer, risky, type Command } from './commands'
import { problems } from './geometry'
import { readRequest } from './reader'
import { KINDS, type Scene } from './scene'
import { SHOWROOMS } from './showrooms'
import { buildScene, starterScene } from './starters'

const ask = (message: string, scene: Scene, more = {}) => {
  const a = readRequest({ message, scene, room: scene.rooms[0].id, ...more })
  for (const c of a.commands) expect(faultIn(c, scene), JSON.stringify(c)).toBeNull()
  return a
}
const after = (message: string, scene: Scene, more = {}) => carryOutAll(scene, ask(message, scene, more).commands).scene
const cafe = () => starterScene('cafe'),
  room = () => starterScene('room')

test('the server has the same catalogue as the editor', async () => {
  // after a change to the furniture or finishes: npx vitest run -u
  await expect(JSON.stringify(CATALOG, null, 1) + '\n').toMatchFileSnapshot(
    '../../../backend/app/assistant/catalog.json',
  )
})

test('floors, walls and ceilings are read from plain words', () => {
  const s = room()
  expect(after('Change the floor to white marble', s).rooms[0].floor.material).toBe('marble')
  expect(after('i want marble tiles', s).rooms[0].floor.material).toBe('marble')
  const both = after('Make the walls beige and the ceiling wood', s).rooms[0]
  expect(both.walls).toMatchObject({ material: 'paint', color: '#dfcfb8' })
  expect(both.ceiling.material).toMatch(/wood|panel/)
  expect(both.floor).toEqual(s.rooms[0].floor)
  expect(after('black hexagon floor', s).rooms[0].floor).toMatchObject({ material: 'hexagon', color: '#333233' })
  expect(after('put oak panels on the walls', s).rooms[0].walls.material).toBe('oakpanel')
  expect(after('dark green walls', s).rooms[0].walls.color).toBe('#2f4a3f')
  expect(after('make the floor shiny', s).rooms[0].floor).toMatchObject({
    material: s.rooms[0].floor.material,
    polish: 0.7,
  })
  const pair = after('make the walls and the ceiling cream', s).rooms[0]
  expect([pair.walls.color, pair.ceiling.color]).toEqual(['#f1e6d2', '#f1e6d2'])
  expect(after('black and white checkerboard floor', s).rooms[0].floor.material).toBe('checker')
  expect(after('white brick walls', s).rooms[0].walls).toMatchObject({ material: 'brick', color: '#ebe6de' })
})

test('one message can hold several requests', () => {
  const s = room(),
    a = ask('Change flooring to marble, make walls beige, add wooden furniture and warm lighting.', s),
    { scene, skipped } = carryOutAll(s, a.commands)
  expect(skipped).toEqual([])
  expect(new Set(a.commands.map((c) => c.op))).toEqual(new Set(['finish', 'add', 'change', 'trim', 'light']))
  expect(scene.rooms[0].floor.material).toBe('marble')
  expect(scene.objects.length).toBeGreaterThan(s.objects.length)
  expect(scene.lighting.preset).toBe('golden')
  expect(problems(scene)).toEqual(problems(s))
  // the design it started from is untouched
  expect(s).toEqual({ ...room(), objects: s.objects, openings: s.openings, rooms: s.rooms })
})

test('furniture: add, count, colour, replace and remove', () => {
  const s = cafe()
  const more = after('add two plants and a floor lamp', s)
  expect(more.objects.filter((o) => o.kind === 'plant').length).toBe(
    s.objects.filter((o) => o.kind === 'plant').length + 2,
  )
  expect(more.objects.some((o) => KINDS[o.kind].name.includes('floor lamp'))).toBe(true)
  expect(after('put 4 chairs', s).objects.length).toBe(s.objects.length + 4)
  expect(ask('put 4 chairs', s).commands[0]).toMatchObject({ kind: expect.stringContaining('chair'), count: 4 })
  expect(after('add a painting', s).objects.length).toBe(s.objects.length + 1)
  const r = room(),
    bed = r.objects.find((o) => KINDS[o.kind].group === 'Beds' && KINDS[o.kind].d > 1.9)!
  const gone = ask('remove the bed', r)
  expect(gone.commands).toEqual([{ op: 'remove', objects: [bed.id] }])
  expect(risky(gone.commands[0])).toBe(true)
  const other = after('replace the bed with a velvet bed', r).objects.find((o) => o.id === bed.id)!
  expect(other.kind).toBe('velvetbed')
  expect(after('make the bed bigger', r).objects.find((o) => o.id === bed.id)!.scale![0]).toBeCloseTo(1.2, 1)
  expect(after('add curtains', r).objects.filter((o) => o.kind === 'curtain')).toHaveLength(2)
  const sofa = carryOutAll(r, [{ op: 'add', kind: 'armchair', room: r.rooms[0].id }]).scene,
    it = sofa.objects.at(-1)!
  const blue = after('make it blue', sofa, { picked: { type: 'object', id: it.id } })
  expect(blue.objects.at(-1)!.color).toBe('#5f7f9e')
})

test('light and styles', () => {
  const s = room()
  expect(after('show it at night', s).lighting.preset).toBe('night')
  expect(after('make it brighter', s).lighting.ambient).toBe(1.4)
  for (const style of ['luxurious', 'minimalist', 'cosy', 'industrial', 'scandinavian', 'modern'])
    for (const from of [room(), cafe(), SHOWROOMS.oak(), SHOWROOMS.blue()]) {
      const { scene, skipped } = carryOutAll(from, ask(`make this room ${style}`, from).commands)
      expect(skipped).toEqual([])
      expect(problems(scene).length).toBeLessThanOrEqual(problems(from).length)
      if (from.rooms[0].trim?.beam) expect(scene.rooms[0].trim!.beam!.color).not.toBe(from.rooms[0].trim.beam.color)
      expect(scene.rooms[0].floor).not.toEqual(from.rooms[0].floor)
    }
})

test('it asks when a request is open, and says what it did not understand', () => {
  const s = room()
  expect(ask('change the floor', s).question).toContain('floor')
  expect(ask('what is the meaning of life', s).commands).toEqual([])
  expect(ask('make the walls sage and juggle seven oranges', s).reply).toContain('juggle')
})

test('rooms can be named, or all of them', () => {
  const s = buildScene({
    category: 'hotel',
    units: 'm',
    length: 20,
    width: 12,
    height: 2.8,
    rooms: 4,
    floors: 1,
  }).scene!
  const last = s.rooms.at(-1)!
  const one = after(`oak herringbone floor in ${last.name}`, s)
  expect(one.rooms.at(-1)!.floor.material).toBe('herringbone')
  expect(one.rooms[0].floor).toEqual(s.rooms[0].floor)
  expect(after('white marble floor in every room', s).rooms.every((r) => r.floor.material === 'marble')).toBe(true)
})

test('commands that do not fit the design are refused', () => {
  const s = room(),
    r = s.rooms[0].id,
    o = s.objects[0]
  const bad: unknown[] = [
    { op: 'run', code: 'alert(1)' },
    { op: 'finish', rooms: [r], part: 'floor' },
    { op: 'finish', rooms: ['nowhere'], part: 'floor', color: '#ffffff' },
    { op: 'finish', rooms: [r], part: 'floor', sample: 'Lava' },
    { op: 'finish', rooms: [r], part: 'floor', sample: 'Blue stripes' },
    { op: 'finish', rooms: [r], part: 'wall', color: '#ffffff' },
    { op: 'finish', rooms: [r], part: 'wall', wall: 9, color: '#ffffff' },
    { op: 'finish', rooms: [r], part: 'floor', color: 'red' },
    { op: 'add', kind: 'constructor', room: r },
    { op: 'add', kind: 'plant', room: r, count: 900 },
    { op: 'add', kind: 'plant', room: r, x: 1 },
    { op: 'move', object: 'nothing', x: 0, z: 0 },
    { op: 'light', preset: 'disco' },
    { op: 'resize', room: r, length: 5000 },
    { op: 'remove', objects: [] },
    { op: 'remove', objects: [o.id], sql: 'drop table' },
    null,
    'remove',
  ]
  for (const c of bad) expect(faultIn(c, s), JSON.stringify(c)).toBeTypeOf('string')
  const locked = { ...s, objects: s.objects.map((x) => ({ ...x, locked: true })) }
  expect(faultIn({ op: 'remove', objects: [o.id] }, locked)).toContain('locked')
  expect(() => readAnswer({ reply: 'x', commands: [bad[0]] }, s)).toThrow('commands.0')
  expect(readAnswer({ reply: 'Hi', commands: [{ op: 'light', preset: 'night', sun: null }] }, s).commands).toEqual([
    { op: 'light', preset: 'night' },
  ])
})

test('every kind of command is carried out and can be said in words', () => {
  const s = SHOWROOMS.oak(),
    r = s.rooms[0].id,
    [o] = s.objects
  const lamp = s.objects.find((x) => x.kind === 'brassglobe')!
  const list: Command[] = [
    { op: 'finish', rooms: [r], part: 'wall', wall: 0, sample: 'Navy' },
    { op: 'add', kind: 'plant', room: r, x: 1, z: 1 },
    { op: 'move', object: o.id, rotation: 10 },
    { op: 'change', objects: [lamp.id], lamp_kelvin: 4000 },
    { op: 'light', sun: 0.5 },
    { op: 'trim', rooms: [r], cove: false },
    { op: 'resize', room: r, height: 3.4 },
    { op: 'remove', objects: [o.id] },
    // its object is gone by now
    { op: 'move', object: o.id, rotation: 20 },
  ]
  const { scene, skipped, texts } = carryOutAll(s, list)
  expect(skipped).toEqual([8])
  expect(texts).toHaveLength(9)
  expect(scene.rooms[0].own_walls![0].color).toBe('#2c3a55')
  expect(scene.rooms[0]).toMatchObject({ height: 3.4, trim: { cove: false } })
  expect(scene.lighting.sun).toBe(0.5)
  expect(scene.objects.find((x) => x.id === lamp.id)!.lamp!.kelvin).toBe(4000)
  expect(scene.objects.some((x) => x.id === o.id)).toBe(false)
  expect(inWords(list[0], s)).toBe('One wall: navy')
})
