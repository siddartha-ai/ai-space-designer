// Finds who answers in the chat: the AI on our server, Claude inside the website-only preview, or the simple reader.
import { readAnswer, type Answer } from '../engine/commands'
import { readRequest } from '../engine/reader'
import type { Scene, Selection } from '../engine/scene'
import { api, ApiError } from './api'
import { STATIC } from './env'

export interface Said {
  by: 'person' | 'assistant'
  text: string
}
export interface Request {
  project: string
  message: string
  history: Said[]
  scene: Scene
  room?: string
  picked: Selection | null
}
export type Mind = 'ai' | 'simple'
type Sample = {
  json: (input: { role: string; content: string }[], o: { cache: false; signal?: AbortSignal }) => Promise<unknown>
}
declare global {
  interface Window {
    claude?: { use: (name: string) => Promise<unknown> }
  }
}

let sample: Promise<Sample | null> | null = null
const preview = () =>
  (sample ??= (window.claude?.use('sample') ?? Promise.resolve(null)).catch(() => null) as Promise<Sample | null>)
/** Whether there is an AI to ask. Without one, simple requests still work. */
export const findMind = async (): Promise<Mind> =>
  (STATIC ? await preview() : (await api.assistant().catch(() => null))?.ai) ? 'ai' : 'simple'

const PREVIEW_TROUBLE: Record<string, string> = {
  rate_limited: 'Claude is busy, or your limit is reached. Try again later.',
  session_expired: 'Sign in to Claude again, then try once more.',
  refused: 'The AI did not want to answer that. Ask it another way.',
  prompt_too_large: 'This design is too large to send. Ask in a smaller project.',
}
const OFF = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']

/** Asks for changes. Nothing is changed here: the answer holds commands that were checked against the design. */
export async function askFor(mind: Mind, q: Request, signal: AbortSignal): Promise<{ answer: Answer; mind: Mind }> {
  const simple = () => ({ answer: readRequest(q), mind: 'simple' as const })
  if (mind === 'simple') return simple()
  if (!STATIC) {
    const { message, scene, room } = q,
      { type, id, ...rest } = q.picked ?? {}
    const raw = await api
      .ask(
        q.project,
        { message, scene, room, history: recent(q.history), picked: type ? { type, id: id!, ...rest } : undefined },
        signal,
      )
      .catch((e) => {
        if (e instanceof ApiError && e.message === 'This server has no AI.') return null
        throw e
      })
    return raw ? { answer: check(raw, scene), mind } : simple()
  }
  const ai = await preview()
  if (!ai) return simple()
  const { prompt } = await import('./previewPrompt')
  try {
    const raw = await ai.json(prompt(q, recent(q.history)), { cache: false, signal })
    return { answer: check(raw, q.scene), mind }
  } catch (e) {
    const code = (e as { code?: string }).code ?? ''
    if (OFF.includes(code)) {
      sample = Promise.resolve(null)
      return simple()
    }
    if (e instanceof ApiError) throw e
    throw new ApiError(502, PREVIEW_TROUBLE[code] ?? 'The AI could not answer. Try again in a moment.')
  }
}
const recent = (h: Said[]) => h.slice(-12).map((x) => ({ ...x, text: x.text.slice(0, 4000) }))
function check(raw: unknown, scene: Scene) {
  try {
    return readAnswer(raw, scene)
  } catch (e) {
    console.warn('An answer was refused:', (e as Error).message)
    throw new ApiError(502, 'The AI’s answer could not be used, so nothing was changed. Say it another way.')
  }
}
