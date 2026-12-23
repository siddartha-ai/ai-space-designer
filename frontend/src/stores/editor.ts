import { create } from 'zustand'
import type { Category, Scene, Selection } from '../engine/scene'
import { api, messageOf, type Project } from '../lib/api'

export type SaveState = 'saved' | 'waiting' | 'saving' | 'failed'
interface Editor {
  project: Project | null
  scene: Scene | null
  /** Where an unfinished drag started, so that the whole drag is one step to undo */
  before: Scene | null
  past: Scene[]
  future: Scene[]
  selection: Selection | null
  level: number
  save: SaveState
  problem: string
  open: (p: Project) => void
  /** Changes the design. While dragging, pass live = true and call `commit` at the end. */
  change: (next: Scene | ((s: Scene) => Scene), live?: boolean) => void
  commit: () => void
  cancel: () => void
  undo: () => void
  redo: () => void
  select: (s: Selection | null) => void
  setLevel: (n: number) => void
  edit: (part: { name?: string; category?: Category }) => Promise<void>
  /** Saves now, and settles once everything is on the server. */
  flush: () => Promise<boolean>
}
const DELAY = 600,
  STEPS = 100
let timer: ReturnType<typeof setTimeout> | undefined
let queue: Promise<unknown> = Promise.resolve()

/** True when the picked thing is still part of the design. */
function exists(s: Scene, p: Selection | null) {
  if (!p) return false
  if (p.type === 'wall') return (s.rooms.find((r) => r.id === p.id)?.points.length ?? 0) > p.wall
  const list = { room: s.rooms, opening: s.openings, partition: s.partitions, stairs: s.stairs, object: s.objects }[
    p.type
  ]
  return (list as { id: string }[]).some((x) => x.id === p.id)
}

export const useEditor = create<Editor>()((set, get) => {
  const show = (scene: Scene) =>
    set((e) => ({
      scene,
      selection: exists(scene, e.selection) ? e.selection : null,
      level: Math.min(e.level, scene.levels.length - 1),
    }))
  const later = () => {
    set({ save: 'waiting' })
    clearTimeout(timer)
    timer = setTimeout(() => void write(), DELAY)
  }
  // one save at a time, always with the newest design, so an older one can never win
  const write = () => {
    clearTimeout(timer)
    const run = queue.then(async () => {
      const { project, scene, save } = get()
      if (!project || !scene || save === 'saved') return true
      set({ save: 'saving' })
      try {
        await api.updateProject(project.id, { scene })
        if (get().project?.id === project.id)
          set(get().scene === scene ? { save: 'saved', problem: '' } : { save: 'waiting' })
        return true
      } catch (e) {
        if (get().project?.id === project.id) set({ save: 'failed', problem: messageOf(e) })
        return false
      }
    })
    queue = run
    return run
  }
  return {
    project: null,
    scene: null,
    before: null,
    past: [],
    future: [],
    selection: null,
    level: 0,
    save: 'saved',
    problem: '',
    open: (project) =>
      set({
        project,
        scene: project.scene,
        before: null,
        past: [],
        future: [],
        selection: null,
        level: 0,
        save: 'saved',
        problem: '',
      }),
    change: (next, live = false) => {
      const { scene, before, past } = get()
      if (!scene) return
      const to = typeof next === 'function' ? next(scene) : next
      if (to === scene) return
      if (live) set({ before: before ?? scene })
      else set({ past: [...past, before ?? scene].slice(-STEPS), future: [], before: null })
      show(to)
      if (!live) later()
    },
    commit: () => {
      const { before, scene, past } = get()
      if (!before) return
      set({ before: null })
      if (before === scene) return
      set({ past: [...past, before].slice(-STEPS), future: [] })
      later()
    },
    cancel: () => {
      const { before } = get()
      if (before) {
        set({ before: null })
        show(before)
      }
    },
    undo: () => {
      get().commit()
      const { past, future, scene } = get()
      if (!scene || !past.length) return
      set({ past: past.slice(0, -1), future: [scene, ...future] })
      show(past.at(-1)!)
      later()
    },
    redo: () => {
      const { past, future, scene } = get()
      if (!scene || !future.length) return
      set({ past: [...past, scene], future: future.slice(1) })
      show(future[0])
      later()
    },
    select: (selection) => set({ selection }),
    setLevel: (level) => set({ level, selection: null }),
    edit: async (part) => {
      const { project } = get()
      if (!project) return
      await api.updateProject(project.id, part)
      set((e) => (e.project?.id === project.id ? { project: { ...e.project, ...part } } : {}))
    },
    flush: async () => {
      for (let i = 0; i < 5 && get().save !== 'saved'; i++) if (!(await write())) return false
      return get().save === 'saved'
    },
  }
})
