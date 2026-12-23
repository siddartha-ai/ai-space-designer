// What an AI may choose from. The server has a copy in backend/app/assistant/catalog.json; a test keeps the two the same.
import { givesLight } from './lamps'
import { LIBRARY, samples, type Place } from './library'
import { KIND_KEYS, KINDS } from './scene'

const PLACES: Place[] = ['floor', 'wall', 'ceiling']
export const CATALOG = {
  finishes: LIBRARY.map((s) => ({
    name: s.name,
    shelf: s.shelf,
    color: s.color,
    for: PLACES.filter((p) => samples(p).includes(s)),
  })),
  furniture: KIND_KEYS.map((kind) => {
    const { name, words, group, place, w, h, d, color, tint } = KINDS[kind]
    return {
      kind,
      name,
      words,
      group,
      place: { floor: 'floor', wall: 'against a wall', ceiling: 'on the ceiling', hang: 'on a wall', flat: 'rug' }[
        place
      ],
      size: [w, h, d].map((v) => +v.toFixed(2)),
      color,
      ...(tint ? { colour: true } : {}),
      ...(givesLight(kind) ? { lamp: true } : {}),
    }
  }),
}
