// Suggestions for one room, each with a reason and the changes it stands for. They are found by rules, so they work
// without an AI, and they are the same kind of changes that the chat makes. Nothing is offered that was not tried on a
// copy of the design first.
import { arrange } from './arrange'
import { covering, reach, waysOf } from './building'
import { carryOutAll, faultIn, type Command } from './commands'
import { area, boundsOf, edges, overlap } from './geometry'
import { givesLight } from './lamps'
import { samples, type Sample } from './library'
import { doorways, fitsIn, footprint } from './plan'
import { far, lab } from './reading'
import {
  formatLength,
  KINDS,
  MATERIALS,
  sizeOf,
  type Category,
  type Kind,
  type Scene,
  type SceneObject,
  type Surface,
} from './scene'
import { clashes } from './styles'
import { called, has, roleOf, spaceOf, stands, purposeOf } from './use'

export const SUBJECTS = {
  placement: 'Furniture placement',
  walking: 'Walking space',
  light: 'Lighting',
  colour: 'Colours',
  material: 'Materials',
  space: 'Use of space',
  style: 'Style',
} as const
export type Subject = keyof typeof SUBJECTS
export interface Advice {
  /** Stays the same while the situation does, so that one that was turned down stays away */
  id: string
  subject: Subject
  title: string
  why: string
  commands: Command[]
}

/* ---------- finding a better place ---------- */
type Way = Extract<Command, { op: 'move' }>
/** The change that puts a piece where a designer would put it, with everything else left alone. */
export function better(s: Scene, o: SceneObject, variant = 0): Way | null {
  if (o.locked || o.scale) return null
  const rest = { ...s, objects: s.objects.filter((x) => x.id !== o.id) },
    { scene } = arrange(rest, o.room_id, [{ kind: o.kind, count: 1 }], { variant }),
    at = scene.objects.find((x) => !rest.objects.includes(x))
  if (!at || Math.hypot(at.x - o.x, at.z - o.z) < 0.15) return null
  return { op: 'move', object: o.id, x: at.x, z: at.z, rotation: at.rotation }
}
/** Carries out the changes on a copy. Null when they do not work, or leave furniture in the way. */
export function tried(s: Scene, commands: Command[]): Scene | null {
  if (!commands.length || commands.some((c) => faultIn(c, s))) return null
  const { scene, skipped } = carryOutAll(s, commands)
  if (skipped.length) return null
  const was = new Map(s.objects.map((o) => [o.id, o]))
  for (const o of scene.objects) {
    const before = was.get(o.id)
    if (before === o) continue
    const room = scene.rooms.find((r) => r.id === o.room_id)!
    if (!fitsIn(room.points, o) || (stands(o) && clashes(scene, o) > (before ? clashes(s, before) : 0))) return null
  }
  return scene
}
/** Lamps and other small things on top of a piece go along with it. */
function withTop(s: Scene, move: Way): Command[] {
  const o = s.objects.find((x) => x.id === move.object)!,
    f = boundsOf(footprint(o)),
    top = sizeOf(o).h
  return [
    move,
    ...s.objects
      .filter(
        (x) =>
          x.room_id === o.room_id &&
          !x.locked &&
          top > 0.2 &&
          Math.abs(x.y - top) < 0.03 &&
          KINDS[x.kind].place === 'floor',
      ) // prettier-ignore
      .filter((x) => x.x > f.x0 && x.x < f.x1 && x.z > f.z0 && x.z < f.z1)
      .map((x): Command => ({ op: 'move', object: x.id, x: move.x, z: move.z, rotation: move.rotation })),
  ]
}

const HARD = ['marble', 'travertine', 'granite', 'slate', 'terrazzo', 'tile', 'hexagon', 'terracotta', 'checker', 'concrete', 'zellige'] // prettier-ignore
const light = (c: string) => lab(c)[0],
  /** How strong a colour is. Greys and whites are close to 0. */
  strength = (c: string) => Math.hypot(lab(c)[1], lab(c)[2])
const most = <T>(list: T[]): T => {
  const n = new Map<T, number>()
  for (const x of list) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0][0]
}

