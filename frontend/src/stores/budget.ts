import { create } from 'zustand'
import { PLAIN_BUDGET, type Budget } from '../engine/budget'
import { mergeBudget } from '../engine/merge'
import { api, ApiError, messageOf } from '../lib/api'
import type { SaveState } from './editor'

interface Store {
  id: string
  /** null until it has arrived */
  budget: Budget | null
  /** What the server has, and its revision */
  base: Budget | null
  revision: number
  save: SaveState
  problem: string
  load: (id: string) => Promise<void>
  change: (part: Partial<Budget>) => void
  flush: () => Promise<void>
}
let timer: ReturnType<typeof setTimeout> | undefined,
  queue: Promise<unknown> = Promise.resolve()

/** The prices and assumptions of the open project. They are saved apart from the design, and by themselves. */
export const useBudget = create<Store>()((set, get) => ({
  id: '',
  budget: null,
  base: null,
  revision: 1,
  save: 'saved',
  problem: '',
  load: async (id) => {
    await get().flush()
    if (get().id !== id) set({ id, budget: null, save: 'saved', problem: '' })
    if (get().save !== 'saved') return
    try {
      const page = await api.budget(id),
        budget = { ...PLAIN_BUDGET, ...page.budget }
      // somebody else may have changed it, but what is typed here meanwhile stays
      if (get().id === id && get().save === 'saved') set({ budget, base: budget, revision: page.revision, problem: '' })
    } catch (e) {
      if (get().id === id) set({ problem: messageOf(e) })
    }
  },
  change: (part) => {
    const { budget } = get()
    if (!budget) return
    set({ budget: { ...budget, ...part }, save: 'waiting' })
    clearTimeout(timer)
    timer = setTimeout(() => void get().flush(), 600)
  },
  flush: () => {
    clearTimeout(timer)
    const run = queue.then(async () => {
      const { id, save } = get()
      if (!get().budget || save === 'saved') return
      set({ save: 'saving' })
      try {
        for (let i = 0; ; i++) {
          const { budget, base, revision } = get(),
            sent = budget!
          // a name may be empty for a moment while it is typed
          const extras = sent.extras.map((x) => ({ ...x, name: x.name.trim() || 'Other cost' }))
          try {
            const page = await api.saveBudget(id, { budget: { ...sent, extras }, revision })
            if (get().id !== id) return
            set({ base: sent, revision: page.revision })
            set(get().budget === sent ? { save: 'saved', problem: '' } : { save: 'waiting' })
            return
          } catch (e) {
            if (!(e instanceof ApiError) || e.status !== 409 || i > 4) throw e
            const page = await api.budget(id),
              theirs = { ...PLAIN_BUDGET, ...page.budget }
            if (get().id !== id) return
            set({ budget: mergeBudget(base!, get().budget!, theirs), base: theirs, revision: page.revision })
          }
        }
      } catch (e) {
        if (get().id === id) set({ save: 'failed', problem: messageOf(e) })
      }
    })
    queue = run
    return run
  },
}))
