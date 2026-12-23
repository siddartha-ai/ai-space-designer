// The Ideas tab: tips for a room, ten styles to try on, three designs to compare, and a check of the whole building.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { advise, SUBJECTS, tried, type Advice } from '../engine/advice'
import { checkBuilding, NOT_A_RULING, TOPICS, type Finding, type Topic } from '../engine/building'
import { describe } from '../engine/commands'
import type { Proposal } from '../engine/proposals'
import { KINDS, type Kind } from '../engine/scene'
import { ALL_PARTS, palette, restyle, STYLE_KEYS, STYLES, type StyleKey, type StyleParts } from '../engine/styles'
import { messageOf } from '../lib/api'
import { findMind, tipsFor, type Mind } from '../lib/assistant'
import { useEditor } from '../stores/editor'
import { useIdeas } from '../stores/ideas'
import { TryBar, useTrial } from './Trial'

const DesignsDialog = lazy(() => import('./DesignsDialog'))
const PARTS = { tips: 'Tips', styles: 'Styles', designs: 'Designs', check: 'Check' } as const
type Part = keyof typeof PARTS

export function IdeasPanel({ room }: { room?: string }) {
  const [part, setPart] = useState<Part>('tips'),
    rooms = useEditor((s) => s.scene!.rooms),
    level = useEditor((s) => s.level),
    here = rooms.filter((r) => r.level === level),
    select = useEditor((s) => s.select)
  return (
    <section aria-label="Ideas" className="flex min-h-0 flex-1 flex-col">
      <div role="group" aria-label="Kind of ideas" className="flex gap-1 px-3 pt-3">
        {(Object.keys(PARTS) as Part[]).map((p) => (
          <button
            key={p}
            aria-pressed={part === p}
            onClick={() => setPart(p)}
            className="min-h-10 grow rounded-lg border border-line px-1.5 text-[15px] aria-pressed:border-wine aria-pressed:bg-blush aria-pressed:font-medium"
          >
            {PARTS[p]}
          </button>
        ))}
      </div>
      {part !== 'check' && here.length > 1 && (
        <label className="block px-3 pt-3 text-sm text-mute">
          For this room
          <select
            className="field mt-1 h-11 text-base text-ink"
            value={room}
            onChange={(e) => select({ type: 'room', id: e.target.value })}
          >
            {here.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {part === 'check' ? (
        <Check />
      ) : !room ? (
        <p className="p-3">Add a room first.</p>
      ) : part === 'tips' ? (
        <Tips key={room} room={room} />
      ) : part === 'styles' ? (
        <Styles key={room} room={room} />
      ) : (
        <Designs key={room} room={room} />
      )}
    </section>
  )
}

/* ---------- tips ---------- */
function Tips({ room }: { room: string }) {
  const project = useEditor((s) => s.project)!,
    { base, trial, ...t } = useTrial<{ id: string }>(),
    { down, ai, open, setDown, setAi } = useIdeas(),
    change = useEditor((s) => s.change)
  const [mind, setMind] = useState<Mind>('simple'),
    [busy, setBusy] = useState(false),
    [said, setSaid] = useState(''),
    [error, setError] = useState('')
  const ctl = useRef<AbortController | null>(null)
  useEffect(() => {
    let live = true
    open(project.id)
    void findMind().then((m) => live && setMind(m))
    return () => {
      live = false
      ctl.current?.abort()
    }
  }, [project.id, open])
  const found = useMemo(() => advise(base, room, project.category), [base, room, project.category]),
    // a change made since can be in the way of what the AI had in mind
    smart = useMemo(() => (ai[room] ?? []).filter((a) => tried(base, a.commands)), [ai, room, base]),
    all = [...smart, ...found],
    mark = (a: Advice) => `${room}|${a.id}`,
    list = all.filter((a) => !down.includes(mark(a))),
    away = all.length - list.length

  const accept = (a: Advice) => {
    if (trial?.id === a.id) t.keep()
    else {
      t.drop()
      change((s) => tried(s, a.commands) ?? s)
    }
    setAi(room, smart.filter((x) => x.id !== a.id)) // prettier-ignore
    setSaid(`Done: ${a.title}. You can still undo it.`)
  }
  const refuse = (a: Advice) => {
    if (trial?.id === a.id) t.drop()
    setDown([...down, mark(a)])
    setSaid('')
  }
  const ask = async () => {
    const c = (ctl.current = new AbortController())
    t.drop()
    setBusy(true)
    setError('')
    setSaid('')
    try {
      const got = await tipsFor({ project: project.id, scene: base, room, known: all.map((a) => a.title) }, c.signal)
      if (c.signal.aborted) return
      if (got) {
        setAi(room, [...got.map((a) => ({ ...a, id: `${a.id}|${Date.now()}` })), ...smart])
        if (!got.length) setSaid('The AI found nothing to add.')
      } else setMind('simple')
    } catch (e) {
      if (!c.signal.aborted) setError(messageOf(e))
    } finally {
      if (ctl.current === c) setBusy(false)
    }
  }
  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-3">
      <p role="status" className="empty:hidden">
        {said}
      </p>
      {list.length ? (
        <ul aria-label="Tips" className="space-y-3">
          {list.map((a) => {
            const shown = trial?.id === a.id
            return (
              <li key={a.id} className={`rounded-lg border p-3 ${shown ? 'border-wine' : 'border-line'}`}>
                <p className="text-sm text-mute">
                  {SUBJECTS[a.subject]}
                  {a.id.startsWith('ai|') && ', from the AI'}
                </p>
                <h3 className="font-semibold">{a.title}</h3>
                <p className="mt-1 text-[15px]">{a.why}</p>
                <ul className="mt-2 text-sm text-mute" aria-label="What changes">
                  {[...new Set(a.commands.map((c) => describe(c, base)))].slice(0, 5).map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <div className="mt-2 flex gap-2">
                  <button className="btn-main flex-1 px-2" onClick={() => accept(a)}>
                    Accept
                  </button>
                  <button className="btn-line flex-1 px-2" onClick={() => refuse(a)}>
                    No, thanks
                  </button>
                </div>
                <button
                  className="mt-1 min-h-10 text-wine underline"
                  aria-pressed={shown}
                  onClick={() =>
                    shown ? t.drop() : void t.show((s) => ({ id: a.id, after: tried(s, a.commands) ?? s }))
                  }
                >
                  {shown ? 'Stop the preview' : 'See it in the room first'}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p>{away ? 'You have been through all tips for this room.' : 'Nothing stands out. This room works well.'}</p>
      )}
      {away > 0 && (
        <button
          className="min-h-10 text-wine underline"
          onClick={() => setDown(down.filter((d) => !d.startsWith(`${room}|`)))}
        >
          Bring back {away} {away > 1 ? 'tips' : 'tip'} you turned down
        </button>
      )}
      {mind === 'ai' &&
        (busy ? (
          <p className="flex items-center justify-between text-mute" role="status">
            The AI is looking at the room…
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
          <button className="btn-line w-full" onClick={() => void ask()}>
            Ask the AI for more
          </button>
        ))}
      <p role="alert" className="font-medium text-wine empty:hidden">
        {error}
      </p>
    </div>
  )
}

/* ---------- styles ---------- */
const CHOICES: [keyof StyleParts, string][] = [
  ['surfaces', 'Floor, walls and ceiling'],
  ['colours', 'Colours of the furniture'],
  ['furniture', 'Swap furniture for pieces in this style'],
  ['light', 'Light'],
]
const several = (list: Kind[]) => [...new Set(list.map((k) => KINDS[k].name.toLowerCase()))].join(', ')
function Styles({ room }: { room: string }) {
  const { trial, base, ...t } = useTrial<{ key: StyleKey; kept: Kind[] }>(),
    [parts, setParts] = useState(ALL_PARTS),
    [all, setAll] = useState(false),
    [done, setDone] = useState('')
  const show = (key: StyleKey, p = parts, every = all) => {
    setDone('')
    void t.show((s) => {
      const { scene, kept } = restyle(s, every ? s.rooms.map((r) => r.id) : [room], key, p)
      return { key, kept, after: scene }
    })
  }
  const none = !Object.values(parts).some(Boolean)
  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        <p>
          Pick a style to see it in your room. Its size, walls, doors and windows stay, and furniture keeps its place.
        </p>
        <ul className="space-y-2" aria-label="Styles">
          {STYLE_KEYS.map((k) => (
            <li key={k}>
              <button
                aria-pressed={trial?.key === k}
                disabled={none}
                onClick={() => show(k)}
                className="w-full rounded-lg border border-line p-2.5 text-left hover:border-wine disabled:opacity-50 aria-pressed:border-wine aria-pressed:bg-blush"
              >
                <Palette colours={palette(STYLES[k])} />
                <span className="mt-2 block font-semibold">{STYLES[k].name}</span>
                <span className="block text-sm text-mute">{STYLES[k].say}</span>
              </button>
            </li>
          ))}
        </ul>
        <fieldset>
          <legend className="font-semibold">Change these</legend>
          {CHOICES.map(([k, name]) => (
            <label key={k} className="flex cursor-pointer items-start gap-2 py-1.5">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-wine"
                checked={parts[k]}
                onChange={() => {
                  const next = { ...parts, [k]: !parts[k] }
                  setParts(next)
                  if (trial) show(trial.key, next)
                }}
              />
              {name}
            </label>
          ))}
          {base.rooms.length > 1 && (
            <label className="mt-1 flex cursor-pointer items-start gap-2 border-t border-line py-2">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-wine"
                checked={all}
                onChange={() => {
                  setAll(!all)
                  if (trial) show(trial.key, parts, !all)
                }}
              />
              In all {base.rooms.length} rooms
            </label>
          )}
        </fieldset>
      </div>
      {(trial || done) && (
        <div className="border-t border-line p-3">
          {trial ? (
            <TryBar
              old={t.old}
              note={trial.kept.length ? `No place for another ${several(trial.kept)}, so that stays.` : ''}
              onCompare={t.compare}
              onDrop={t.drop}
              onKeep={() => {
                setDone(STYLES[trial.key].name)
                t.keep(true)
              }}
            />
          ) : (
            <p role="status">Your room is {done} now. You can still undo it.</p>
          )}
        </div>
      )}
    </>
  )
}
export const Palette = ({ colours }: { colours: string[] }) => (
  <span className="flex h-7 overflow-hidden rounded border border-line" aria-hidden>
    {colours.map((c, i) => (
      <span key={i} className={i < 2 ? 'flex-2' : 'flex-1'} style={{ background: c }} />
    ))}
  </span>
)

/* ---------- three designs ---------- */
function Designs({ room }: { room: string }) {
  const { base, trial, ...t } = useTrial<{ proposal: Proposal }>(),
    [open, setOpen] = useState(false),
    [done, setDone] = useState('')
  const name = base.rooms.find((r) => r.id === room)?.name
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3">
      <p>
        Get three different designs for {name}, each with its own arrangement, materials and light. Compare them side by
        side with what you have now.
      </p>
      <p className="text-sm text-mute">
        Nothing changes until you keep one, and then your design of today stays in the history.
      </p>
      {done && !trial && <p role="status">{done} is your design now. You can still undo it.</p>}
      <button
        className={trial ? 'btn-line w-full' : 'btn-main w-full'}
        onClick={() => {
          t.drop()
          setDone('')
          setOpen(true)
        }}
      >
        {trial ? 'Back to the three designs' : 'Make three designs'}
      </button>
      {trial && (
        <div className="rounded-lg border border-wine p-3">
          <h3 className="font-semibold">{trial.proposal.name}</h3>
          <p className="mb-3 text-[15px]">{trial.proposal.light.say}</p>
          <TryBar
            old={t.old}
            onCompare={t.compare}
            onDrop={t.drop}
            onKeep={() => {
              setDone(trial.proposal.name)
              t.keep(true)
            }}
          />
        </div>
      )}
      {open && (
        <Suspense fallback={null}>
          <DesignsDialog
            scene={base}
            room={room}
            onClose={() => setOpen(false)}
            onTry={(proposal) => {
              setOpen(false)
              void t.show(() => ({ proposal, after: proposal.scene }))
            }}
          />
        </Suspense>
      )}
    </div>
  )
}

/* ---------- the check ---------- */
function Check() {
  const now = useEditor((s) => s.before ?? s.scene)!,
    category = useEditor((s) => s.project!.category),
    { change, select, setLevel } = useEditor.getState(),
    [note, setNote] = useState('')
  const found = useMemo(() => checkBuilding(now, category), [now, category]),
    problems = found.filter((f) => f.level === 'problem').length,
    looks = found.length - problems
  const show = (f: Finding) => {
    const r = now.rooms.find((x) => x.id === f.room)
    if (!r) return
    setLevel(r.level)
    select({ type: 'room', id: r.id })
  }
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3">
      <p className="font-semibold" role="status">
        {found.length
          ? [
              problems && `${problems} ${problems > 1 ? 'problems' : 'problem'}`,
              looks && `${looks} ${looks > 1 ? 'things' : 'thing'} to look at`,
            ]
              .filter(Boolean)
              .join(' and ')
          : 'These checks found nothing to point out.'}
      </p>
      <p className="rounded-lg bg-blush p-3 text-sm">{NOT_A_RULING}</p>
      {note && <p role="status">{note}</p>}
      {(Object.keys(TOPICS) as Topic[]).map((topic) => {
        const list = found.filter((f) => f.topic === topic)
        return (
          <section key={topic} aria-label={TOPICS[topic]}>
            <h3 className="flex items-baseline justify-between border-b border-line pb-1 font-semibold">
              {TOPICS[topic]}
              {!list.length && <span className="text-sm font-normal text-mute">Nothing found</span>}
            </h3>
            <ul className="divide-y divide-line">
              {list.map((f) => (
                <li key={f.id} className="py-2.5">
                  <p className="font-medium">
                    {f.level === 'problem' && (
                      <span className="mr-1.5 rounded bg-wine px-1.5 py-px text-xs text-white">Problem</span>
                    )}
                    {f.title}
                  </p>
                  <p className="text-[15px]">{f.why}</p>
                  {f.expert && <p className="mt-1 text-sm text-mute">Ask a professional about this.</p>}
                  <div className="flex gap-4">
                    {f.room && now.rooms.length > 1 && (
                      <button className="min-h-10 text-wine underline" onClick={() => show(f)}>
                        Show the room
                      </button>
                    )}
                    {f.fix && (
                      <button
                        className="min-h-10 text-wine underline"
                        onClick={() => {
                          const next = f.fix!.make(now)
                          if (next) change(next)
                          setNote(
                            next
                              ? 'Done. Drag it on the plan if it should be somewhere else, or undo it.'
                              : 'There is no wall with enough space for it.',
                          )
                        }}
                      >
                        {f.fix.name}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
