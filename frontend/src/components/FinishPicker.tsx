import { useState } from 'react'
import { sameFinish, samples, SHELVES, surfaceOf, type Place } from '../engine/library'
import { CEILINGS, FLOORS, MATERIALS, surface, WALLS, type MaterialKey, type Surface } from '../engine/scene'
import { Colour } from './Colour'
import { Dialog } from './Dialog'
import { percent, Slider } from './Slider'
import { Swatch } from './Swatch'

const LISTS = { floor: FLOORS, wall: WALLS, ceiling: CEILINGS }

/** Everything about the finish of a floor, wall or ceiling: what it is, its colour, shine and pattern. */
export function FinishPicker({
  label,
  place,
  value,
  onChange,
}: {
  label: string
  place: Place
  value: Surface
  onChange: (s: Surface) => void
}) {
  const [open, setOpen] = useState(false),
    tiled = MATERIALS[value.material].tile > 0
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_48px] items-end gap-2">
        <label className="font-medium">
          {label}
          <select
            aria-label={label}
            value={value.material}
            onChange={(e) => onChange(surface(e.target.value as MaterialKey))}
            className="field mt-1 h-11 font-normal"
          >
            {LISTS[place].map((m) => (
              <option key={m} value={m}>
                {MATERIALS[m].name}
              </option>
            ))}
          </select>
        </label>
        <Colour value={value.color} label={`${label} colour`} onPick={(color) => onChange({ ...value, color })} />
      </div>
      <button className="min-h-10 text-wine underline" onClick={() => setOpen(true)}>
        Browse finishes
        <span className="sr-only"> for {label.toLowerCase()}</span>
      </button>
      <details className="rounded-lg border border-line px-3">
        <summary className="flex min-h-11 items-center">Shine and pattern</summary>
        <div className="space-y-2 pb-3">
          <Slider
            label="Roughness"
            value={value.rough ?? 0.5}
            min={0.05}
            max={1}
            step={0.05}
            show={(v) => (value.rough == null && v === 0.5 ? 'As the material' : percent(v))}
            onDone={(rough) => onChange({ ...value, rough })}
          />
          <Slider
            label="Reflection"
            value={value.polish ?? 0}
            min={0}
            max={1}
            step={0.05}
            show={(v) => (v ? percent(v) : 'None added')}
            onDone={(polish) => onChange({ ...value, polish })}
          />
          {tiled ? (
            <Slider
              label="Tile size"
              value={value.tile_cm}
              min={5}
              max={180}
              step={5}
              show={(v) => `${v} cm`}
              onDone={(tile_cm) => onChange({ ...value, tile_cm })}
            />
          ) : (
            <Slider
              label="Pattern size"
              value={value.scale ?? 1}
              min={0.25}
              max={3}
              step={0.05}
              show={percent}
              onDone={(scale) => onChange({ ...value, scale })}
            />
          )}
          {(value.rough != null || !!value.polish || (value.scale ?? 1) !== 1) && (
            <button
              className="min-h-10 text-wine underline"
              onClick={() => onChange({ ...surface(value.material, value.color), tile_cm: value.tile_cm })}
            >
              Back to how it usually is
            </button>
          )}
        </div>
      </details>
      {open && (
        <Shelves
          label={label}
          place={place}
          value={value}
          onClose={() => setOpen(false)}
          onPick={(s) => {
            onChange(s)
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}

function Shelves({
  label,
  place,
  value,
  onPick,
  onClose,
}: {
  label: string
  place: Place
  value: Surface
  onPick: (s: Surface) => void
  onClose: () => void
}) {
  const [find, setFind] = useState(''),
    [shelf, setShelf] = useState('')
  const found = samples(place, shelf, find),
    kinds = SHELVES.filter((s) => samples(place, s).length)
  return (
    <Dialog title={`Finishes: ${label.toLowerCase()}`} wide onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Search finishes"
          placeholder="Search finishes"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          className="field h-11 w-full sm:w-64"
        />
        <select
          aria-label="Kind of finish"
          value={shelf}
          onChange={(e) => setShelf(e.target.value)}
          className="field h-11 w-full sm:w-56"
        >
          <option value="">Every kind</option>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button className="btn-line ml-auto" onClick={onClose}>
          Close
        </button>
      </div>
      {found.length ? (
        <ul
          aria-label="Finishes"
          className="mt-4 grid max-h-[62vh] grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 overflow-y-auto p-1"
        >
          {found.map((s) => (
            <li key={s.name}>
              <button
                aria-pressed={sameFinish(value, s)}
                onClick={() => onPick(surfaceOf(s))}
                className="w-full overflow-hidden rounded-lg border border-line text-left hover:border-wine aria-pressed:border-wine aria-pressed:ring-2 aria-pressed:ring-wine"
              >
                <Swatch surface={s} size={256} className="aspect-square w-full" />
                <span className="block px-2 py-1.5 text-sm leading-tight font-medium">{s.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4">Nothing found. Try a shorter word, such as “oak”.</p>
      )}
    </Dialog>
  )
}
