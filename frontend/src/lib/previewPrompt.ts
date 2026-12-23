// The website-only preview has no server, so it sends the server's own instructions to Claude itself.
import advice from '../../../backend/app/assistant/advice.md?raw'
import design from '../../../backend/app/assistant/design.md?raw'
import instructions from '../../../backend/app/assistant/instructions.md?raw'
import look from '../../../backend/app/assistant/look.md?raw'
import { CATALOG } from '../engine/catalog'
import type { Scene, Units } from '../engine/scene'
import type { Request, Said } from './assistant'

const guide = (text: string) => `${text}\n## The catalogue\n\n${JSON.stringify(CATALOG)}`,
  user = (content: string) => ({ role: 'user', content })
export const picture = (subject: string) => [
  user(`${guide(look)}\n\nThe picture is attached. The person says that it is about: ${subject}.`),
]
export const brief = (message: string, units: Units) => [
  user(`${guide(design)}\n\nThey usually measure in ${units}.\n\nThe description: ${message}`),
]

export function chat(q: Request, history: Said[]) {
  const { scene, room, picked, message } = q
  const many = scene.objects.length > 400,
    shown = many ? { ...scene, objects: scene.objects.filter((o) => o.room_id === room).slice(0, 400) } : scene
  return [
    user(guide(instructions)),
    ...history.map((h) => ({ role: h.by === 'person' ? 'user' : 'assistant', content: h.text })),
    user(`${JSON.stringify({ design: shown, room, picked })}\n\nThe request: ${message}`),
  ]
}

export const tips = (scene: Scene, room: string, known: string[]) => [
  user(
    `${guide(`${instructions}\n${advice}`)}\n\n${JSON.stringify({ design: scene, room })}\n\nThe person has seen these already:\n${known.map((k) => `- ${k}`).join('\n') || '- nothing'}`,
  ),
]
