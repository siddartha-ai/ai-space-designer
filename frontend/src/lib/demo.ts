// Stands in for the server in the website-only preview. Work stays in this browser and nowhere else.
import { PLAIN_BUDGET, type Budget } from '../engine/budget'
import type { api as Api, Design, Project, Reference, Render, User } from './api'

const KEY = 'space-designer-preview'
interface Store {
  projects: (Project & { deleted?: boolean; budget?: Budget })[]
  designs: Design[]
}
let store: Store = { projects: [], designs: [] }
try {
  store = JSON.parse(localStorage.getItem(KEY) ?? '') as Store
} catch {
  // nothing kept yet, or the browser does not allow it: this visit starts empty
}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    // full or not allowed: the work lasts until the page is closed
  }
}
const now = () => new Date().toISOString(),
  copy = <T>(v: T): T => structuredClone(v)
/** Pictures are too big for the browser's small store: they last until the page is closed. */
const pictures = new Map<string, { render: Render; url?: string; file?: Blob }>()
const examples = new Map<string, { reference: Reference; url: string }>()
const user: User = { id: 'preview', name: 'Preview', email: '', created_at: now() }
const has = (name: string, q?: string) => name.toLowerCase().includes((q ?? '').toLowerCase())

export function demoApi(fail: (status: number, message: string) => Error): typeof Api {
  const project = (id: string) => {
    const p = store.projects.find((x) => x.id === id && !x.deleted)
    if (!p) throw fail(404, 'This project does not exist.')
    return p
  }
  return {
    me: async () => user,
    register: async () => user,
    login: async () => user,
    logout: async () => {},
    projects: async ({ q, category, sort, limit = 24, offset = 0 }) => {
      const all = store.projects.filter((p) => !p.deleted),
        found = all.filter((p) => has(p.name, q) && (!category || p.category === category))
      const by = {
        recent: (a: Project, b: Project) => b.updated_at.localeCompare(a.updated_at),
        newest: (a: Project, b: Project) => b.created_at.localeCompare(a.created_at),
        oldest: (a: Project, b: Project) => a.created_at.localeCompare(b.created_at),
        name: (a: Project, b: Project) => a.name.localeCompare(b.name),
      }
      return {
        items: copy(found.sort(by[sort ?? 'recent']).slice(offset, offset + limit)),
        total: found.length,
        total_all: all.length,
      }
    },
    project: async (id) => copy(project(id)),
    createProject: async (b) => {
      const p = { ...copy(b), id: crypto.randomUUID(), created_at: now(), updated_at: now() }
      store.projects.push(p)
      keep()
      return copy(p)
    },
    updateProject: async (id, b) => {
      const p = Object.assign(project(id), copy(b), { updated_at: now() })
      keep()
      return copy(p)
    },
    budget: async (id) => copy(project(id).budget ?? PLAIN_BUDGET),
    saveBudget: async (id, b) => {
      project(id).budget = copy(b)
      keep()
      return copy(b)
    },
    deleteProject: async (id) => {
      project(id).deleted = true
      keep()
    },
    restoreProject: async (id) => {
      const p = store.projects.find((x) => x.id === id)!
      p.deleted = false
      keep()
      return copy(p)
    },
    designs: async ({ q, limit = 24, offset = 0 }) => {
      const live = store.designs.filter((d) => store.projects.some((p) => p.id === d.project_id && !p.deleted)),
        found = live.filter((d) => has(d.name, q)).reverse()
      return { items: copy(found.slice(offset, offset + limit)), total: found.length, total_all: live.length }
    },
    design: async (id) => {
      const d = store.designs.find((x) => x.id === id)
      if (!d) throw fail(404, 'This saved design does not exist.')
      return copy(d)
    },
    saveDesign: async (projectId, name) => {
      const p = project(projectId),
        d: Design = {
          id: crypto.randomUUID(),
          name,
          project_id: p.id,
          project_name: p.name,
          category: p.category,
          scene: copy(p.scene),
          created_at: now(),
        }
      store.designs.push(d)
      keep()
      return copy(d)
    },
    deleteDesign: async (id) => {
      store.designs = store.designs.filter((d) => d.id !== id)
      keep()
    },
    // the preview asks Claude itself, see assistant.ts
    assistant: async () => ({ ai: false }),
    ask: async () => {
      throw fail(503, 'This server has no AI.')
    },
    plan: async () => {
      throw fail(503, 'This server has no AI.')
    },
    references: async (id) =>
      [...examples.values()]
        .map((x) => x.reference)
        .filter((r) => r.project_id === id)
        .reverse(),
    addReference: async (project_id, file, { name, subject }, onPart) => {
      const picture = await createImageBitmap(file).catch(() => {
        throw fail(422, 'This file is not a picture that can be read.')
      })
      onPart(1)
      const { width, height } = picture,
        reference = { id: crypto.randomUUID(), project_id, name, subject, width, height, reading: null, created_at: now() } // prettier-ignore
      picture.close()
      examples.set(reference.id, { reference, url: URL.createObjectURL(file) })
      return reference
    },
    deleteReference: async (id) => {
      URL.revokeObjectURL(examples.get(id)?.url ?? '')
      examples.delete(id)
    },
    readReference: async () => {
      throw fail(503, 'This server has no AI.')
    },
    referenceUrl: (id) => examples.get(id)?.url ?? '',
    renderEngine: async () => ({ cycles: false }),
    renders: async (id) =>
      [...pictures.values()]
        .map((p) => p.render)
        .filter((r) => r.project_id === id && r.status === 'done')
        .reverse(),
    askRender: async (project_id, { name, engine, quality, size }) => {
      const render: Render = {
        id: crypto.randomUUID(),
        project_id,
        name,
        engine,
        quality,
        width: size[0],
        height: size[1],
        status: 'waiting',
        progress: 0,
        message: null,
        seconds: null,
        created_at: now(),
      }
      pictures.set(render.id, { render })
      return render
    },
    sendModel: async () => {
      throw fail(503, 'There is no render server in the preview.')
    },
    sendPicture: async (id, picture) => {
      const p = pictures.get(id)!
      p.file = picture
      p.url = URL.createObjectURL(picture)
      p.render = { ...p.render, status: 'done', progress: 1 }
      return p.render
    },
    cancelRender: async (id) => ({ ...pictures.get(id)!.render, status: 'cancelled' }),
    deleteRender: async (id) => {
      URL.revokeObjectURL(pictures.get(id)?.url ?? '')
      pictures.delete(id)
    },
    pictureFile: async (id) => {
      const file = pictures.get(id)?.file
      if (!file) throw fail(404, 'This picture does not exist.')
      return file
    },
    pictureUrl: (id) => pictures.get(id)?.url ?? '',
  }
}
