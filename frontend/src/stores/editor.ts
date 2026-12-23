import { create } from 'zustand'
import { same, takeOver } from '../engine/merge'
import type { Category, Scene, Selection } from '../engine/scene'
import { api, ApiError, messageOf, type Project } from '../lib/api'
import { findUnsaved, forgetUnsaved, keepUnsaved } from '../lib/unsaved'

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
  /** Who works here, and what the server has */
  user: string
  base: Scene | null
  /** Other people who have the project open now */
  others: string[]
  /** Something to tell the person once */
  news: string
  /** The design of somebody else that cannot be put together with this one. The person has to choose. */
  other: Project | null
  /** True when the project was deleted, or is not shared with this person any more */
  lost: boolean
  /** The next save replaces everything, so the design before it goes into the history */
  replaces: boolean
  open: (p: Project, user: string) => void
  /** Changes the design. While dragging, pass live = true and call `commit` at the end. */
  change: (next: Scene | ((s: Scene) => Scene), live?: boolean) => void
  commit: () => void
  cancel: () => void
  /** Goes to an older version. */
  replace: (scene: Scene) => void
  undo: () => void
  redo: () => void
  select: (s: Selection | null) => void
  setLevel: (n: number) => void
  edit: (part: { name?: string; category?: Category }) => Promise<void>
  /** Saves now, and settles once everything is on the server. */
  flush: () => Promise<boolean>
  /** Asks what other people did. */
  sync: () => Promise<void>
  choose: (which: 'mine' | 'theirs') => void
  /** Keeps unsaved changes in this browser. */
  keep: () => void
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
  /** Takes over what somebody else saved, underneath the changes made here. */
  const take = (theirs: Project): boolean => {
    const { project, scene, base, past, future } = get()
    if (!project || !scene || !base) return false
    const merge = takeOver(base, theirs.scene),
      r = scene === base ? { scene: theirs.scene, clashes: [] } : merge(scene)
    if (!r) {
      set({ other: theirs, save: 'failed', problem: 'Somebody else changed this project at the same time.' })
      get().keep()
      return false
    }
    // Undo must only take back what was done here, so the other changes go into every earlier step too.
    const steps = (list: Scene[]) => {
      const out: Scene[] = []
      for (const s of list) {
        const m = merge(s)
        if (!m) break
        out.push(m.scene)
      }
      return out
    }
    set({
      project: { ...project, ...theirs },
      base: theirs.scene,
      past: steps([...past].reverse()).reverse(),
      future: steps(future),
    })
    if (r.clashes.length)
      set({
        news: `You and somebody else both changed this: ${r.clashes.slice(0, 3).join(', ')}${r.clashes.length > 3 ? ' and more' : ''}. Your change was kept.`,
      })
    show(r.scene)
    return true
  }
  const still = (id: string) => get().project?.id === id
  // one save at a time, always with the newest design, so an older one can never win
  const write = () => {
    clearTimeout(timer)
    const run = queue.then(async () => {
      const { project, save, other } = get()
      if (!project || !get().scene || save === 'saved') return true
      if (other) return false
      const { id } = project
      set({ save: 'saving' })
      let theirs: Project | null = null
      try {
        for (let i = 0; i < 6; i++) {
          const { scene, project, replaces, user } = get(),
            sent = scene!
          try {
            const { name, category, revision, updated_at } = await api.updateProject(id, {
              scene: sent,
              revision: project!.revision,
              replace: replaces || undefined,
            })
            if (!still(id)) return true
            set((e) => ({
              project: { ...e.project!, name, category, revision, updated_at },
              base: sent,
              replaces: false,
            }))
            forgetUnsaved(user, id)
            set(get().scene === sent ? { save: 'saved', problem: '' } : { save: 'waiting' })
            return true
          } catch (e) {
            if (!(e instanceof ApiError) || !still(id)) throw e
            if (e.status === 422 && theirs) {
              // put together, the two do not make a building that works
              set({ other: theirs })
              throw e
            }
            if (e.status !== 409) throw e
            theirs = await api.project(id)
            // not under somebody's hand while they drag
            while (still(id) && get().before) await new Promise((ok) => setTimeout(ok, 100))
            if (!still(id) || !take(theirs)) return false
          }
        }
        throw new ApiError(409, 'Many people are changing this project right now. Try again in a moment.')
      } catch (e) {
        if (still(id)) {
          set({ save: 'failed', problem: messageOf(e) })
          get().keep()
          if (e instanceof ApiError && (e.status === 404 || e.status === 403)) void get().sync()
        }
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
    user: '',
    base: null,
    others: [],
    news: '',
    other: null,
    lost: false,
    replaces: false,
    open: (project, user) => {
      set({
        project,
        user,
        scene: project.scene,
        base: project.scene,
        others: [],
        news: '',
        other: null,
        lost: false,
        replaces: false,
        before: null,
        past: [],
        future: [],
        selection: null,
        level: 0,
        save: 'saved',
        problem: '',
      })
      const left = project.role === 'view' ? null : findUnsaved(user, project.id)
      if (!left || same(left.scene, project.scene)) return forgetUnsaved(user, project.id)
      set({
        project: { ...project, revision: left.revision },
        base: left.base,
        scene: left.scene,
        past: [left.base],
        news: 'Changes that were not saved last time are back.',
      })
      if (left.revision === project.revision || take(project)) later()
    },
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
    replace: (scene) => {
      set({ replaces: true })
      get().change(scene)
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
    sync: async () => {
      const { project, other } = get()
      if (!project || other) return
      const { id } = project
      try {
        const { project: theirs, others, role, name, category } = await api.sync(id, project.revision)
        if (!still(id)) return
        set((e) => ({ others, project: { ...e.project!, role, name, category } }))
        const now = get()
        // Not while saving or dragging: the next time is soon enough, and saving looks for itself.
        if (!theirs || theirs.revision <= now.project!.revision || now.save === 'saving' || now.before) return
        if (take(theirs) && get().scene !== get().base) later()
      } catch (e) {
        if (still(id) && e instanceof ApiError && e.status === 404) set({ lost: true })
      }
      if (still(id) && get().save === 'failed' && !get().other && !get().lost) void write()
    },
    choose: (which) => {
      const { other, project, scene } = get()
      if (!other || !project || !scene) return
      set({ project: { ...project, ...other }, base: other.scene, other: null, past: [], future: [], problem: '' })
      if (which === 'mine') {
        // their design is in the history
        set({ replaces: true })
        later()
      } else {
        set({ past: [scene], save: 'saved' })
        forgetUnsaved(get().user, project.id)
        show(other.scene)
      }
    },
    keep: () => {
      const { project, user, scene, base, save } = get()
      if (project && scene && base && save !== 'saved')
        keepUnsaved(user, project.id, { scene, base, revision: project.revision })
    },
  }
})