export function advise(s: Scene, roomId: string, category: Category): Advice[] {
  const room = s.rooms.find((r) => r.id === roomId)
  if (!room) return []
  const out: Advice[] = [],
    use = purposeOf(s, room, category),
    here = s.objects.filter((o) => o.room_id === roomId),
    solid = here.filter(stands),
    loose = solid.filter((o) => !o.locked),
    m2 = area(room.points),
    rooms = [roomId],
    len = (m: number) => formatLength(m, s.units)
  /** Offers the first of the ways that works, and that puts the matter right when `solved` can tell. */
  const offer = (
    a: Omit<Advice, 'commands'>,
    ways: (() => Command[] | null)[],
    solved: (after: Scene) => boolean = () => true,
  ) => {
    for (const way of ways) {
      const commands = way(),
        after = commands && tried(s, commands)
      if (commands && after && solved(after)) return void out.push({ ...a, commands })
    }
  }
  const moves = (o: SceneObject) =>
    [0, 1, 2].map((v) => () => {
      const m = better(s, o, v)
      return m && withTop(s, m)
    })
  const add = (kind: Kind, more: Partial<Extract<Command, { op: 'add' }>> = {}): Command => ({ op: 'add', kind, room: roomId, ...more }) // prettier-ignore
  /** Where a designer would put something new */
  const placed = (kind: Kind, color?: string) => (): Command[] | null => {
    const { scene } = arrange(s, roomId, [{ kind, count: 1, color }]),
      o = scene.objects.find((x) => !s.objects.includes(x))
    return o ? [add(kind, { x: o.x, z: o.z, rotation: o.rotation, ...(color ? { color } : {}) })] : null
  }

  /* ---------- placement ---------- */
  const inDoor = (x: Scene, id: string) => {
    const o = x.objects.find((q) => q.id === id)!
    return doorways(x, room).some((d) => overlap(d, footprint(o)))
  }
  const moved = new Set<string>()
  for (const o of loose.filter((x) => inDoor(s, x.id))) {
    moved.add(o.id)
    offer(
      {
        id: `door|${o.id}`,
        subject: 'placement',
        title: `Move the ${called(o)} away from the door`,
        why: 'It stands where the door opens and where people come in.',
      },
      moves(o),
      (x) => !inDoor(x, o.id),
    )
  }
  const seats = (o: SceneObject) => /^(chair|stool|table)$/.test(roleOf(o.kind) ?? '')
  for (const [i, a] of solid.entries())
    for (const b of solid.slice(i + 1)) {
      // chairs go under tables, and stools under counters
      if (seats(a) || seats(b) || [a, b].some((o) => /^(officechair|taskchair|desk|counter)/.test(o.kind))) continue
      if (moved.has(a.id) || moved.has(b.id) || !overlap(footprint(a), footprint(b))) continue
      const o = [a, b].filter((x) => !x.locked).sort((p, q) => spaceOf(p) - spaceOf(q))[0]
      if (!o) continue
      moved.add(o.id)
      offer(
        {
          id: `inside|${a.id}|${b.id}`,
          subject: 'placement',
          title: `Give the ${called(o)} a place of its own`,
          why: `It stands inside the ${called(o === a ? b : a)}.`,
        },
        moves(o),
        (x) =>
          !clashes(
            x,
            x.objects.find((q) => q.id === o.id)!,
          ),
      )
    }
  for (const { o } of covering(s, room)) {
    if (moved.has(o.id) || o.locked) continue
    moved.add(o.id)
    offer(
      {
        id: `window|${o.id}`,
        subject: 'placement',
        title: `Move the ${called(o)} away from the window`,
        why: `It is ${len(sizeOf(o).h)} high, so it takes daylight, and the window is hard to reach.`,
      },
      moves(o),
      (x) => !covering(x, room).some((c) => c.o.id === o.id),
    )
  }
  // a gap behind a sofa or cabinet that is too small to use
  for (const o of loose) {
    if (KINDS[o.kind].place !== 'wall' || o.kind === 'counter' || moved.has(o.id)) continue
    const a = (o.rotation * Math.PI) / 180,
      { d } = sizeOf(o),
      back = [o.x - (Math.sin(a) * d) / 2, o.z - (Math.cos(a) * d) / 2] as const
    const gap = Math.min(
      ...edges(room.points).map((e) => {
        const t = (back[0] - e.a[0]) * e.dir[0] + (back[1] - e.a[1]) * e.dir[1],
          facing = -(e.out[0] * Math.sin(a) + e.out[1] * Math.cos(a))
        return facing > 0.98 && t > 0 && t < e.length
          ? (e.a[0] - back[0]) * e.out[0] + (e.a[1] - back[1]) * e.out[1]
          : Infinity
      }),
    )
    if (gap < 0.2 || gap > 0.55) continue
    const curtain = has(here, 'curtain').some((c) => Math.hypot(c.x - back[0], c.z - back[1]) < 1.2),
      by = gap - (curtain ? 0.17 : 0.02)
    if (by < 0.1) continue
    offer(
      {
        id: `gap|${o.id}`,
        subject: 'placement',
        title: `Push the ${called(o)} to the wall`,
        why: `There are ${len(gap)} behind it: too little to walk through, and lost from the room.`,
      },
      [
        () =>
          withTop(s, { op: 'move', object: o.id, x: +(o.x - Math.sin(a) * by).toFixed(3), z: +(o.z - Math.cos(a) * by).toFixed(3), rotation: o.rotation }), // prettier-ignore
      ],
    )
  }
  const sofa = has(solid, 'sofa')[0],
    low = has(solid, 'low')[0]
  if (sofa && low && !low.locked && !moved.has(low.id)) {
    const a = (sofa.rotation * Math.PI) / 180,
      ahead = (low.x - sofa.x) * Math.sin(a) + (low.z - sofa.z) * Math.cos(a),
      aside = Math.abs((low.x - sofa.x) * Math.cos(a) - (low.z - sofa.z) * Math.sin(a)),
      deep = Math.abs(((((low.rotation - sofa.rotation) % 180) + 180) % 180) - 90) < 45 ? sizeOf(low).w : sizeOf(low).d,
      gap = ahead - sizeOf(sofa).d / 2 - deep / 2,
      out2 = sizeOf(sofa).d / 2 + deep / 2 + 0.42
    if (ahead > 0 && aside < 1.2 && gap < 1.4 && (gap < 0.28 || gap > 0.65))
      offer(
        {
          id: `reach|${low.id}`,
          subject: 'placement',
          title: gap < 0.28 ? 'Give your knees more room' : `Bring the ${called(low)} closer to the sofa`,
          why: `It is ${len(Math.max(0, gap))} away. About ${len(0.42)} lets you pass and still reach your cup.`,
        },
        [() => [{ op: 'move', object: low.id, x: +(sofa.x + Math.sin(a) * out2).toFixed(3), z: +(sofa.z + Math.cos(a) * out2).toFixed(3), rotation: low.rotation }]], // prettier-ignore
      )
  }

  /* ---------- walking ---------- */
  const trouble = (x: Scene) => {
    const r = reach(x, room),
      met = new Set(r.doors)
    return r.doors.filter((d) => d < 0).length * 10 + Math.max(0, met.size - 1) * 5 + r.parts.filter((p, i) => p > 1.2 && !met.has(i)).reduce((n, p) => n + p, 0) // prettier-ignore
  }
  const now = room.use === 'hallway' || !solid.length ? 0 : trouble(s)
  if (now > 0) {
    // the smallest piece that opens the way when it moves
    const small = [...loose].filter((o) => !seats(o) && !moved.has(o.id)).sort((a, b) => spaceOf(a) - spaceOf(b)).slice(0, 8) // prettier-ignore
    let best: { o: SceneObject; m: Command[]; left: number } | null = null
    for (const o of small)
      for (const v of [0, 1]) {
        const m = better(s, o, v),
          all = m && withTop(s, m),
          after = all && tried(s, all),
          left = after ? trouble(after) : Infinity
        if (left < now * 0.5 && left < (best?.left ?? Infinity)) best = { o, m: all!, left }
      }
    if (best) {
      const { o, m } = best
      offer(
        {
          id: `way|${o.id}`,
          subject: 'walking',
          title: `Move the ${called(o)} to open the way`,
          why: `Next to it there is less than ${len(0.6)} to walk through, so part of the room is hard to reach.`,
        },
        [() => m],
      )
    }
  }

  /* ---------- light ---------- */
  const lamps = here.filter((o) => givesLight(o.kind)),
    high = lamps.filter((o) => KINDS[o.kind].place === 'ceiling'),
    lowLamps = lamps.filter((o) => KINDS[o.kind].place !== 'ceiling'),
    fixed = room.trim?.downlights || room.trim?.cove
  if (!high.length && !fixed)
    offer(
      {
        id: 'light|ceiling',
        subject: 'light',
        title: 'Add small spots in the ceiling',
        why: 'There is no light from above, so the room will be uneven after sunset. Spots light the whole floor.',
      },
      [() => [{ op: 'trim', rooms, downlights: true }]],
    )
  if (['bedroom', 'living'].includes(use) && !lowLamps.length && solid.length)
    offer(
      {
        id: 'light|low',
        subject: 'light',
        title: 'Add a lamp at sitting height',
        why: 'All light comes from above. A lamp beside the bed or sofa makes evenings softer and is better to read by.',
      },
      [placed('lamp'), placed('readinglamp')],
    )
  const tables = has(solid, 'table', 'set'),
    unlit = tables.filter((t) => !high.some((l) => Math.hypot(l.x - t.x, l.z - t.z) < 0.9))
  if (use === 'eating' && unlit.length && unlit.length <= 12 && room.height > 2.4)
    offer(
      {
        id: 'light|tables',
        subject: 'light',
        title: unlit.length > 1 ? `Hang a lamp above each of ${unlit.length} tables` : 'Hang a lamp above the table',
        why: 'A low lamp draws people together and makes food look good. The rest of the room can then stay calmer.',
      },
      [
        () => {
          const kind = (high.length ? most(high.map((l) => l.kind)) : 'pendant') as Kind
          return unlit.map((t) => add(kind, { x: t.x, z: t.z }))
        },
      ],
    )
  const kelvins = lamps.map((o) => o.lamp?.kelvin ?? 2900),
    free = lamps.filter((o) => !o.locked)
  if (free.length && ['bedroom', 'living', 'eating'].includes(use) && Math.max(...kelvins) > 4200)
    offer(
      {
        id: 'light|warm',
        subject: 'light',
        title: 'Make the lamps warmer',
        why: 'Some lamps give cold, bluish light, which suits a workshop. Around 2700 K feels like home.',
      },
      [() => [{ op: 'change', objects: free.map((o) => o.id), lamp_kelvin: 2700 }]],
    )
  else if (free.length > 1 && Math.max(...kelvins) - Math.min(...kelvins) > 700)
    offer(
      {
        id: 'light|same',
        subject: 'light',
        title: 'Give all lamps the same white',
        why: 'Warm and cool lamps side by side make walls look patchy.',
      },
      [() => [{ op: 'change', objects: free.map((o) => o.id), lamp_kelvin: most(kelvins) }]],
    )
  const glass = waysOf(s, room)
      .filter((w) => w.opening.kind === 'window' && !w.next)
      .reduce((n, w) => n + (w.to - w.from) * (w.top - w.bottom), 0),
    walls = light(room.walls.color)
  if (walls < 45 && glass < m2 * 0.12)
    offer(
      {
        id: `light|walls|${room.walls.color}`,
        subject: 'light',
        title: 'Paint the walls lighter',
        why: `The walls are dark and the windows are small (${glass.toFixed(1)} m² for ${m2.toFixed(0)} m² of floor). Light walls pass daylight on into the room.`,
      },
      [() => [{ op: 'finish', rooms, part: 'walls', sample: 'Warm white' }]],
    )

  /* ---------- colours ---------- */
  const cloth = here.filter((o) => KINDS[o.kind].tint && ['Seating', 'Beds'].includes(KINDS[o.kind].group)),
    colour = (o: SceneObject) => o.color ?? KINDS[o.kind].color,
    groups: SceneObject[][] = []
  for (const o of cloth) {
    const g = groups.find((x) => far(colour(x[0]), colour(o)) < 18)
    if (g) g.push(o)
    else groups.push([o])
  }
  const loud = groups.filter((g) => strength(colour(g[0])) > 14)
  if (loud.length > 2) {
    loud.sort((a, b) => b.reduce((n, o) => n + spaceOf(o), 0) - a.reduce((n, o) => n + spaceOf(o), 0))
    const rest = loud.slice(2).flat().filter((o) => !o.locked) // prettier-ignore
    if (rest.length)
      offer(
        {
          id: `colour|many|${loud.map((g) => colour(g[0])).join()}`,
          subject: 'colour',
          title: 'Use fewer strong colours',
          why: `Chairs and sofas come in ${loud.length} strong colours. Two that come back look planned, more look like chance.`,
        },
        [() => [{ op: 'change', objects: rest.map((o) => o.id), color: colour(loud[0][0]) }]],
      )
  }
  const seen = [room.floor.color, room.walls.color, ...cloth.map(colour)]
  if (cloth.length > 0 && !here.some((o) => /plant|whitepot/.test(o.kind)) && seen.every((c) => strength(c) < 22))
    offer(
      {
        id: 'colour|green',
        subject: 'colour',
        title: 'Add something green',
        why: 'Floor, walls and furniture are all soft and neutral. A plant gives the eye a place to rest.',
      },
      [placed('plant'), placed('whitepot')],
    )
  if (far(room.floor.color, room.walls.color) < 9 && !Object.keys(room.own_walls ?? {}).length) {
    const pale = walls > 70
    offer(
      {
        id: `colour|flat|${room.floor.color}|${room.walls.color}`,
        subject: 'colour',
        title: 'Set the walls apart from the floor',
        why: 'They have almost the same colour, so the room looks flat and its edges disappear.',
      },
      [
        () => [
          { op: 'finish', rooms, part: 'walls', sample: pale ? (strength(room.walls.color) > 9 ? 'Clean white' : 'Clay plaster') : 'Warm white' }, // prettier-ignore
        ],
      ],
    )
  }

  /* ---------- materials ---------- */
  const floor: Surface = room.floor,
    finish = (sample: Sample['name']) => () => [{ op: 'finish', rooms, part: 'floor', sample } as Command],
    busy = /cafe|restaurant|commercial/.test(category) || use === 'eating'
  if (floor.material === 'carpet' && (busy || use === 'wet' || use === 'kitchen'))
    offer(
      {
        id: 'floor|carpet',
        subject: 'material',
        title: 'Take a floor that can be mopped',
        why: 'Carpet keeps spills, crumbs and smells. Tiles or stone are clean in a minute.',
      },
      [finish('White porcelain, large')],
    )
  else if (['wood', 'herringbone'].includes(floor.material) && use === 'wet')
    offer(
      {
        id: 'floor|wet',
        subject: 'material',
        title: 'Keep wood out of the wet room',
        why: 'Wood swells and turns grey where water stands on it.',
      },
      [finish('White porcelain, large')],
    )
  else if (
    ((floor.polish ?? 0) > 0.3 || (floor.rough ?? 1) < 0.2) &&
    HARD.includes(floor.material) &&
    (busy || use === 'wet' || use === 'kitchen')
  )
    offer(
      {
        id: 'floor|slip',
        subject: 'material',
        title: 'Take a less shiny floor',
        why: 'Polished stone and tiles get slippery when they are wet. The same floor with a dull surface is safer. Ask the supplier for its slip rating.',
      },
      [() => [{ op: 'finish', rooms, part: 'floor', rough: 0.6, polish: 0 }]],
    )
  if (
    HARD.includes(floor.material) &&
    !here.some((o) => KINDS[o.kind].place === 'flat') &&
    (sofa || has(solid, 'bed').length)
  )
    // prettier-ignore
    offer(
      {
        id: 'floor|rug',
        subject: 'material',
        title: `Lay a rug under the ${sofa ? 'seats' : 'bed'}`,
        why: `${MATERIALS[floor.material].name} is hard and cold underfoot, and sound bounces off it. A rug warms the room and holds the furniture together.`,
      },
      [placed('creamrug'), placed('rug'), placed('juterug')],
    )
  const own = Object.entries(room.own_walls ?? {}),
    kinds = new Set([room.walls, ...own.map(([, w]) => w)].map((w) => `${w.material}${w.color}`))
  if (kinds.size > 3)
    offer(
      {
        id: 'walls|many',
        subject: 'material',
        title: 'Use one finish on most walls',
        why: `There are ${kinds.size} different wall finishes. One special wall stands out only when the others are quiet.`,
      },
      [
        () => {
          const plain = samples('wall').find((x) => x.material === room.walls.material && x.color === room.walls.color)
          return [plain ? { op: 'finish', rooms, part: 'walls', sample: plain.name } : { op: 'finish', rooms, part: 'walls', sample: 'Warm white' }] // prettier-ignore
        },
      ],
    )

  /* ---------- space ---------- */
  const taken = solid.reduce((n, o) => n + spaceOf(o), 0) / m2
  if (taken > 0.5) {
    const extra = loose
      .filter((o) => /Decoration|Seating/.test(KINDS[o.kind].group) && !seats(o))
      .sort((a, b) => spaceOf(b) - spaceOf(a))[0]
    if (extra)
      offer(
        {
          id: `full|${extra.id}`,
          subject: 'space',
          title: `Do without the ${called(extra)}`,
          why: `Furniture takes ${Math.round(taken * 100)}% of the floor. Up to about 40% still feels easy to walk in.`,
        },
        [() => [{ op: 'remove', objects: [extra.id] }]],
      )
  }
  if (use === 'bedroom' && !has(solid, 'wardrobe', 'drawers').length && taken < 0.4)
    offer(
      {
        id: 'space|clothes',
        subject: 'space',
        title: 'Add a place for clothes',
        why: 'There is a bed but no wardrobe or drawers.',
      },
      [placed('slidingwardrobe'), placed('wardrobe'), placed('wooddresser')],
    )
  if (busy && has(solid, 'set').length) {
    const kind = most(has(solid, 'set').map((o) => o.kind)) as Kind,
      list = (scene: Scene) => scene.objects.filter((x) => !s.objects.includes(x))
    const more = list(arrange(s, roomId, [{ kind, count: 0 }]).scene).slice(0, 6)
    // only as many as leave the ways open
    for (let n = more.length; n > 0; n--) {
      const commands = more.slice(0, n).map((o) => add(kind, { x: o.x, z: o.z, rotation: o.rotation })),
        after = tried(s, commands)
      if (!after || trouble(after) > now) continue
      offer(
        {
          id: `space|tables|${n}`,
          subject: 'space',
          title: n > 1 ? `Fit in ${n} more tables` : 'Fit in one more table',
          why: `There is free floor for ${n > 1 ? 'them' : 'it'}, and people can still walk past.`,
        },
        [() => commands],
      )
      break
    }
  } else if (use === 'living' && sofa && taken < 0.14 && m2 > 14 && !has(solid, 'easy').length)
    offer(
      {
        id: 'space|seat',
        subject: 'space',
        title: 'Add an armchair across from the sofa',
        why: `Only ${Math.round(taken * 100)}% of the floor is used. A chair that faces the sofa makes a place to talk.`,
      },
      [placed('armchair', colour(sofa))],
    )

  /* ---------- one style ---------- */
  for (const [role, word] of [
    ['chair', 'chairs'],
    ['stool', 'bar stools'],
    ['night', 'bedside tables'],
    ['hanging', 'hanging lamps'],
  ] as const) {
    const all = has(here, role)
    if (all.length < 3 && role !== 'night') continue
    const main = all.length ? most(all.map((o) => o.kind)) : null,
      odd = all.filter((o) => o.kind !== main && !o.locked)
    if (!main || !odd.length || odd.length > all.length / 2) continue
    offer(
      {
        id: `same|${role}|${main}|${odd.length}`,
        subject: 'style',
        title: `Use one kind of ${word}`,
        why: `Most are the same (${KINDS[main].name.toLowerCase()}), and ${odd.length > 1 ? `${odd.length} are` : 'one is'} different.`,
      },
      [() => [{ op: 'replace', objects: odd.map((o) => o.id), kind: main }]],
    )
  }
  const woods = has(solid, 'low', 'table', 'night', 'wardrobe', 'drawers', 'shelf').filter((o) => {
      const [, a, b] = lab(KINDS[o.kind].color)
      return !KINDS[o.kind].tint && b > 8 && a > 0
    }),
    tones = woods.map((o) => light(KINDS[o.kind].color))
  if (
    woods.length > 2 &&
    Math.max(...tones) - Math.min(...tones) > 38 &&
    ['wood', 'herringbone'].includes(floor.material)
  )
    // prettier-ignore
    offer(
      {
        id: `style|wood|${floor.color}`,
        subject: 'style',
        title: 'Lay a rug between the different woods',
        why: 'The floor and the furniture have very different wood colours. A plain rug between them calms this down.',
      },
      here.some((o) => KINDS[o.kind].place === 'flat') ? [] : [placed('creamrug'), placed('rug')],
    )
  return out
}

/** Reads suggestions that came from an AI. Those that do not hold up in this design are left out. */
export function readTips(raw: unknown, s: Scene): Advice[] {
  const list = (raw as { tips?: unknown } | null)?.tips
  if (!Array.isArray(list)) throw new Error('tips are missing')
  const text = (v: unknown, most: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= most
  return (list as Partial<Advice>[]).slice(0, 8).flatMap((t, i) =>
    text(t?.title, 120) && text(t.why, 600) && Object.hasOwn(SUBJECTS, String(t.subject)) && Array.isArray(t.commands) && tried(s, t.commands) // prettier-ignore
      ? [{ id: `ai|${i}|${t.title}`, subject: t.subject!, title: t.title, why: t.why, commands: t.commands }]
      : [],
  )
}
