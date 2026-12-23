import { create } from 'zustand'
import { carryOutAll, risky, type Command } from '../engine/commands'
import type { Scene } from '../engine/scene'
import { ApiError, messageOf } from '../lib/api'
import { askFor, findMind, type Mind, type Said } from '../lib/assistant'
import { useEditor } from './editor'

/** The changes from one answer, and what they did, so that they can be taken back together or one by one. */
export interface Edit {
  commands: Command[]
  texts: string[]
  /** Numbers of commands that did not fit or were switched off */
  skipped: number[]
  off: number[]
  before: Scene
  after: Scene
  /** Waits for a yes, because something would be removed, replaced or resized */
  state: 'asking' | 'done' | 'refused'
}
export interface Line extends Said {
  id: number
  /** Who answered */
  mind?: Mind
  failed?: boolean
  ideas?: string[]
  edit?: Edit
}
interface Chat {
  project: string
  lines: Line[]
  mind: Mind | null
  busy: boolean
  open: (project: string) => void
  send: (message: string, room?: string) => Promise<void>
  stop: () => void
  /** Yes or no to changes that remove something */
  decide: (id: number, yes: boolean) => void
  /** Switches one change of an answer off or on again */
  toggle: (id: number, n: number) => void
  /** Takes back all changes of an answer, or puts them back */
  flip: (id: number) => void
}
let n = 0,
  running: AbortController | null = null

export const useChat = create<Chat>()((set, get) => {
  const say = (line: Omit<Line, 'id'>) => set((c) => ({ lines: [...c.lines, { ...line, id: ++n }] }))
  const patch = (id: number, edit: Partial<Edit>) =>
    set((c) => ({ lines: c.lines.map((l) => (l.id === id && l.edit ? { ...l, edit: { ...l.edit, ...edit } } : l)) }))
  const editOf = (id: number) => get().lines.find((l) => l.id === id)?.edit
  /** Goes to a design as one step. Going back to the last one is an undo, so that Redo still works. */
  const go = (to: Scene) => {
    const e = useEditor.getState()
    if (e.past.at(-1) === to) e.undo()
    else if (e.future[0] === to) e.redo()
    else e.change(to)
  }
  return {
    project: '',
    lines: [],
    mind: null,
    busy: false,
    open: (project) => {
      if (project !== get().project) {
        running?.abort()
        set({ project, lines: [], busy: false })
      }
      if (!get().mind) void findMind().then((mind) => set({ mind }))
    },
    send: async (message, room) => {
      const text = message.trim().slice(0, 2000),
        { scene, selection: picked, commit } = useEditor.getState(),
        { project, busy } = get()
      if (!text || !scene || busy) return
      commit()
      const history = get()
        .lines.filter((l) => !l.failed)
        .map(({ by, text }) => ({ by, text }))
      say({ by: 'person', text })
      set({ busy: true })
      const ctl = (running = new AbortController())
      try {
        const { answer, mind } = await askFor(
          get().mind ?? (await findMind()),
          { project, message: text, history, scene, room, picked },
          ctl.signal,
        )
        if (ctl.signal.aborted) return
        set({ mind })
        // the design may have changed while the AI was thinking: the changes go on top of it as it is now
        const now = useEditor.getState().scene!,
          { commands } = answer,
          { scene: after, skipped, texts } = carryOutAll(now, commands),
          waits = commands.some(risky)
        const works = skipped.length < commands.length && after !== now
        say({
          by: 'assistant',
          text: answer.question ?? answer.reply,
          mind,
          ideas: answer.ideas,
          edit: works
            ? { commands, texts, skipped, off: [], before: now, after, state: waits ? 'asking' : 'done' }
            : undefined,
        })
        if (works && !waits) go(after)
      } catch (e) {
        if (!ctl.signal.aborted)
          say({ by: 'assistant', text: e instanceof ApiError ? e.message : messageOf(e), failed: true })
      } finally {
        if (running === ctl) set({ busy: false })
      }
    },
    stop: () => {
      running?.abort()
      set({ busy: false })
    },
    decide: (id, yes) => {
      const e = editOf(id)
      if (e?.state !== 'asking') return
      if (!yes) return patch(id, { state: 'refused' })
      const now = useEditor.getState().scene!,
        { scene: after, skipped, texts } = carryOutAll(now, e.commands)
      patch(id, { state: 'done', before: now, after, skipped, texts })
      go(after)
    },
    toggle: (id, i) => {
      const e = editOf(id)
      if (!e || useEditor.getState().scene !== e.after) return
      const off = e.off.includes(i) ? e.off.filter((x) => x !== i) : [...e.off, i]
      const after = carryOutAll(
        e.before,
        e.commands.filter((_, k) => !off.includes(k)),
      ).scene
      patch(id, { off, after })
      useEditor.getState().change(after)
    },
    flip: (id) => {
      const e = editOf(id),
        now = useEditor.getState().scene
      if (!e || (now !== e.after && now !== e.before)) return
      go(now === e.after ? e.before : e.after)
    },
  }
})
