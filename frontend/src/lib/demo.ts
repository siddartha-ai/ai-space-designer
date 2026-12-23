// Stands in for the server in the website-only preview. Work stays in this browser and nowhere else.
import { PLAIN_BUDGET, type Budget } from '../engine/budget'
import type { Scene } from '../engine/scene'
import type { api as Api, Design, Project, Reference, Render, Talk, User, Version } from './api'

const KEY = 'space-designer-preview'
interface Store {
  projects: (Omit<Project, 'revision' | 'role' | 'owner'> & {
    revision?: number
    deleted?: boolean
    budget?: Budget
    versions?: (Version & { scene: Scene })[]
    talks?: Talk[]
  })[]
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
    // Full: older versions make room. Not allowed: the work lasts until the page is closed.
    if (!store.projects.some((p) => p.versions?.length)) return
    for (const p of store.projects) p.versions = []
    keep()
  }
}
const now = () => new Date().toISOString(),
  copy = <T>(v: T): T => structuredClone(v)
/** Pictures are too big for the browser's small store: they last until the page is closed. */
const pictures = new Map<string, { render: Render; url?: string; file?: Blob }>()
const examples = new Map<string, { reference: Reference; url: string }>()
const user: User = { id: 'preview', name: 'Preview', email: '', created_at: now() }
const has = (name: string, q?: string) => name.toLowerCase().includes((q ?? '').toLowerCase())

const EVERY = 10 * 60_000

export function demoApi(fail: (status: number, message: string) => Error): typeof Api {
  const project = (id: string) => {
    const p = store.projects.find((x) => x.id === id && !x.deleted)
    if (!p) throw fail(404, 'This project does not exist.')
    return p
  }
  const out = ({
    id,
    name,
    category,
    scene,
    revision = 1,
    created_at,
    updated_at,
  }: Store['projects'][number]): Project =>
    copy({ id, name, category, scene, revision, role: 'owner', owner: '', created_at, updated_at })
  const add = (b: Pick<Project, 'name' | 'category' | 'scene'>) => {
    const p = { ...copy(b), id: crypto.randomUUID(), created_at: now(), updated_at: now() }
    store.projects.push(p)
    keep()
    return out(p)
  }
  const alone = async () => {
    throw fail(503, 'Sharing needs the full website. This preview keeps everything in your browser.')
  }
  return {
    me: async () => user,
    register: async () => user,
    login: async () => user,
    logout: async () => {},
    projects: async ({ q, category, sort, shared, limit = 24, offset = 0 }) => {
      const all = shared ? [] : store.projects.filter((p) => !p.deleted).map(out),
        found = all.filter((p) => has(p.name, q) && (!category || p.category === category))
      const by = {
        recent: (a: Project, b: Project) => b.updated_at.localeCompare(a.updated_at),
        newest: (a: Project, b: Project) => b.created_at.localeCompare(a.created_at),
        oldest: (a: Project, b: Project) => a.created_at.localeCompare(b.created_at),
        name: (a: Project, b: Project) => a.name.localeCompare(b.name),
      }
      return {
        items: found.sort(by[sort ?? 'recent']).slice(offset, offset + limit),
        total: found.length,
        total_all: all.length,
      }
    },
    project: async (id) => out(project(id)),
    createProject: async (b) => add(b),
    copyProject: async (id) => {
      const { name, category, scene } = project(id)
      return add({ name: `${name}, copy`, category, scene })
    },
    updateProject: async (id, { scene, name, category, replace }) => {
      const p = project(id)
      if (scene) {
        const last = p.versions?.[0]
        if (replace || !last || Date.now() - Date.parse(last.created_at) > EVERY)
          p.versions = [{ id: crypto.randomUUID(), created_at: now(), scene: p.scene }, ...(p.versions ?? [])].slice(
            0,
            8,
          )
        p.scene = copy(scene)
        p.revision = (p.revision ?? 1) + 1
      }
      Object.assign(p, { name: name ?? p.name, category: category ?? p.category, updated_at: now() })
      keep()
      return out(p)
    },
    sync: alone,
    versions: async (id) => (project(id).versions ?? []).map(({ id, created_at }) => ({ id, created_at })),
    version: async (id, version) => {
      const v = project(id).versions?.find((x) => x.id === version)
      if (!v) throw fail(404, 'This version is not kept any more.')
      return copy(v)
    },
    talks: async (id) => copy(project(id).talks ?? []),
    keepTalk: async (id, b) => {
      const p = project(id)
      p.talks = [...(p.talks ?? []), copy(b)].slice(-30)
      keep()
      return b
    },
    sharing: alone,
    setLink: alone,
    invite: alone,
    removeInvite: alone,
    setRole: alone,
    removeMember: alone,
    seeInvite: alone,
    acceptInvite: alone,
    shared: alone,
    copyShared: alone,
    forgot: alone,
    reset: alone,
    changeName: alone,
    changePassword: alone,
    closeAccount: alone,
    budget: async (id) => ({ budget: copy(project(id).budget ?? PLAIN_BUDGET), revision: 1 }),
    saveBudget: async (id, b) => {
      project(id).budget = copy(b.budget)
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
      return out(p)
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
    tips: async () => {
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
