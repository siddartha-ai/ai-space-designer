import type { Answer } from '../engine/commands'
import type { Category, Scene } from '../engine/scene'
import type { Setup } from '../engine/shoot'
import { demoApi } from './demo'
import { STATIC } from './env'

export interface User {
  id: string
  name: string
  email: string
  created_at: string
}
export interface Project {
  id: string
  name: string
  category: Category
  scene: Scene
  created_at: string
  updated_at: string
}
export interface Design {
  id: string
  name: string
  project_id: string
  project_name: string
  category: Category
  scene: Scene
  created_at: string
}
export interface Page<T> {
  items: T[]
  total: number
  total_all: number
}
export type RenderQuality = 'preview' | 'high' | 'ultra'
/** A rendered picture of a project, or one that is on its way */
export interface Render {
  id: string
  project_id: string
  name: string
  engine: 'cycles' | 'browser'
  quality: RenderQuality
  width: number
  height: number
  status: 'waiting' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  message: string | null
  seconds: number | null
  created_at: string
}
export interface RenderAsk {
  name: string
  engine: Render['engine']
  quality: RenderQuality
  size: [number, number]
  setup: Setup
}
export interface AskBody {
  message: string
  history: { by: 'person' | 'assistant'; text: string }[]
  scene: Scene
  room?: string
  picked?: { type: string; id: string; wall?: number }
}
export type Sort = 'recent' | 'newest' | 'oldest' | 'name'

export class ApiError extends Error {
  status: number
  fields: Record<string, string>
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.')

let onLoggedOut = () => {}
/** Called when the server says the session has ended. */
export const setLoggedOutHandler = (f: () => void) => {
  onLoggedOut = f
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const file = body instanceof Blob
  let r: Response
  try {
    r = await fetch('/api' + path, {
      method,
      signal,
      credentials: 'same-origin',
      headers:
        body === undefined ? undefined : { 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
      body: body === undefined ? undefined : file ? body : JSON.stringify(body),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.')
  }
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok || data === null) {
    if (r.status === 401 && !path.startsWith('/auth/')) onLoggedOut()
    throw new ApiError(
      r.status,
      typeof data?.detail === 'string' ? data.detail : 'The server cannot be reached. Try again in a moment.',
      data?.fields,
    )
  }
  return data as T
}

const query = (o: Record<string, string | number | undefined>) =>
  '?' +
  new URLSearchParams(
    Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  )

const server = {
  me: () => call<User>('GET', '/auth/me'),
  register: (b: { name: string; email: string; password: string }) => call<User>('POST', '/auth/register', b),
  login: (b: { email: string; password: string }) => call<User>('POST', '/auth/login', b),
  logout: () => call<void>('POST', '/auth/logout'),
  projects: (
    p: { q?: string; category?: Category; sort?: Sort; limit?: number; offset?: number },
    signal?: AbortSignal,
  ) => call<Page<Project>>('GET', '/projects' + query(p), undefined, signal),
  project: (id: string, signal?: AbortSignal) =>
    call<Project>('GET', `/projects/${encodeURIComponent(id)}`, undefined, signal),
  createProject: (b: { name: string; category: Category; scene: Scene }) => call<Project>('POST', '/projects', b),
  updateProject: (id: string, b: { name?: string; category?: Category; scene?: Scene }) =>
    call<Project>('PATCH', `/projects/${id}`, b),
  deleteProject: (id: string) => call<void>('DELETE', `/projects/${id}`),
  restoreProject: (id: string) => call<Project>('POST', `/projects/${id}/restore`),
  designs: (p: { q?: string; limit?: number; offset?: number }, signal?: AbortSignal) =>
    call<Page<Design>>('GET', '/designs' + query(p), undefined, signal),
  saveDesign: (projectId: string, name: string) => call<Design>('POST', `/projects/${projectId}/designs`, { name }),
  design: (id: string, signal?: AbortSignal) =>
    call<Design>('GET', `/designs/${encodeURIComponent(id)}`, undefined, signal),
  deleteDesign: (id: string) => call<void>('DELETE', `/designs/${id}`),
  /** Whether the server has an AI */
  assistant: () => call<{ ai: boolean }>('GET', '/assistant'),
  /** Asks the AI for changes to a design. It changes nothing by itself. */
  ask: (projectId: string, b: AskBody, signal?: AbortSignal) =>
    call<Answer>('POST', `/projects/${projectId}/assistant`, b, signal),
  /** Whether the server can make pictures by itself */
  renderEngine: () => call<{ cycles: boolean }>('GET', '/renders/engine'),
  renders: (projectId: string) => call<Render[]>('GET', `/projects/${projectId}/renders`),
  askRender: (projectId: string, b: RenderAsk) => call<Render>('POST', `/projects/${projectId}/renders`, b),
  sendModel: (id: string, model: Blob) => call<Render>('PUT', `/renders/${id}/model`, model),
  sendPicture: (id: string, picture: Blob) => call<Render>('PUT', `/renders/${id}/picture`, picture),
  cancelRender: (id: string) => call<Render>('POST', `/renders/${id}/cancel`),
  deleteRender: (id: string) => call<void>('DELETE', `/renders/${id}`),
  pictureUrl: (id: string) => `/api/renders/${id}/picture`,
}
export const api: typeof server = STATIC ? demoApi((status, message) => new ApiError(status, message)) : server
