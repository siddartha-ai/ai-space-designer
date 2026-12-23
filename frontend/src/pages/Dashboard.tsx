import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Dialog } from '../components/Dialog'
import { PlanThumb } from '../components/PlanThumb'
import { CATEGORIES, CATEGORY_KEYS, formatLength, isCategory, type Category, type Scene } from '../engine/scene'
import { starterScene } from '../engine/starters'
import { api, messageOf, type Design, type Page, type Project, type Sort } from '../lib/api'

const PAGE = 24
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const sizeOf = (s: Scene) => {
  const r = s.rooms[0]
  return `${formatLength(r.size.length, s.units)} × ${formatLength(r.size.width, s.units)}`
}

export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const designs = params.get('show') === 'designs',
    cat = params.get('category'),
    category = isCategory(cat) ? cat : undefined
  const [text, setText] = useState(''),
    [q, setQ] = useState(''),
    [sort, setSort] = useState<Sort>('recent')
  const [data, setData] = useState<{ key: string; page: Page<Project | Design> } | null>(null)
  const [error, setError] = useState(''),
    [version, setVersion] = useState(0),
    [limit, setLimit] = useState(PAGE)
  const [renaming, setRenaming] = useState<Project | null>(null),
    [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const wanted = params.get('new'),
    creating = wanted !== null
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const set = (k: string, v: string | null) => {
    setLimit(PAGE)
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        if (v) n.set(k, v)
        else n.delete(k)
        return n
      },
      { replace: true },
    )
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim())
      setLimit(PAGE)
    }, 250)
    return () => clearTimeout(t)
  }, [text])
  const kind = designs ? 'designs' : 'projects'
  useEffect(() => {
    const c = new AbortController()
    const get = designs
      ? api.designs({ q, limit: Math.min(limit, 100) }, c.signal)
      : api.projects({ q, category, sort, limit: Math.min(limit, 100) }, c.signal)
    get.then(
      (page) => {
        setData({ key: kind, page: page as Page<Project | Design> })
        setError('')
      },
      (e) => !c.signal.aborted && setError(messageOf(e)),
    )
    return () => c.abort()
  }, [designs, kind, q, category, sort, version, limit])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])

  const page = data?.key === kind ? data.page : null
  const attempt = async (f: () => Promise<unknown>, done?: { text: string; undo?: () => void }) => {
    try {
      await f()
      reload()
      setToast(done ?? null)
    } catch (e) {
      setToast({ text: messageOf(e) })
    }
  }
  const remove = (p: Project) =>
    attempt(() => api.deleteProject(p.id), {
      text: `“${p.name}” was deleted.`,
      undo: () => attempt(() => api.restoreProject(p.id), { text: `“${p.name}” is back.` }),
    })

  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="wrap py-8 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-4xl">Your work</h1>
          <button className="btn-main" onClick={() => set('new', 'any')}>
            New project
          </button>
        </div>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-b border-line">
          <div role="group" aria-label="Show" className="flex gap-6 text-lg">
            {[
              ['projects', 'Projects'],
              ['designs', 'Saved designs'],
            ].map(([k, n]) => (
              <button
                key={k}
                aria-pressed={kind === k}
                onClick={() => set('show', k === 'designs' ? k : null)}
                className="min-h-11 border-b-3 border-transparent pb-2 text-mute aria-pressed:border-wine aria-pressed:font-semibold aria-pressed:text-ink"
              >
                {n}
              </button>
            ))}
          </div>
          <div className="mb-3 flex w-full gap-2 sm:w-auto">
            <input
              type="search"
              aria-label="Search by name"
              placeholder="Search by name"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={120}
              className="field h-11 min-w-0 sm:w-64"
            />
            {!designs && (
              <select
                aria-label="Sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                className="field h-11 w-auto"
              >
                <option value="recent">Last changed</option>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="name">Name</option>
              </select>
            )}
          </div>
        </div>
        {!designs && (
          <div role="group" aria-label="Kind of project" className="mt-4 flex flex-wrap gap-2">
            {([undefined, ...CATEGORY_KEYS] as const).map((c) => (
              <button
                key={c ?? 'all'}
                aria-pressed={category === c}
                onClick={() => set('category', c ?? null)}
                className="min-h-10 rounded-full border border-line px-4 hover:bg-blush aria-pressed:border-wine aria-pressed:bg-wine aria-pressed:text-white"
              >
                {c ? CATEGORIES[c] : 'All'}
              </button>
            ))}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-8 flex flex-wrap items-center gap-4 rounded-lg bg-blush p-4">
            <p>{error}</p>
            <button className="btn-line" onClick={reload}>
              Try again
            </button>
          </div>
        )}
        {!page && !error && <p className="py-20 text-center text-mute">Loading…</p>}
        {page && page.items.length > 0 && (
          <ul className="mt-8 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {page.items.map((it) =>
              'project_id' in it ? (
                <Card
                  key={it.id}
                  to={`/app/projects/${it.project_id}`}
                  scene={it.scene}
                  name={it.name}
                  lines={[`From ${it.project_name}`, `Saved ${day(it.created_at)}`]}
                  actions={[
                    [
                      'Delete',
                      () => {
                        if (confirm(`Delete the saved design “${it.name}”? This cannot be undone.`))
                          attempt(() => api.deleteDesign(it.id), { text: `“${it.name}” was deleted.` })
                      },
                    ],
                  ]}
                />
              ) : (
                <Card
                  key={it.id}
                  to={`/app/projects/${it.id}`}
                  scene={it.scene}
                  name={it.name}
                  lines={[`${CATEGORIES[it.category]}, ${sizeOf(it.scene)}`, `Created ${day(it.created_at)}`]}
                  actions={[
                    ['Rename', () => setRenaming(it)],
                    ['Delete', () => remove(it)],
                  ]}
                />
              ),
            )}
          </ul>
        )}
        {page && page.items.length < page.total && limit < 100 && (
          <div className="mt-10 text-center">
            <button className="btn-line" onClick={() => setLimit((l) => l + PAGE)}>
              Show more
            </button>
          </div>
        )}
        {page && page.total > 100 && limit >= 100 && (
          <p className="mt-10 text-center text-mute">
            Showing the first 100 of {page.total}. Search by name to find the rest.
          </p>
        )}
        {page &&
          page.items.length === 0 &&
          (page.total_all > 0 ? (
            <div className="py-20 text-center">
              <h2 className="text-2xl">Nothing matches</h2>
              <p className="mt-2 text-mute">Try another name{designs ? '' : ' or kind of project'}.</p>
              <button
                className="btn-line mt-6"
                onClick={() => {
                  setText('')
                  setQ('')
                  set('category', null)
                }}
              >
                Clear the search
              </button>
            </div>
          ) : designs ? (
            <div className="py-20 text-center">
              <h2 className="text-2xl">No saved designs yet</h2>
              <p className="mx-auto mt-2 max-w-md text-mute">
                Open a project and choose “Save a version” to keep a copy of how it looks.
              </p>
            </div>
          ) : (
            <Empty pick={(c) => set('new', c)} />
          ))}
      </main>
      {creating && <NewProject initial={isCategory(wanted) ? wanted : 'room'} onClose={() => set('new', null)} />}
      {renaming && (
        <Rename
          project={renaming}
          onClose={() => setRenaming(null)}
          onDone={() => {
            setRenaming(null)
            reload()
          }}
        />
      )}
      <div role="status" className="fixed inset-x-4 bottom-5 flex justify-center">
        {toast && (
          <p className="flex items-center gap-4 rounded-xl bg-ink py-3 pr-4 pl-5 text-white">
            {toast.text}
            {toast.undo && (
              <button className="min-h-9 px-2 font-semibold text-coral" onClick={toast.undo}>
                Undo
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

function Card({
  to,
  scene,
  name,
  lines,
  actions,
}: {
  to: string
  scene: Scene
  name: string
  lines: string[]
  actions: [string, () => void][]
}) {
  return (
    <li>
      <Link
        to={to}
        aria-label={`Open ${name}`}
        className="grid h-52 place-items-center overflow-hidden rounded-xl bg-blush p-4 transition-colors hover:bg-line"
      >
        <PlanThumb scene={scene} className="size-full" />
      </Link>
      <h2 className="mt-3 truncate text-lg">
        <Link to={to} className="hover:underline">
          {name}
        </Link>
      </h2>
      {lines.map((l) => (
        <p key={l} className="truncate text-mute">
          {l}
        </p>
      ))}
      <div className="-ml-2 flex">
        {actions.map(([n, f]) => (
          <button
            key={n}
            onClick={f}
            aria-label={`${n} ${name}`}
            className="min-h-11 px-2 font-medium text-wine hover:underline"
          >
            {n}
          </button>
        ))}
      </div>
    </li>
  )
}

function Empty({ pick }: { pick: (c: Category) => void }) {
  return (
    <div className="mt-12">
      <h2 className="text-3xl">What would you like to design?</h2>
      <p className="mt-2 text-lg text-mute">
        Pick one to get a room with a first layout, then change its floor, walls and light.
      </p>
      <ul className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {CATEGORY_KEYS.map((c) => (
          <li key={c}>
            <button onClick={() => pick(c)} className="block w-full rounded-xl bg-blush p-4 text-left hover:bg-line">
              <PlanThumb scene={starterScene(c)} className="mx-auto h-32 w-full" />
              <span className="mt-3 block text-lg font-semibold">{CATEGORIES[c]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function useSubmit(action: (name: string) => Promise<unknown>) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim()
    if (!name) return setError('Give it a name.')
    setBusy(true)
    setError('')
    try {
      await action(name)
    } catch (x) {
      setError(messageOf(x))
      setBusy(false)
    }
  }
  return { submit, error, busy }
}
function Buttons({
  onClose,
  busy,
  error,
  children,
}: {
  onClose: () => void
  busy: boolean
  error: string
  children: ReactNode
}) {
  return (
    <>
      <p role="alert" className="mt-4 font-medium text-wine empty:hidden">
        {error}
      </p>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className="btn-line" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-main" disabled={busy}>
          {children}
        </button>
      </div>
    </>
  )
}

function NewProject({ initial, onClose }: { initial: Category; onClose: () => void }) {
  const [category, setCategory] = useState(initial),
    go = useNavigate(),
    input = useRef<HTMLInputElement>(null)
  const { submit, error, busy } = useSubmit(async (name) => {
    const p = await api.createProject({ name, category, scene: starterScene(category) })
    go(`/app/projects/${p.id}`)
  })
  useEffect(() => input.current?.focus(), [])
  return (
    <Dialog title="New project" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="block font-medium">
          Name
          <input ref={input} name="name" maxLength={120} placeholder="Corner cafe" className="field mt-1.5" />
        </label>
        <fieldset className="mt-5">
          <legend className="font-medium">Kind of space</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CATEGORY_KEYS.map((c) => (
              <label
                key={c}
                className="flex min-h-11 cursor-pointer items-center rounded-lg border border-line px-3 has-checked:border-wine has-checked:bg-wine has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-coral"
              >
                <input
                  type="radio"
                  name="category"
                  value={c}
                  checked={category === c}
                  onChange={() => setCategory(c)}
                  className="sr-only"
                />
                {CATEGORIES[c]}
              </label>
            ))}
          </div>
        </fieldset>
        <Buttons onClose={onClose} busy={busy} error={error}>
          Create project
        </Buttons>
      </form>
    </Dialog>
  )
}
function Rename({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: () => void }) {
  const { submit, error, busy } = useSubmit(async (name) => {
    await api.updateProject(project.id, { name })
    onDone()
  })
  return (
    <Dialog title="Rename project" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="block font-medium">
          Name
          <input name="name" defaultValue={project.name} maxLength={120} className="field mt-1.5" />
        </label>
        <Buttons onClose={onClose} busy={busy} error={error}>
          Rename
        </Buttons>
      </form>
    </Dialog>
  )
}
