// Three whole designs for one room, to compare with each other and with what is there now. Each has its own places for
// the furniture, its own materials and its own idea of light. Nothing here changes the design itself.
import { arrange, type Spot, type Wish } from './arrange'
import { USUAL } from './brief'
import { checkBuilding } from './building'
import { carryOutAll } from './commands'
import { area } from './geometry'
import { KINDS, type Category, type Kind, type Room, type Scene, type SceneObject } from './scene'
import { clothOf, restyle, STYLES, type StyleKey } from './styles'
import { has, roleOf, spaceOf, stands, purposeOf, type Use } from './use'

/** Ways to light a room, one for each of the three */
const LIGHTS = {
  even: {
    name: 'Even and bright',
    say: 'Small spots light the whole floor evenly, close to daylight. Good for work, play and cleaning.',
  },
  layers: {
    name: 'Layers of soft light',
    say: 'A hidden strip washes the ceiling and lamps stand where people sit, so each corner can be on its own.',
  },
  points: {
    name: 'Pools of light',
    say: 'Lamps and tracks light tables and pictures, and the space between them stays darker. The most mood of the three.',
  },
} as const
export type LightKey = keyof typeof LIGHTS
export interface Proposal {
  key: string
  name: string
  style: StyleKey
  light: { name: string; say: string }
  scene: Scene
  /** Why it is arranged like this, in sentences */
  why: string[]
  /** What there was no place for */
  left: Kind[]
}

/** Three styles that differ clearly, and suit this kind of space. The second row is for "three others". */
const SETS: Record<Use, StyleKey[][]> = {
  bedroom: [['scandinavian', 'luxury', 'industrial'], ['japandi', 'artdeco', 'mediterranean'], ['minimalist', 'indian', 'rustic']], // prettier-ignore
  living: [['japandi', 'luxury', 'industrial'], ['scandinavian', 'artdeco', 'rustic'], ['minimalist', 'indian', 'mediterranean']], // prettier-ignore
  eating: [['japandi', 'mediterranean', 'industrial'], ['scandinavian', 'artdeco', 'rustic'], ['contemporary', 'luxury', 'indian']], // prettier-ignore
  work: [['minimalist', 'contemporary', 'industrial'], ['scandinavian', 'luxury', 'rustic'], ['japandi', 'artdeco', 'mediterranean']], // prettier-ignore
  wet: [
    ['minimalist', 'luxury', 'mediterranean'],
    ['contemporary', 'artdeco', 'indian'],
  ],
  kitchen: [
    ['scandinavian', 'contemporary', 'mediterranean'],
    ['minimalist', 'luxury', 'rustic'],
  ],
  hall: [
    ['minimalist', 'luxury', 'mediterranean'],
    ['scandinavian', 'artdeco', 'rustic'],
  ],
  other: [['minimalist', 'luxury', 'industrial'], ['scandinavian', 'artdeco', 'rustic'], ['japandi', 'indian', 'mediterranean']], // prettier-ignore
}
const MAIN = ['bed', 'single', 'desk', 'sofa', 'set', 'table'] as const
/** The piece that a room is arranged around */
const mainOf = (list: SceneObject[]) =>
  list.find((o) => o.kind === 'counter') ??
  MAIN.map((r) => has(list, r).sort((a, b) => spaceOf(b) - spaceOf(a))[0]).find(Boolean) ??
  list.filter(stands).sort((a, b) => spaceOf(b) - spaceOf(a))[0]

/** What the room holds now, as a shopping list. Locked pieces stay where they are, so they are not on it. */
function wishesOf(s: Scene, room: Room, category: Category): Wish[] {
  const mine = s.objects.filter((o) => o.room_id === room.id)
  if (!mine.some(stands)) {
    const use = purposeOf(s, room, category),
      like = ({ bedroom: 'room', living: 'living', eating: /cafe|restaurant/.test(category) ? category : 'dining', work: category === 'office' ? 'office' : 'study' } as const)[use as 'bedroom'] // prettier-ignore
    return (USUAL[like as Category] ?? []).map(([kind, count]) => ({ kind, count }))
  }
  const n = new Map<Kind, number>()
  for (const o of mine) if (!o.locked) n.set(o.kind, (n.get(o.kind) ?? 0) + 1)
  return [...n].map(([kind, count]) => ({ kind, count }))
}

const side = (room: Room, o: SceneObject) => {
  if (KINDS[o.kind].place === 'wall') return ['top', 'left', 'bottom', 'right'][Math.round(o.rotation / 90) % 4]
  // where something stands, in plain words of the plan
  const xs = room.points.map((p) => p[0]),
    zs = room.points.map((p) => p[1]),
    gaps: [string, number][] = [
      ['left', o.x - Math.min(...xs)],
      ['right', Math.max(...xs) - o.x],
      ['top', o.z - Math.min(...zs)],
      ['bottom', Math.max(...zs) - o.z],
    ]
  return gaps.sort((a, b) => a[1] - b[1])[0][0]
}

