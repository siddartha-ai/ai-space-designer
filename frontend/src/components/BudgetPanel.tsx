// The Budget window: what the design needs, with prices that the person fills in.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Budget } from '../engine/budget'
import {
  GROUPS,
  keptPrice,
  keptQuantity,
  money,
  rowsOf,
  shownPrice,
  shownQuantity,
  toCsv,
  totals,
  unitName,
  type Row,
} from '../engine/quantities'
import type { Scene } from '../engine/scene'
import { fileName, saveFile } from '../lib/save'
import { useBudget } from '../stores/budget'
import { Dialog } from './Dialog'
import { LengthField } from './LengthField'

const SAVE = { saved: 'Saved', waiting: 'Saving…', saving: 'Saving…', failed: 'Not saved' }

/** A number that may be empty. Reports it on Enter or when the person leaves the field. */
function NumberField({
  label,
  value,
  max = 1e9,
  min = 0,
  empty,
  onChange,
  className = '',
}: {
  label: string
  value: number | null
  min?: number
  max?: number
  /** What an empty field means. Without it a number has to be there */
  empty?: () => void
  onChange: (v: number) => void
  className?: string
}) {
  const shown = value === null ? '' : String(value),
    [text, setText] = useState(shown),
    [from, setFrom] = useState(shown),
    [wrong, setWrong] = useState(false)
  if (from !== shown) {
    setFrom(shown)
    setText(shown)
    setWrong(false)
  }
  const apply = () => {
    const t = text.replace(/[\s,]/g, '')
    if (t === shown) {
      setText(shown)
      return setWrong(false)
    }
    if (!t && empty) {
      setWrong(false)
      return empty()
    }
    const v = Number(t)
    if (!t || !/^\d*\.?\d*$/.test(t) || !(v >= min && v <= max)) return setWrong(true)
    setWrong(false)
    setText(String(v))
    onChange(v)
  }
  return (
    <input
      aria-label={label}
      aria-invalid={wrong}
      title={wrong ? `Type a number from ${min} to ${max.toLocaleString('en')}.` : undefined}
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === 'Enter') apply()
        else if (e.key === 'Escape' && text !== shown) {
          e.preventDefault()
          e.stopPropagation()
          setText(shown)
          setWrong(false)
        }
      }}
      className={`field h-10 px-2 text-right tabular-nums aria-invalid:border-wine aria-invalid:bg-blush ${className}`}
    />
  )
}

export default function BudgetPanel({
  scene,
  projectId,
  name,
  onClose,
}: {
  scene: Scene
  projectId: string
  name: string
  onClose: () => void
}) {
  const { id, budget, save, problem, load, change, flush } = useBudget()
  useEffect(() => {
    void load(projectId)
    return () => void useBudget.getState().flush()
  }, [load, projectId])
  return (
    <Dialog title="Quantities and budget" wide onClose={onClose}>
      {budget && id === projectId ? (
        <Table scene={scene} name={name} budget={budget} change={change}>
          <p role="status" aria-label="Saving the budget" className={save === 'failed' ? 'text-wine' : 'text-mute'}>
            {SAVE[save]}
            {save === 'failed' && (
              <button className="ml-2 min-h-11 underline" title={problem} onClick={() => void flush()}>
                Try again
              </button>
            )}
          </p>
          <button className="btn-line" onClick={onClose}>
            Close
          </button>
        </Table>
      ) : problem ? (
        <div className="py-10 text-center">
          <p role="alert">{problem}</p>
          <button className="btn-line mt-4" onClick={() => void load(projectId)}>
            Try again
          </button>
        </div>
      ) : (
        <p className="py-16 text-center text-mute">Loading…</p>
      )}
    </Dialog>
  )
}

