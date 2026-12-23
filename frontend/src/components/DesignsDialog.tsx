// Three designs for one room beside the one of today. Costs come only from prices that the person filled in.
import { useEffect, useMemo, useState } from 'react'
import type { Budget } from '../engine/budget'
import { area } from '../engine/geometry'
import { propose, type Proposal } from '../engine/proposals'
import { finishName, keptPrice, money, rowsOf, shownPrice, shownQuantity, totals, unitName, type Row } from '../engine/quantities' // prettier-ignore
import { KINDS, type Kind, type Scene } from '../engine/scene'
import { palette, STYLES } from '../engine/styles'
import { spaceOf, stands } from '../engine/use'
import { useBudget } from '../stores/budget'
import { useEditor } from '../stores/editor'
import { Dialog } from './Dialog'
import { Palette } from './IdeasPanel'
import { Price } from './NumberField'
import { PlanThumb } from './PlanThumb'

/** What this room needs by itself, so that the designs can be compared */
const linesFor = (s: Scene, room: string, b: Budget) => {
  const parts = s.partitions.filter((p) => p.room_id === room),
    hosts = [room, ...parts.map((p) => p.id)]
  const alone: Scene = {
    ...s,
    rooms: s.rooms.filter((r) => r.id === room),
    partitions: parts,
    openings: s.openings.filter((o) => hosts.includes(o.host)),
    stairs: s.stairs.filter((x) => x.room_id === room),
    objects: s.objects.filter((o) => o.room_id === room),
  }
  // doors and windows stay the same in every design
  return rowsOf(alone, { ...b, extras: [] }).filter((r) => r.group !== 'openings')
}
const inWords = (list: Kind[]) => {
  const n = new Map<Kind, number>()
  for (const k of list) n.set(k, (n.get(k) ?? 0) + 1)
  return [...n].map(([k, v]) => `${v > 1 ? `${v} × ` : ''}${KINDS[k].name.toLowerCase()}`).join(', ')
}

export default function DesignsDialog({
  scene,
  room,
  onClose,
  onTry,
}: {
  scene: Scene
  room: string
  onClose: () => void
  onTry: (p: Proposal) => void
}) {
  const project = useEditor((s) => s.project)!,
    { budget, load, change } = useBudget(),
    [round, setRound] = useState(0),
    here = scene.rooms.find((r) => r.id === room)!
  useEffect(() => void load(project.id), [load, project.id])
  const list = useMemo(() => propose(scene, room, project.category, round), [scene, room, project.category, round])
  return (
    <Dialog wide title={`Three designs for ${here.name}`} onClose={onClose}>
      <div className="grid gap-x-5 gap-y-8 md:grid-cols-2 xl:grid-cols-4">
        <Card scene={scene} room={room} budget={budget} onPrice={change} title="Your design now" />
        {list.map((p) => (
          <Card
            key={p.key}
            scene={p.scene}
            room={room}
            budget={budget}
            onPrice={change}
            title={p.name}
            proposal={p}
            onTry={() => onTry(p)}
          />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <p className="mr-auto max-w-xl text-sm text-mute">
          The cost counts the floor, walls, ceiling, skirting and furniture of this room, at the prices you fill in.
          Doors, windows, work and delivery are not in it.
        </p>
        <button className="btn-line" onClick={() => setRound(round + 1)}>
          Three others
        </button>
        <button className="btn-main" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}

function Card({
  scene,
  room,
  title,
  budget,
  proposal: p,
  onPrice,
  onTry,
}: {
  scene: Scene
  room: string
  title: string
  budget: Budget | null
  proposal?: Proposal
  onPrice: (part: Partial<Budget>) => void
  onTry?: () => void
}) {
  const r = scene.rooms.find((x) => x.id === room)!,
    mine = scene.objects.filter((o) => o.room_id === room),
    taken = mine.filter(stands).reduce((n, o) => n + spaceOf(o), 0) / area(r.points),
    special = Object.values(r.own_walls ?? {})[0]
  const fact = (name: string, value: string) => (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 py-1.5">
      <dt className="text-mute">{name}</dt>
      <dd>{value}</dd>
    </div>
  )
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <PlanThumb scene={scene} room={room} className="aspect-4/3 w-full rounded-lg bg-stage" />
      <Palette
        colours={
          p
            ? palette(STYLES[p.style])
            : [r.floor.color, r.walls.color, ...mine.filter((o) => KINDS[o.kind].tint).map((o) => o.color ?? KINDS[o.kind].color).slice(0, 3)] // prettier-ignore
        }
      />
      <h3 className="text-xl">{title}</h3>
      {onTry && (
        <button className="btn-main w-full" onClick={onTry}>
          See it in the room
        </button>
      )}
      {p && (
        <div className="space-y-2 text-[15px]">
          <p>{STYLES[p.style].say}</p>
          <p>
            <span className="font-medium">{p.light.name}.</span> {p.light.say}
          </p>
          <p>{p.why.join(' ')}</p>
          {p.left.length > 0 && <p>No place was found for: {inWords(p.left)}.</p>}
        </div>
      )}
      <dl className="divide-y divide-line border-y border-line text-[15px]">
        {fact('Floor', finishName(r.floor))}
        {fact('Walls', finishName(r.walls) + (special ? `, one wall ${finishName(special).toLowerCase()}` : ''))}
        {fact('Furniture', `${mine.length} pieces on ${Math.round(taken * 100)}% of the floor`)}
      </dl>
      {budget && <Cost rows={linesFor(scene, room, budget)} budget={budget} units={scene.units} onPrice={onPrice} />}
    </section>
  )
}

function Cost({
  rows,
  budget: b,
  units,
  onPrice,
}: {
  rows: Row[]
  budget: Budget
  units: Scene['units']
  onPrice: (part: Partial<Budget>) => void
}) {
  const sum = totals(rows),
    priced = rows.length - sum.open
  return (
    <div>
      <p className="font-medium">
        {priced ? `About ${money(sum.total, b.currency)}${sum.open ? ' so far' : ''}` : 'No prices yet'}
      </p>
      <p className="text-sm text-mute">
        {sum.open ? `${sum.open} of ${rows.length} items have no price.` : `All ${rows.length} items have a price.`}
      </p>
      <details>
        <summary className="min-h-10 cursor-pointer py-2 text-wine underline">Fill in prices</summary>
        <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 text-sm">
              <span>
                {r.name}
                <span className="block text-mute">
                  {shownQuantity(r.quantity, r.unit, units)} {unitName(r.unit, units, r.quantity)}
                </span>
              </span>
              <Price
                label={`Price of ${r.name}, ${r.detail}`}
                value={r.price === null ? null : shownPrice(r.price, r.unit, units)}
                empty={() => onPrice({ lines: { ...b.lines, [r.key]: { ...b.lines[r.key], price: null } } })}
                onChange={(v) =>
                  onPrice({ lines: { ...b.lines, [r.key]: { ...b.lines[r.key], price: keptPrice(v, r.unit, units) } } })
                }
              />
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
