// Finds who answers in the chat, looks at pictures and plans a space: the AI on our server, Claude inside the website-only preview, or the simple reader.
import { readAnswer, type Answer } from '../engine/commands'
import { readTips, type Advice } from '../engine/advice'
import { readBrief, readPlan, type Plan } from '../engine/brief'
import { readRequest } from '../engine/reader'
import { readColours, readReading, type Reading } from '../engine/reading'
import type { Scene, Selection, Units } from '../engine/scene'
import { api, ApiError, type Reference } from './api'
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
interface Sample {
  json: (
    input: { role: string; content: string }[],
    o: { cache: false; signal?: AbortSignal; images?: Blob[] },
  ) => Promise<unknown>
  limits?: () => Promise<{ images?: unknown }>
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
      .catch(noAi)
    return raw ? { answer: check(raw, scene), mind } : simple()
  }
  const raw = await askPreview(async (p) => p.chat(q, recent(q.history)), signal)
  return raw === null ? simple() : { answer: check(raw, q.scene), mind }
}
/** Asks Claude from the website-only preview. Null: the person did not allow it, or it is not there. */
async function askPreview(
  words: (p: typeof import('./previewPrompt')) => Promise<{ role: string; content: string }[]>,
  signal: AbortSignal,
  images?: Blob[],
): Promise<unknown> {
  const ai = await preview()
  if (!ai || (images && !(await ai.limits?.().catch(() => null))?.images)) return null
  const messages = await words(await import('./previewPrompt'))
  try {
    return await ai.json(messages, { cache: false, signal, ...(images ? { images } : {}) })
  } catch (e) {
    if (signal.aborted) throw e
    const code = (e as { code?: string }).code ?? ''
    if (OFF.includes(code)) {
      sample = Promise.resolve(null)
      return null
    }
    throw new ApiError(502, PREVIEW_TROUBLE[code] ?? 'The AI could not answer. Try again in a moment.')
  }
}
const noAi = (e: unknown) => {
  if (e instanceof ApiError && e.message === 'This server has no AI.') return null
  throw e
}

/** What is in a picture. Without an AI only its colours are read. */
export async function lookAt(r: Reference, signal: AbortSignal): Promise<{ reading: Reading; mind: Mind }> {
  if (r.reading) return { reading: readReading(r.reading), mind: 'ai' }
  let raw: unknown = null
  if ((await findMind()) === 'ai') {
    if (STATIC) {
      const small = await shrink(api.referenceUrl(r.id), 1400)
      raw = await askPreview(async (p) => p.picture(r.subject), signal, [small])
    } else raw = (await api.readReference(r.id, signal).catch(noAi))?.reading ?? null
  }
  if (raw) {
    try {
      return { reading: readReading(raw), mind: 'ai' }
    } catch {
      throw new ApiError(422, 'No room, furniture or material was found in this picture.')
    }
  }
  const canvas = await draw(api.referenceUrl(r.id), 160),
    { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return { reading: readColours(data, width, height), mind: 'simple' }
}
async function draw(url: string, longest: number) {
  const img = new Image()
  img.src = url
  await img.decode().catch(() => {
    throw new ApiError(0, 'The picture could not be opened.')
  })
  const by = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight)),
    canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * by))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * by))
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}
const shrink = async (url: string, longest: number) => {
  const canvas = await draw(url, longest)
  return new Promise<Blob>((ok, no) =>
    canvas.toBlob((b) => (b ? ok(b) : no(new ApiError(0, 'The picture could not be read.'))), 'image/jpeg', 0.88),
  )
}

/** A plan for a whole space from a description. */
export async function planFor(message: string, units: Units, signal: AbortSignal): Promise<{ plan: Plan; mind: Mind }> {
  let raw: unknown = null
  if ((await findMind()) === 'ai')
    raw = STATIC
      ? await askPreview(async (p) => p.brief(message, units), signal)
      : await api.plan(message, units, signal).catch(noAi)
  if (!raw) return { plan: readBrief(message, units), mind: 'simple' }
  try {
    return { plan: readPlan(raw), mind: 'ai' }
  } catch (e) {
    console.warn('A plan was refused:', (e as Error).message)
    throw new ApiError(502, 'The AI’s plan could not be used. Try again, or say it another way.')
  }
}
/** Suggestions from the AI for one room. Null: there is no AI. Those that do not work in this design are left out. */
export async function tipsFor(
  q: { project: string; scene: Scene; room: string; known: string[] },
  signal: AbortSignal,
): Promise<Advice[] | null> {
  const { project, scene, room } = q,
    known = q.known.slice(-60).map((k) => k.slice(0, 200))
  if ((await findMind()) === 'simple') return null
  const raw = STATIC
    ? await askPreview(async (p) => p.tips(scene, room, known), signal)
    : await api.tips(project, { scene, room, known }, signal).catch(noAi)
  if (raw === null) return null
  try {
    return readTips(raw, scene)
  } catch (e) {
    console.warn('Tips were refused:', (e as Error).message)
    throw new ApiError(502, 'The AI’s answer could not be used. Try again in a moment.')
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