function Table({
  scene,
  name,
  budget: b,
  change,
  children,
}: {
  scene: Scene
  name: string
  budget: Budget
  change: (part: Partial<Budget>) => void
  children: ReactNode
}) {
  const rows = useMemo(() => rowsOf(scene, b), [scene, b]),
    sum = totals(rows),
    [error, setError] = useState('')
  const line = (r: Row, part: Budget['lines'][string]) => {
    const next = { ...b.lines[r.key], ...part },
      lines = { ...b.lines }
    if (next.price == null && next.quantity == null) delete lines[r.key]
    else lines[r.key] = next
    change({ lines })
  }
  const extra = (id: string, part: Partial<Budget['extras'][number]>) =>
    change({ extras: b.extras.map((x) => (x.id === id ? { ...x, ...part } : x)) })
  const left = b.limit === null ? null : b.limit - sum.total
  const waste = (k: keyof Budget['waste'], label: string) => (
    <label key={k} className="block font-medium">
      {label}
      <NumberField
        label={label}
        value={b.waste[k]}
        max={100}
        onChange={(v) => change({ waste: { ...b.waste, [k]: v } })}
        className="mt-1 font-normal"
      />
    </label>
  )
  return (
    <div className="grid gap-6 lg:h-[calc(100dvh-150px)] lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-h-0 overflow-y-auto pr-1">
        <p className="mb-4 max-w-[70ch] text-mute">
          Approximate, worked out from the plan. Ask your builder or shop to check before you order.
          {sum.open > 0 && ' Prices start empty: fill in the ones you were quoted.'}
        </p>
        {sum.groups
          .filter((g) => g.group !== 'other')
          .map((g) => (
            <section key={g.group} aria-label={GROUPS[g.group]} className="mb-6">
              <h3 className="flex items-baseline justify-between border-b border-line pb-1 text-lg">
                {GROUPS[g.group]}
                <span className="text-base font-normal tabular-nums">
                  {g.open < g.lines ? money(g.total, b.currency) : ''}
                </span>
              </h3>
              <ul className="divide-y divide-line">
                {rows
                  .filter((r) => r.group === g.group)
                  .map((r) => (
                    <li
                      key={r.key}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_150px_120px_120px]"
                    >
                      <div className="col-span-2 flex min-w-0 items-start gap-3 sm:col-span-1">
                        <span
                          className="mt-1 size-5 shrink-0 rounded border border-black/15"
                          style={{ background: r.color }}
                        />
                        <p className="min-w-0">
                          {r.name}
                          <span className="block text-sm text-mute">
                            {[r.detail, r.note].filter(Boolean).join('. ')}
                            {r.own && (
                              <>
                                {'. Your own quantity. '}
                                <button className="text-wine underline" onClick={() => line(r, { quantity: null })}>
                                  Use the plan
                                </button>
                              </>
                            )}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <NumberField
                          label={`Quantity of ${r.name}, ${r.detail}`}
                          value={shownQuantity(r.quantity, r.unit, scene.units)}
                          empty={() => line(r, { quantity: null })}
                          onChange={(v) => line(r, { quantity: keptQuantity(v, r.unit, scene.units) })}
                          className="w-20"
                        />
                        <span className="text-sm text-mute">{unitName(r.unit, scene.units, r.quantity)}</span>
                      </div>
                      <Price
                        label={`Price of ${r.name}, ${r.detail}`}
                        value={r.price === null ? null : shownPrice(r.price, r.unit, scene.units)}
                        empty={() => line(r, { price: null })}
                        onChange={(v) => line(r, { price: keptPrice(v, r.unit, scene.units) })}
                      />
                      <p className="col-span-2 text-right tabular-nums sm:col-span-1">
                        {r.total === null ? <span className="text-mute">No price</span> : money(r.total, b.currency)}
                      </p>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        <section aria-label={GROUPS.other}>
          <h3 className="border-b border-line pb-1 text-lg">Other costs</h3>
          <ul className="divide-y divide-line">
            {b.extras.map((x) => (
              <li
                key={x.id}
                className="grid grid-cols-2 items-center gap-x-3 gap-y-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_150px_120px_120px]"
              >
                <input
                  aria-label="Name of this cost"
                  className="field col-span-2 h-10 px-3 sm:col-span-1"
                  value={x.name}
                  maxLength={120}
                  onChange={(e) => extra(x.id, { name: e.target.value })}
                  onBlur={() => !x.name.trim() && extra(x.id, { name: 'Other cost' })}
                />
                <NumberField
                  label={`Quantity of ${x.name}`}
                  value={x.quantity}
                  onChange={(quantity) => extra(x.id, { quantity })}
                  className="w-20"
                />
                <Price
                  label={`Price of ${x.name}`}
                  value={x.price}
                  empty={() => extra(x.id, { price: null })}
                  onChange={(price) => extra(x.id, { price })}
                />
                <p className="col-span-2 flex items-center justify-end gap-3 tabular-nums sm:col-span-1">
                  {x.price === null ? '' : money(x.quantity * x.price, b.currency)}
                  <button
                    aria-label={`Remove ${x.name}`}
                    className="grid size-11 place-items-center rounded-lg text-xl hover:bg-blush"
                    onClick={() => change({ extras: b.extras.filter((y) => y.id !== x.id) })}
                  >
                    ×
                  </button>
                </p>
              </li>
            ))}
          </ul>
          <button
            className="btn px-0 text-wine underline"
            disabled={b.extras.length >= 200}
            onClick={() =>
              change({
                extras: [...b.extras, { id: crypto.randomUUID(), name: 'Delivery and work', quantity: 1, price: null }],
              })
            }
          >
            Add another cost
          </button>
        </section>
      </div>
      <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto px-0.5 pb-1" aria-label="Summary">
        <section aria-label="Total" className="rounded-xl bg-blush p-4">
          <p className="text-mute">Estimated total</p>
          <p className="text-3xl font-semibold break-words tabular-nums">{money(sum.total, b.currency)}</p>
          {sum.open > 0 && (
            <p className="mt-1">
              {sum.open} of {rows.length} lines have no price yet, so the real total is higher.
            </p>
          )}
          {left !== null && (
            <p className={`mt-1 font-medium ${left < 0 ? 'text-wine' : ''}`}>
              {left < 0
                ? `${money(-left, b.currency)} over your limit`
                : `${money(left, b.currency)} left of your limit`}
            </p>
          )}
        </section>
        <div className="grid grid-cols-2 gap-3">
          <label className="block font-medium">
            Currency
            <input
              className="field mt-1 h-10 px-3 font-normal"
              maxLength={8}
              placeholder="₹, $, €"
              value={b.currency}
              onChange={(e) => change({ currency: e.target.value.trimStart() })}
            />
          </label>
          <label className="block font-medium">
            Limit
            <NumberField
              label="Limit"
              value={b.limit}
              max={1e12}
              empty={() => change({ limit: null })}
              onChange={(limit) => change({ limit })}
              className="mt-1 font-normal"
            />
          </label>
        </div>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-medium">How quantities are worked out</summary>
          <p className="mb-3 text-mute">Extra for cutting and breakage, in percent:</p>
          <div className="grid grid-cols-2 gap-3">
            {waste('floor', 'Floors')}
            {waste('wall', 'Wall finishes')}
            {waste('paint', 'Paint')}
            {waste('paper', 'Wallpaper')}
            <label className="block font-medium">
              Coats of paint
              <NumberField
                label="Coats of paint"
                value={b.coats}
                min={1}
                max={6}
                onChange={(v) => change({ coats: Math.round(v) })}
                className="mt-1 font-normal"
              />
            </label>
            <label className="block font-medium">
              m² per litre
              <NumberField
                label="m² per litre"
                value={b.coverage}
                min={1}
                max={50}
                onChange={(coverage) => change({ coverage })}
                className="mt-1 font-normal"
              />
            </label>
            <LengthField
              label="Roll width"
              units={scene.units}
              value={b.roll[0]}
              min={0.2}
              max={3}
              onChange={(v) => change({ roll: [v, b.roll[1]] })}
            />
            <LengthField
              label="Roll length"
              units={scene.units}
              value={b.roll[1]}
              min={1}
              max={100}
              onChange={(v) => change({ roll: [b.roll[0], v] })}
            />
          </div>
          <p className="mt-3 text-sm text-mute">
            Doors, windows and stairwells are taken off. Both sides of inside walls are counted. Grout, glue, fittings
            and pattern matching are not.
          </p>
        </details>
        <div className="mt-auto flex flex-wrap items-center gap-3">
          {children}
          <button
            className="btn-main"
            onClick={() =>
              void saveFile(
                fileName(name, 'budget', 'csv'),
                new Blob([toCsv(rows, scene.units, b.currency)], { type: 'text/csv' }),
              ).catch((e: Error) => setError(e.message))
            }
          >
            Download list
          </button>
          {error && (
            <p role="alert" className="w-full text-wine">
              {error}
            </p>
          )}
        </div>
      </aside>
    </div>
  )
}
function Price({
  label,
  ...rest
}: {
  label: string
  value: number | null
  empty: () => void
  onChange: (v: number) => void
}) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-sm text-mute">at</span>
      <NumberField label={label} max={1e12} {...rest} />
    </span>
  )
}
