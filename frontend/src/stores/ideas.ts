import { create } from 'zustand'
import type { Advice } from '../engine/advice'

interface Store {
  project: string
  /** Suggestions that were turned down, as room and id */
  down: string[]
  /** What the AI suggested for each room, so that it is not asked again when the tab is left */
  ai: Record<string, Advice[]>
  open: (project: string) => void
  setDown: (down: string[]) => void
  setAi: (room: string, tips: Advice[]) => void
}
const key = (project: string) => `turned-down:${project}`
const read = (project: string): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(project)) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
/** What somebody thinks of the suggestions. It is a matter of this browser and not of the design. */
export const useIdeas = create<Store>()((set, get) => ({
  project: '',
  down: [],
  ai: {},
  open: (project) => {
    if (get().project !== project) set({ project, down: read(project), ai: {} })
  },
  setDown: (down) => {
    set({ down })
    try {
      localStorage.setItem(key(get().project), JSON.stringify(down.slice(-200)))
    } catch {
      // not allowed here: it is remembered until the page is closed
    }
  },
  setAi: (room, tips) => set((s) => ({ ai: { ...s.ai, [room]: tips } })),
}))
