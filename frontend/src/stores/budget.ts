import { create } from 'zustand'
import { PLAIN_BUDGET, type Budget } from '../engine/budget'
import { api, messageOf } from '../lib/api'
import type { SaveState } from './editor'

interface Store {
  id: string
  /** null until it has arrived */
  budget: Budget | null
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
  save: 'saved',
  problem: '',
  load: async (id) => {
    if (get().id === id && get().budget) return
    await get().flush()
    set({ id, budget: null, save: 'saved', problem: '' })
    try {
      const budget = { ...PLAIN_BUDGET, ...(await api.budget(id)) }
      if (get().id === id) set({ budget })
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
      const { id, budget, save } = get()
      if (!budget || save === 'saved') return
      set({ save: 'saving' })
      try {
        // a name may be empty for a moment while it is typed
        const extras = budget.extras.map((x) => ({ ...x, name: x.name.trim() || 'Other cost' }))
        await api.saveBudget(id, { ...budget, extras })
        if (get().id === id) set(get().budget === budget ? { save: 'saved', problem: '' } : { save: 'waiting' })
      } catch (e) {
        if (get().id === id) set({ save: 'failed', problem: messageOf(e) })
      }
    })
    queue = run
    return run
  },
}))
