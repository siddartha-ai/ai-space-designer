import { useMemo, useRef, useState } from 'react'
import { buildPlan, type Plan } from '../engine/brief'
import { CATEGORIES, formatArea, formatLength, KINDS, type Category, type Scene, type Units } from '../engine/scene'
import { ApiError, messageOf } from '../lib/api'
import { planFor, type Mind } from '../lib/assistant'
import { Room3D } from './Room3D'

const EXAMPLES = [
  'A modern 40 × 30 ft cafe with white marble flooring, beige walls, wooden tables, warm lighting, a reception counter and large glass windows',
  'A cosy bedroom of 5 × 4 m with an oak herringbone floor and navy walls',
  'A Scandinavian living room, 6 by 5 metres',
]

/** A whole furnished design from a description, shown before it is made into a project. */
export function Describe({
  units,
  busy,
  onCreate,
}: {
  units: Units
  busy: boolean
  onCreate: (p: { name: string; category: Category; scene: Scene }) => void
}) {
  const [text, setText] = useState(''),
    [asking, setAsking] = useState(false),
    [error, setError] = useState(''),
    [idea, setIdea] = useState<{ plan: Plan; mind: Mind } | null>(null),
    [variant, setVariant] = useState(0)
  const ctl = useRef<AbortController | null>(null)
  const ask = async (message: string) => {
    if (message.trim().length < 3) return
    const c = (ctl.current = new AbortController())
    setAsking(true)
    setError('')
    try {
      const got = await planFor(message.trim(), units, c.signal)
      if (c.signal.aborted) return
      setIdea(got)
      setVariant(0)
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : messageOf(e))
    } finally {
      if (ctl.current === c) setAsking(false)
    }
  }
  const built = useMemo(() => (idea ? buildPlan(idea.plan, variant) : null), [idea, variant])
  return (
    <section aria-labelledby="describe" className="rounded-2xl border-2 border-line p-5">
      <h3 id="describe" className="text-xl">
        Describe it, and see it furnished
      </h3>
      <div className="mt-3">
        <textarea
          aria-label="Describe your space"
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={EXAMPLES[0]}
          className="field h-auto resize-y py-2"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-main" disabled={asking || !text.trim()} onClick={() => void ask(text)}>
            {asking ? 'Designing…' : idea ? 'Design it again' : 'Design it'}
          </button>
          {asking && (
            <button
              type="button"
              className="min-h-11 text-wine underline"
              onClick={() => {
                ctl.current?.abort()
                setAsking(false)
              }}
            >
              Stop
            </button>
          )}
        </div>
        {!idea && !asking && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Examples">
            {EXAMPLES.slice(1).map((x) => (
              <li key={x}>
                <button
                  type="button"
                  className="min-h-10 rounded-lg border border-line px-3 py-1.5 text-left text-[15px] hover:border-wine"
                  onClick={() => {
                    setText(x)
                    void ask(x)
                  }}
                >
                  {x}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p role="alert" className="mt-3 font-medium text-wine empty:hidden">
          {error || built?.error}
        </p>
      </div>
      {idea && built?.scene && (
        <div className="mt-5" aria-label="Proposal" role="region">
          <div className="relative aspect-4/3 overflow-hidden rounded-xl bg-stage">
            <Room3D
              scene={built.scene}
              low={built.scene.rooms.length > 1}
              label={`${idea.plan.name} in 3D. Drag to turn it.`}
            >
              <p className="absolute inset-0 grid place-items-center">Loading the 3D view…</p>
            </Room3D>
          </div>
          <h4 className="mt-4 text-lg font-semibold">{idea.plan.name}</h4>
          <p className="text-mute">
            {CATEGORIES[idea.plan.category]}, {formatLength(idea.plan.length, idea.plan.units)} ×{' '}
            {formatLength(idea.plan.width, idea.plan.units)},{' '}
            {formatArea(idea.plan.length * idea.plan.width, idea.plan.units)}, {built.scene.objects.length} pieces of
            furniture
          </p>
          <p className="mt-2">{idea.plan.reply}</p>
          {idea.plan.assumed.length > 0 && (
            <>
              <h5 className="mt-3 font-medium">Chosen for you</h5>
              <ul className="list-disc pl-5 text-mute">
                {idea.plan.assumed.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {built.left.length > 0 && (
            <p className="mt-3">
              There was no room for{' '}
              {[...new Set(built.left.flatMap((l) => l.kinds))].map((k) => KINDS[k].name.toLowerCase()).join(', ')}.
            </p>
          )}
          {idea.mind === 'simple' && (
            <p className="mt-3 text-sm text-mute">
              Made without AI, from the words it knows: sizes, floors, walls, furniture, windows and a few styles.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-main"
              disabled={busy}
              onClick={() => onCreate({ name: idea.plan.name, category: idea.plan.category, scene: built.scene! })}
            >
              {busy ? 'Creating…' : 'Create this project'}
            </button>
            <button type="button" className="btn-line" onClick={() => setVariant(variant + 1)}>
              Other layout
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
