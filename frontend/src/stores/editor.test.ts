import { beforeEach, expect, test, vi } from 'vitest'
import * as plan from '../engine/plan'
import type { Scene } from '../engine/scene'
import { starterScene } from '../engine/starters'
import { api, ApiError, type Project } from '../lib/api'
import { useEditor } from './editor'

const start = plan.addLevel(starterScene('home')),
  room = start.rooms[0]
// what the server holds
let kept: Project
const update = vi.spyOn(api, 'updateProject').mockImplementation(async (_, b) => {
  if (b.revision !== kept.revision) throw new ApiError(409, 'changed')
  return (kept = { ...kept, scene: structuredClone(b.scene!), revision: kept.revision + 1 })
})
vi.spyOn(api, 'project').mockImplementation(async () => structuredClone(kept))
const e = useEditor.getState
const rename = (s: Scene, name: string) => plan.editRoom(s, room.id, { name })
const theyDo = (scene: Scene) => (kept = { ...kept, scene, revision: kept.revision + 1 })

beforeEach(() => {
  kept = { id: 'p', name: 'P', category: 'home', scene: start, revision: 1, role: 'owner', owner: 'Ana', created_at: '', updated_at: '' } // prettier-ignore
  update.mockClear()
  e().open(structuredClone(kept), 'ana')
})

test('a save on top of somebody else’s change keeps both, and undo keeps theirs', async () => {
  theyDo({ ...start, lighting: { preset: 'night' } })
  e().change((s) => rename(s, 'Mine'))
  expect(await e().flush()).toBe(true)
  expect(kept.scene.rooms[0].name).toBe('Mine')
  expect(kept.scene.lighting.preset).toBe('night')
  e().undo()
  expect(e().scene!.rooms[0].name).toBe(room.name)
  expect(e().scene!.lighting.preset).toBe('night')
  await e().flush()
  e().redo()
  expect(e().scene!.rooms[0].name).toBe('Mine')
  await e().flush()
})
test('the same thing changed twice is told', async () => {
  theyDo(rename(start, 'Theirs'))
  e().change((s) => rename(s, 'Mine'))
  await e().flush()
  expect(kept.scene.rooms[0].name).toBe('Mine')
  expect(e().news).toContain('Your change was kept')
})
test.each(['mine', 'theirs'] as const)('two buildings that do not go together: %s', async (which) => {
  theyDo(plan.addLevel(start))
  e().change((s) => rename(plan.addLevel(plan.addLevel(s)), 'Mine'))
  expect(await e().flush()).toBe(false)
  expect(e().other).toBeTruthy()
  const before = kept.scene
  e().choose(which)
  expect(await e().flush()).toBe(true)
  expect(e().scene!.levels).toHaveLength(which === 'mine' ? 4 : 3)
  if (which === 'mine') expect(update).toHaveBeenLastCalledWith('p', expect.objectContaining({ replace: true }))
  else {
    expect(kept.scene).toBe(before)
    e().undo()
    expect(e().scene!.levels).toHaveLength(4)
    await e().flush()
  }
})