export function propose(s: Scene, roomId: string, category: Category, round = 0): Proposal[] {
  const room = s.rooms.find((r) => r.id === roomId)!,
    use = purposeOf(s, room, category),
    sets = SETS[use],
    looks = sets[round % sets.length],
    base = wishesOf(s, room, category),
    here = (x: Scene) => x.objects.filter((o) => o.room_id === roomId),
    // arrangements that were used already, the one of today first
    used: SceneObject[][] = [here(s)]
  const lights: LightKey[] = ['even', 'layers', 'points']
  return looks.map((style, i) => {
    const y = STYLES[style],
      light = lights[i],
      changed = new Map<Kind, number>()
    for (const w of base) {
      const role = roleOf(w.kind),
        to = (role && (y.pieces as Partial<Record<string, Kind>>)[role]) || w.kind
      // lamps on the ceiling come from the idea of light below
      if (KINDS[w.kind].place === 'ceiling') continue
      changed.set(to, w.count === 0 ? 0 : (changed.get(to) ?? 0) + w.count)
    }
    const grow = (kind: Kind, n = 1) => {
      if (![...changed.keys()].some((k) => roleOf(k) === roleOf(kind) && k !== kind)) changed.set(kind, Math.max(changed.get(kind) ?? 0, n)) // prettier-ignore
    }
    const sits = use === 'bedroom' || use === 'living',
      tables = [...changed].some(([k]) => ['table', 'set'].includes(roleOf(k) ?? ''))
    // the calm one does with less, the others add what makes them
    if (i === 0) for (const k of ['pouf', 'ottoman', 'lantern', 'basket'] as Kind[]) changed.delete(k)
    if (light === 'layers' && sits) grow('lamp')
    if (i === 2 && sits) grow(y.pieces.rug)
    if (light !== 'even') {
      if (tables) changed.set(light === 'points' && style === 'industrial' ? 'barlight' : y.pieces.hanging, 0)
      else if (light === 'points') changed.set('tracklight', area(room.points) > 22 ? 2 : 1)
      else if (sits) changed.set(y.pieces.hanging, 1)
    }
    const wishes = [...changed].map(([kind, count]): Wish => ({ kind, count, color: clothOf(y, kind) ?? undefined }))
    const bare = restyle(s, [roomId], style, { surfaces: false, colours: false, furniture: false, light: true }).scene,
      lit = carryOutAll(bare, [{ op: 'trim', rooms: [roomId], cove: light === 'layers', downlights: light !== 'points' }]).scene // prettier-ignore

    /* the arrangement: several are made, and the best one that was not used yet is taken */
    const main =
        wishes.find((w) => w.kind === 'counter') ??
        wishes.find((w) => MAIN.includes(roleOf(w.kind) as (typeof MAIN)[number])),
      tries: { scene: Scene; left: Kind[]; score: number }[] = []
    for (const spot of [undefined, 'left', 'right', 'front'] as (Spot | undefined)[])
      for (const variant of spot ? [0] : [0, 1, 2]) {
        const list = spot ? wishes.map((w) => (w.kind === main?.kind ? { ...w, spot } : w)) : wishes,
          { scene, left } = arrange(lit, roomId, list, { clear: true, variant }),
          faults = checkBuilding(scene, category).filter((f) => f.room === roomId && f.fix === undefined),
          mine = here(scene),
          near = Math.min(...used.map((u) => apart(u, mine)))
        tries.push({
          scene,
          left,
          score: Math.min(near, 1.2) * 14 - left.length * 3 - faults.reduce((n, f) => n + (f.level === 'problem' ? 12 : /space|ways/.test(f.topic) ? 3 : 0), 0), // prettier-ignore
        })
      }
    const best = tries.sort((a, b) => b.score - a.score)[0]
    used.push(here(best.scene))
    // the special wall belongs behind the main piece, so finishes come last
    const scene = restyle(best.scene, [roomId], style, { surfaces: true, colours: true, furniture: false, light: false }).scene, // prettier-ignore
      o = mainOf(here(scene).filter((x) => !x.locked)),
      floor = here(scene).filter(stands),
      share = Math.round((floor.reduce((n, x) => n + spaceOf(x), 0) / area(room.points)) * 100),
      was = mainOf(here(s)),
      desks = use === 'work',
      count = (x: Scene) => has(here(x), ...(desks ? (['desk'] as const) : (['set', 'table'] as const))).length,
      [seats, seatsNow] = [count(scene), count(s)]
    const why = o
      ? [
          `The ${KINDS[o.kind].name.toLowerCase()} stands at the ${side(room, o)} of the plan${was && side(room, was) !== side(room, o) ? `, not at the ${side(room, was)} as now` : ''}.`,
          seats > 1 ? `There are ${seats} ${desks ? 'desks' : 'tables'}${seats === seatsNow ? ', as many as now' : `, now ${seatsNow}`}.` : '', // prettier-ignore
          `Furniture takes ${share}% of the floor.`,
        ].filter(Boolean)
      : ['There is no furniture in this room, so only its floor, walls and light change.']
    return { key: `${round}-${style}`, name: y.name, style, light: LIGHTS[light], scene, why, left: best.left }
  })
}
/** How far the furniture of two arrangements is apart, in metres: that of the main piece counts most. */
function apart(a: SceneObject[], b: SceneObject[]): number {
  const p = mainOf(a),
    q = mainOf(b)
  if (!p || !q) return a.length || b.length ? 1 : 0
  const turn = Math.abs(((((p.rotation - q.rotation) % 360) + 540) % 360) - 180),
    kinds = [...new Set(b.filter(stands).map((o) => roleOf(o.kind) ?? o.kind))]
  let sum = 0
  for (const k of kinds) {
    const of = (l: SceneObject[]) => l.filter((o) => stands(o) && (roleOf(o.kind) ?? o.kind) === k),
      [x, z] = [of(a), of(b)]
    sum += x.length ? z.reduce((n, o) => n + Math.min(1, ...x.map((m) => Math.hypot(m.x - o.x, m.z - o.z))), 0) / z.length : 0.5 // prettier-ignore
  }
  return Math.hypot(p.x - q.x, p.z - q.z) * 0.4 + (turn / 180) * 0.5 + (sum / Math.max(1, kinds.length)) * 0.8
}
