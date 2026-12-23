import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Describe } from '../components/Describe'
import { LengthField } from '../components/LengthField'
import { PlanThumb } from '../components/PlanThumb'
import {
  CATEGORIES,
  CATEGORY_KEYS,
  formatArea,
  formatLength,
  isCategory,
  UNIT_NAMES,
  type Category,
  type Units,
} from '../engine/scene'
import { SHOWROOM_NAMES, SHOWROOMS } from '../engine/showrooms'
import { buildScene, FLOOR_SIZE, STARTERS, starterScene } from '../engine/starters'
import { api, messageOf } from '../lib/api'

const STEPS = ['Kind of space', 'Name and units', 'Size and rooms', 'Check and create']
const sizeFor = (c: Category, rooms: number) => (rooms > 1 ? (FLOOR_SIZE[c] ?? STARTERS[c].size) : STARTERS[c].size)

export default function NewProject() {
  const [params] = useSearchParams(),
    kind = params.get('kind'),
    go = useNavigate()
  const [step, setStep] = useState(isCategory(kind) ? 1 : 0),
    [category, setCategory] = useState<Category>(isCategory(kind) ? kind : 'room')
  const [name, setName] = useState(''),
    [units, setUnits] = useState<Units>('m'),
    [own, setOwn] = useState<[number, number, number] | null>(null)
  const [rooms, setRooms] = useState(1),
    [floors, setFloors] = useState(1),
    [furnished, setFurnished] = useState(true)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [floor, setFloor] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null),
    first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else heading.current?.focus()
  }, [step])

  const size = own ?? sizeFor(category, rooms),
    [length, width, height] = size
  const built = useMemo(
    () => buildScene({ category, units, length, width, height, rooms, floors }),
    [category, units, length, width, height, rooms, floors],
  )
  const scene = built.scene && (furnished ? built.scene : { ...built.scene, objects: [] })
  const title = name.trim() || `My ${CATEGORIES[category].toLowerCase().replace('custom', 'space')}`
  const set = (i: number) => (v: number) => setOwn(size.map((x, j) => (i === j ? v : x)) as [number, number, number])
  const create = async (what = { name: title, category, scene }) => {
    if (!what.scene) return
    setBusy(true)
    setError('')
    try {
      const p = await api.createProject({ ...what, scene: what.scene })
      go(`/app/projects/${p.id}`, { replace: true })
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }
  const count = (label: string, value: number, max: number, onPick: (n: number) => void) => (
    <label className="block font-medium">
      {label}
      <select value={value} onChange={(e) => onPick(Number(e.target.value))} className="field mt-1 h-11 font-normal">
        {Array.from({ length: max }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </label>
  )
  const back = step > 0 && (
    <button type="button" className="btn-line" onClick={() => setStep(step - 1)}>
      Back
    </button>
  )
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="wrap grid gap-10 py-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div>
          <Link to="/app" className="text-wine underline">
            Your work
          </Link>
          <h1 className="mt-2 text-4xl">New project</h1>
          <ol className="mt-6 flex gap-2" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} className="flex-1" aria-current={i === step ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={i >= step}
                  onClick={() => setStep(i)}
                  className={`w-full border-t-4 pt-2 text-left text-sm ${i <= step ? 'border-wine' : 'border-line text-mute'}`}
                >
                  <span className={i === step ? 'font-semibold' : 'max-sm:sr-only'}>{s}</span>
                </button>
              </li>
            ))}
          </ol>
          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault()
              if (step < 3) setStep(step + 1)
              else void create()
            }}
          >
            <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none">
              {['What are you designing?', 'What should it be called?', 'How big is it?', 'Ready to create'][step]}
            </h2>
            {step === 0 && (
              <div className="mt-5">
                <Describe units={units} busy={busy} onCreate={(p) => void create(p)} />
                <h3 className="mt-8 text-xl">Or set it up step by step</h3>
              </div>
            )}
            {step === 0 && (
              <fieldset className="mt-5">
                <legend className="sr-only">Kind of space</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {CATEGORY_KEYS.map((c) => (
                    <label
                      key={c}
                      className="cursor-pointer rounded-xl border-2 border-line p-3 hover:bg-blush has-checked:border-wine has-checked:bg-blush has-focus-visible:outline-3 has-focus-visible:outline-coral"
                    >
                      <input
                        type="radio"
                        name="kind"
                        value={c}
                        checked={category === c}
                        onChange={() => {
                          setCategory(c)
                          setOwn(null)
                        }}
                        className="sr-only"
                      />
                      <PlanThumb scene={starterScene(c)} className="mx-auto h-24 w-full" />
                      <span className="mt-2 block font-semibold">{CATEGORIES[c]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {step === 0 && (
              <section className="mt-8" aria-labelledby="ready-made">
                <h3 id="ready-made" className="text-xl">
                  Or start from a finished room
                </h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {(Object.keys(SHOWROOMS) as (keyof typeof SHOWROOMS)[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void create({ name: name.trim() || SHOWROOM_NAMES[k], category: 'room', scene: SHOWROOMS[k]() })
                      }
                      className="overflow-hidden rounded-xl border-2 border-line text-left hover:border-wine"
                    >
                      <img
                        src={`${import.meta.env.BASE_URL}rooms/${k}.webp`}
                        alt=""
                        className="aspect-16/9 w-full bg-stage object-cover"
                      />
                      <span className="block p-3 font-semibold">{SHOWROOM_NAMES[k]}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {step === 1 && (
              <div className="mt-5 max-w-md space-y-6">
                <label className="block font-medium">
                  Name (optional)
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={120}
                    placeholder={title}
                    className="field mt-1 font-normal"
                  />
                </label>
                <fieldset>
                  <legend className="font-medium">Measure in</legend>
                  <div className="mt-2 flex gap-2">
                    {(['ft', 'in', 'm'] as const).map((u) => (
                      <label
                        key={u}
                        className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border border-line px-3 capitalize has-checked:border-wine has-checked:bg-wine has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-coral"
                      >
                        <input
                          type="radio"
                          name="units"
                          checked={units === u}
                          onChange={() => setUnits(u)}
                          className="sr-only"
                        />
                        {UNIT_NAMES[u]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
            {step === 2 && (
              <div className="mt-5 max-w-xl space-y-6">
                <div className="grid gap-4 sm:grid-cols-3">
                  <LengthField label="Length" value={length} units={units} min={1.5} max={60} onChange={set(0)} />
                  <LengthField label="Width" value={width} units={units} min={1.5} max={60} onChange={set(1)} />
                  <LengthField label="Height" value={height} units={units} min={2} max={12} onChange={set(2)} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {count(floors > 1 ? 'Rooms on each floor' : 'Rooms', rooms, 20, setRooms)}
                  {count('Floors', floors, 10, (n) => {
                    setFloors(n)
                    setFloor(0)
                  })}
                </div>
                <p className="text-mute">
                  The size is for the whole floor. You can move walls, add rooms and change everything later.
                </p>
              </div>
            )}
            {step === 3 && (
              <>
                <dl className="mt-5 max-w-xl divide-y divide-line border-y border-line">
                  {[
                    ['Name', title, 1],
                    ['Kind of space', CATEGORIES[category], 0],
                    [
                      'Floor',
                      `${formatLength(length, units)} × ${formatLength(width, units)}, ${formatArea(length * width, units)}`,
                      2,
                    ],
                    ['Height', formatLength(height, units), 2],
                    ['Rooms', floors > 1 ? `${rooms} on each of ${floors} floors` : String(rooms), 2],
                  ].map(([k, v, s]) => (
                    <div key={k} className="flex items-center gap-4 py-2">
                      <dt className="w-32 shrink-0 text-mute">{k}</dt>
                      <dd className="min-w-0 flex-1 break-words">{v}</dd>
                      <button
                        type="button"
                        className="min-h-11 px-2 font-medium text-wine underline"
                        onClick={() => setStep(s as number)}
                        aria-label={`Change ${String(k).toLowerCase()}`}
                      >
                        Change
                      </button>
                    </div>
                  ))}
                </dl>
                <label className="mt-5 flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={furnished}
                    onChange={(e) => setFurnished(e.target.checked)}
                    className="size-5 accent-wine"
                  />
                  Start with furniture in the rooms
                </label>
              </>
            )}
            <p role="alert" className="mt-6 max-w-xl font-medium text-wine empty:hidden">
              {(step >= 2 && built.error) || error}
            </p>
            <div className="mt-8 flex gap-3">
              {back}
              <button className="btn-main min-w-36" disabled={busy || (step >= 2 && !scene)}>
                {step < 3 ? 'Next' : busy ? 'Creating…' : 'Create project'}
              </button>
            </div>
          </form>
        </div>
        <aside className="self-start rounded-2xl bg-blush p-6 lg:sticky lg:top-8" aria-label="First layout">
          {scene ? (
            <PlanThumb scene={scene} level={Math.min(floor, floors - 1)} className="aspect-4/3 w-full" />
          ) : (
            <p className="grid aspect-4/3 place-items-center text-center text-mute">No layout fits yet</p>
          )}
          {floors > 1 && scene && (
            <select
              aria-label="Floor shown"
              value={floor}
              onChange={(e) => setFloor(Number(e.target.value))}
              className="field mt-4 h-11"
            >
              {scene.levels.map((l, i) => (
                <option key={l.name} value={i}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          <p className="mt-4 text-center text-mute">
            {CATEGORIES[category]}, {formatLength(length, units)} × {formatLength(width, units)}
          </p>
        </aside>
      </main>
    </div>
  )
}
