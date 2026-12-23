import { useCallback, useEffect, useRef, useState } from 'react'
import { LIBRARY } from '../engine/library'
import {
  applyReading,
  PARTS,
  partsIn,
  SURE_NAMES,
  type Choice,
  type PartOf,
  type Reading,
  type SeenFinish,
  type Sure,
} from '../engine/reading'
import { KINDS, type Kind, type Scene } from '../engine/scene'
import { api, ApiError, messageOf, type Reference, type Subject } from '../lib/api'
import { lookAt, type Mind } from '../lib/assistant'
import { useEditor } from '../stores/editor'

const SUBJECTS: [Subject, string][] = [
  ['room', 'A room'],
  ['furniture', 'Furniture'],
  ['material', 'A material'],
  ['other', 'Something else'],
]
const TYPES = ['image/jpeg', 'image/png', 'image/webp'],
  MOST = 15_000_000

/** Pictures that somebody likes, and what the design can take from them. */
export function PhotosPanel({ room }: { room?: string }) {
  const project = useEditor((s) => s.project!.id)
  const [list, setList] = useState<Reference[] | null>(null),
    [subject, setSubject] = useState<Subject>('room'),
    [sending, setSending] = useState<{ name: string; part: number } | null>(null),
    [error, setError] = useState(''),
    [open, setOpen] = useState<string | null>(null),
    [over, setOver] = useState(false)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => {
    let live = true
    api.references(project).then(
      (r) => live && setList(r),
      (e) => live && setError(messageOf(e)),
    )
    return () => {
      live = false
      stop.current?.abort()
    }
  }, [project])

  const send = async (files: Iterable<File>) => {
    setError('')
    const ctl = (stop.current = new AbortController())
    for (const f of files) {
      if (!TYPES.includes(f.type)) {
        setError(`${f.name} is not a JPEG, PNG or WebP picture.`)
        continue
      }
      if (f.size > MOST) {
        setError(`${f.name} is larger than 15 MB.`)
        continue
      }
      const name = f.name.replace(/\.\w+$/, '').slice(0, 120) || 'Picture'
      setSending({ name, part: 0 })
      try {
        const r = await api.addReference(
          project,
          f,
          { name, subject },
          (part) => setSending({ name, part }),
          ctl.signal,
        )
        setList((l) => [r, ...(l ?? [])])
      } catch (e) {
        if (ctl.signal.aborted) break
        setError(messageOf(e))
      }
    }
    setSending(null)
  }
  const shown = list?.find((r) => r.id === open)
  if (shown)
    return (
      <Look
        key={shown.id}
        reference={shown}
        room={room}
        onBack={() => setOpen(null)}
        onRead={(reading) => setList((l) => l!.map((r) => (r.id === shown.id ? { ...r, reading } : r)))}
        onRemove={async () => {
          try {
            await api.deleteReference(shown.id)
            setOpen(null)
            setList((l) => l!.filter((r) => r.id !== shown.id))
          } catch (e) {
            setError(messageOf(e))
            setOpen(null)
          }
        }}
      />
    )
  return (
    <section
      aria-label="Reference pictures"
      className={`flex-1 space-y-4 overflow-y-auto p-3 ${over ? 'bg-blush' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void send([...e.dataTransfer.files])
      }}
    >
      <p>Add a picture of a room you like. Its floor, walls, light and furniture can be brought into your room.</p>
      <label className="block text-sm text-mute">
        The picture shows
        <select
          className="field mt-1 h-11 text-base text-ink"
          value={subject}
          onChange={(e) => setSubject(e.target.value as Subject)}
        >
          {SUBJECTS.map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {sending ? (
        <div className="rounded-lg border border-line p-3">
          <p className="truncate">Sending {sending.name}</p>
          <progress className="mt-2 h-2 w-full accent-wine" value={sending.part} aria-label="Sent so far" />
          <button className="min-h-10 text-wine underline" onClick={() => stop.current?.abort()}>
            Stop
          </button>
        </div>
      ) : (
        <label className="btn-main w-full cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-coral">
          Add a picture
          <input
            type="file"
            accept={TYPES.join(',')}
            multiple
            className="sr-only"
            onChange={(e) => {
              void send([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </label>
      )}
      <p role="alert" className="font-medium text-wine empty:hidden">
        {error}
      </p>
      {list?.length ? (
        <ul className="grid grid-cols-2 gap-2" aria-label="Your pictures">
          {list.map((r) => (
            <li key={r.id}>
              <button
                className="w-full overflow-hidden rounded-lg border border-line text-left hover:border-wine"
                onClick={() => setOpen(r.id)}
              >
                <img src={api.referenceUrl(r.id)} alt="" className="aspect-4/3 w-full bg-stage object-cover" />
                <span className="block truncate px-2 py-1.5 text-sm">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        list && <p className="text-sm text-mute">JPEG, PNG or WebP, up to 15 MB. You can also drop pictures here.</p>
      )}
    </section>
  )
}

function Look({
  reference,
  room,
  onBack,
  onRead,
  onRemove,
}: {
  reference: Reference
  room?: string
  onBack: () => void
  onRead: (r: Reading) => void
  onRemove: () => void
}) {
  const [reading, setReading] = useState<Reading | null>(reference.reading),
    [mind, setMind] = useState<Mind>('ai'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [sure, setSure] = useState(false)
  const ctl = useRef<AbortController | null>(null)
  const read = useCallback(async () => {
    const c = (ctl.current = new AbortController())
    setBusy(true)
    setError('')
    try {
      const got = await lookAt(reference, c.signal)
      if (c.signal.aborted) return
      setReading(got.reading)
      setMind(got.mind)
      if (got.mind === 'ai' && !reference.reading) onRead(got.reading)
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : messageOf(e))
    } finally {
      if (ctl.current === c) setBusy(false)
    }
  }, [reference, onRead])
  useEffect(() => () => ctl.current?.abort(), [])
  return (
    <section aria-label="Picture" className="flex-1 space-y-4 overflow-y-auto p-3">
      <div className="flex items-center justify-between">
        <button className="min-h-10 text-wine underline" onClick={onBack}>
          All pictures
        </button>
        {sure ? (
          <span className="flex gap-3">
            <button className="min-h-10 font-medium text-wine underline" onClick={onRemove}>
              Yes, remove
            </button>
            <button className="min-h-10 underline" onClick={() => setSure(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button className="min-h-10 text-wine underline" onClick={() => setSure(true)}>
            Remove
          </button>
        )}
      </div>
      <img src={api.referenceUrl(reference.id)} alt={reference.name} className="w-full rounded-lg bg-stage" />
      {reading ? (
        room ? (
          <Proposal reading={reading} room={room} mind={mind} />
        ) : (
          <p>Add a room first, then use the picture in it.</p>
        )
      ) : busy ? (
        <p className="flex items-center justify-between text-mute" role="status">
          Looking at the picture…
          <button
            className="min-h-10 px-2 text-wine underline"
            onClick={() => {
              ctl.current?.abort()
              setBusy(false)
            }}
          >
            Stop
          </button>
        </p>
      ) : (
        <button className="btn-main w-full" onClick={() => void read()}>
          See what it shows
        </button>
      )}
      <p role="alert" className="font-medium text-wine empty:hidden">
        {error}
      </p>
    </section>
  )
}

const count = (list: Kind[]) => {
  const n = new Map<Kind, number>()
  for (const k of list) n.set(k, (n.get(k) ?? 0) + 1)
  return [...n].map(([k, v]) => `${v > 1 ? `${v} × ` : ''}${KINDS[k].name.toLowerCase()}`).join(', ')
}
/** What was seen, what to take over, and a try-out in the real room before anything is kept. */
function Proposal({ reading, room, mind }: { reading: Reading; room: string; mind: Mind }) {
  const there = partsIn(reading),
    scene = useEditor((s) => s.scene)!,
    before = useEditor((s) => s.before)
  const { change, commit, cancel, flush } = useEditor.getState()
  const mine = (before ?? scene).objects.filter((o) => o.room_id === room && !o.locked).length
  const [choice, setChoice] = useState<Choice>({
      parts: there,
      // guesses are offered, but not taken over unasked
      without: reading.furniture.flatMap((f, i) => (f.sure === 'guess' ? [i] : [])),
      clear: true,
      variant: 0,
    }),
    [trial, setTrial] = useState<{ after: Scene; left: Kind[] } | null>(null),
    [old, setOld] = useState(false),
    [kept, setKept] = useState(false)
  // Escape, undo or a change by hand ends the try-out
  const trying = !!trial && !!before && (scene === trial.after || (old && scene === before))
  const live = useRef(false)
  useEffect(() => {
    live.current = trying
  }, [trying])
  useEffect(() => () => void (live.current && useEditor.getState().cancel()), [])

  const show = (next: Choice) => {
    const base = useEditor.getState().before ?? useEditor.getState().scene!,
      { scene: after, left } = applyReading(base, room, reading, next)
    setTrial({ after, left })
    setOld(false)
    change(after, true)
  }
  const pick = (part: Partial<Choice>) => {
    const next = { ...choice, ...part }
    setChoice(next)
    setKept(false)
    if (trying) show(next)
  }
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const compare = (on: boolean) => {
    if (!trial || !before) return
    setOld(on)
    change(on ? before : trial.after, true)
  }
  const box = 'mt-1 size-4 shrink-0 accent-wine'
  return (
    <div className="space-y-4">
      {mind === 'simple' && (
        <p className="rounded-lg bg-blush p-3 text-sm">
          Without AI only the colours can be read. Check the floor and walls before you keep them.
        </p>
      )}
      <div>
        {reading.style && (
          <p>
            <span className="font-semibold">{reading.space}.</span> {reading.style}
          </p>
        )}
        <ul className="mt-2 flex gap-1" aria-label="Colours in the picture">
          {reading.palette.map((c) => (
            <li key={c} className="h-7 flex-1 rounded border border-line" style={{ background: c }} title={c}>
              <span className="sr-only">{c}</span>
            </li>
          ))}
        </ul>
      </div>
      <fieldset>
        <legend className="font-semibold">Take over</legend>
        <ul className="mt-1 divide-y divide-line">
          {PARTS.filter(([p]) => there.includes(p)).map(([p, name]) => (
            <li key={p} className="py-2">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  className={box}
                  checked={choice.parts.includes(p)}
                  onChange={() => pick({ parts: flip(choice.parts, p) })}
                />
                <span className="font-medium">{name}</span>
              </label>
              <Detail part={p} reading={reading} />
              {p === 'furniture' && choice.parts.includes(p) && (
                <ul className="mt-1 ml-6 space-y-1" aria-label="Furniture in the picture">
                  {reading.furniture.map((f, i) =>
                    f.kind ? (
                      <li key={i}>
                        <label className="flex cursor-pointer items-start gap-2 text-[15px]">
                          <input
                            type="checkbox"
                            className={box}
                            checked={!choice.without.includes(i)}
                            onChange={() => pick({ without: flip(choice.without, i) })}
                          />
                          <span>
                            {f.count > 1 && `${f.count} × `}
                            {KINDS[f.kind].name}
                            <Mark sure={f.sure} />
                            <span className="block text-sm text-mute">{f.text}</span>
                          </span>
                        </label>
                      </li>
                    ) : (
                      <li key={i} className="ml-6 text-sm text-mute">
                        {f.text}: we have nothing like it
                      </li>
                    ),
                  )}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {there.includes('furniture') && choice.parts.includes('furniture') && mine > 0 && (
          <label className="flex cursor-pointer items-start gap-2 border-t border-line pt-2 text-[15px]">
            <input
              type="checkbox"
              className={box}
              checked={choice.clear}
              onChange={() => pick({ clear: !choice.clear })}
            />
            Take away the {mine} pieces that are in the room now
          </label>
        )}
      </fieldset>
      {reading.unclear.length > 0 && (
        <div>
          <h3 className="font-semibold">What to know</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-mute">
            {reading.unclear.map((u) => (
              <li key={u}>{u}</li>
            ))}
            <li>The nearest finishes and furniture we have are used, so it will not be an exact copy.</li>
          </ul>
        </div>
      )}
      <div className="sticky bottom-0 -mx-3 space-y-2 border-t border-line bg-white p-3">
        {trying ? (
          <>
            <p role="status" className="text-[15px]">
              This is a try-out. Nothing is saved yet.
              {trial.left.length > 0 && ` No room for: ${count(trial.left)}.`}
            </p>
            <div className="flex gap-2">
              <button
                className="btn-main flex-1 px-2"
                onClick={() => {
                  if (old) change(trial.after, true)
                  commit()
                  setTrial(null)
                  setKept(true)
                }}
              >
                Keep it
              </button>
              <button
                className="btn-line flex-1 px-2"
                onClick={() => {
                  cancel()
                  setTrial(null)
                }}
              >
                Put it back
              </button>
            </div>
            <div className="flex justify-between">
              <button className="min-h-10 text-wine underline" aria-pressed={old} onClick={() => compare(!old)}>
                {old ? 'See the new one' : 'See how it was'}
              </button>
              {choice.parts.includes('furniture') && there.includes('furniture') && (
                <button className="min-h-10 text-wine underline" onClick={() => pick({ variant: choice.variant + 1 })}>
                  Other layout
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            {kept && <p role="status">Done. You can still undo it.</p>}
            <button
              className="btn-main w-full"
              disabled={!choice.parts.length}
              onClick={async () => {
                commit()
                await flush()
                show(choice)
              }}
            >
              Try it in the room
            </button>
          </>
        )}
      </div>
    </div>
  )
}
const Mark = ({ sure }: { sure: Sure }) => (
  <span
    className={`ml-1.5 rounded px-1.5 py-px text-xs whitespace-nowrap ${sure === 'sure' ? 'bg-wine text-white' : sure === 'likely' ? 'bg-blush' : 'border border-line text-mute'}`}
  >
    {SURE_NAMES[sure]}
  </span>
)
function Detail({ part, reading }: { part: PartOf; reading: Reading }) {
  const line = (f: SeenFinish, prefix = '') => (
    <p key={prefix} className="ml-6 flex items-start gap-2 text-[15px]">
      <span
        aria-hidden
        className="mt-1 size-4 shrink-0 rounded border border-line"
        style={{ background: f.color ?? LIBRARY.find((s) => s.name === f.sample)!.color }}
      />
      <span>
        {prefix}
        {f.sample}
        <Mark sure={f.sure} />
        <span className="block text-sm text-mute">{f.text}</span>
      </span>
    </p>
  )
  if (part === 'floor') return line(reading.floor!)
  if (part === 'walls')
    return (
      <>
        {reading.walls && line(reading.walls)}
        {reading.accent && line(reading.accent, 'One wall: ')}
      </>
    )
  if (part === 'ceiling') {
    const more = [reading.cove && 'hidden light strip', reading.downlights && 'small spots'].filter(Boolean).join(', ')
    return (
      <>
        {reading.ceiling && line(reading.ceiling)}
        {more && <p className="ml-6 text-sm text-mute">With {more}</p>}
      </>
    )
  }
  if (part === 'light')
    return (
      <p className="ml-6 text-[15px]">
        {reading.light!.text}
        <Mark sure={reading.light!.sure} />
      </p>
    )
  return null
}
