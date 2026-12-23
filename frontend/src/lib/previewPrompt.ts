// The website-only preview has no server, so it sends the server's own instructions to Claude itself.
import instructions from '../../../backend/app/assistant/instructions.md?raw'
import { CATALOG } from '../engine/catalog'
import type { Request, Said } from './assistant'

export function prompt(q: Request, history: Said[]) {
  const { scene, room, picked, message } = q
  const many = scene.objects.length > 400,
    design = many ? { ...scene, objects: scene.objects.filter((o) => o.room_id === room).slice(0, 400) } : scene
  return [
    { role: 'user', content: `${instructions}\n## The catalogue\n\n${JSON.stringify(CATALOG)}` },
    ...history.map((h) => ({ role: h.by === 'person' ? 'user' : 'assistant', content: h.text })),
    { role: 'user', content: `${JSON.stringify({ design, room, picked })}\n\nThe request: ${message}` },
  ]
}
