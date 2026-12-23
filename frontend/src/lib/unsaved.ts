// Changes that did not reach the server yet, kept in this browser so that a lost connection or a closed page
// does not lose them. They are put back when the same person opens the project again.
import type { Scene } from '../engine/scene'

export interface Unsaved {
  scene: Scene
  /** What the server had, and its revision, so that changes of other people can be put together with these */
  base: Scene
  revision: number
}
const START = 'unsaved:'
const key = (user: string, project: string) => `${START}${user}:${project}`

export function keepUnsaved(user: string, project: string, u: Unsaved) {
  try {
    localStorage.setItem(key(user, project), JSON.stringify(u))
  } catch {
    // full or not allowed: the editor still says that it is not saved
  }
}
export function findUnsaved(user: string, project: string): Unsaved | null {
  try {
    const u = JSON.parse(localStorage.getItem(key(user, project)) ?? 'null') as Unsaved | null
    return u?.scene?.version === 2 && u.base?.version === 2 && u.revision > 0 ? u : null
  } catch {
    return null
  }
}
export function forgetUnsaved(user: string, project?: string) {
  try {
    if (project) return localStorage.removeItem(key(user, project))
    for (const k of Object.keys(localStorage)) if (k.startsWith(START + user + ':')) localStorage.removeItem(k)
  } catch {
    // nothing was kept then either
  }
}
