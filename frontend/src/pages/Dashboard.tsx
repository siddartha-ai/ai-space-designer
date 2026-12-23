import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Dialog } from '../components/Dialog'
import { PlanThumb } from '../components/PlanThumb'
import { CATEGORIES, CATEGORY_KEYS, formatLength, isCategory, type Scene } from '../engine/scene'
import { rectSize } from '../engine/geometry'
import { starterScene } from '../engine/starters'
import { STATIC } from '../lib/env'
import { useAuth } from '../stores/auth'
import { api, messageOf, type Design, type Page, type Project, type Sort } from '../lib/api'

const PAGE = 24
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const sizeOf = (s: Scene) => {
  const size = s.rooms.length === 1 ? rectSize(s.rooms[0].points) : null
  if (size) return `${formatLength(size.length, s.units)} × ${formatLength(size.width, s.units)}`
  const n = s.rooms.filter((r) => r.use === 'room').length,
    floors = s.levels.length
  return `${n} ${n === 1 ? 'room' : 'rooms'}${floors > 1 ? ` on ${floors} floors` : ''}`
}

export default function Dashboard() {
  const [params, setParams] = useSearchParams(),
    user = useAuth((s) => s.user)
  const show = params.get('show'),
    designs = show === 'designs',
    shared = show === 'shared' && !STATIC,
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
  const kind = designs ? 'designs' : shared ? 'shared' : 'projects'
  useEffect(() => {
    const c = new AbortController()
    const get = designs
      ? api.designs({ q, limit: Math.min(limit, 100) }, c.signal)
      : api.projects({ q, category, sort, shared: shared || undefined, limit: Math.min(limit, 100) }, c.signal)
    get.then(
      (page) => {
        setData({ key: kind, page: page as Page<Project | Design> })
        setError('')
      },
      (e) => !c.signal.aborted && setError(messageOf(e)),
    )
    return () => c.abort()
  }, [designs, shared, kind, q, category, sort, version, limit])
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
  const copy = (p: Project) =>
    attempt(() => api.copyProject(p.id), {
      text: shared ? 'Your own copy is in Projects.' : `“${p.name}” was copied.`,
    })
  const leave = (p: Project) => {
    if (confirm(`Leave “${p.name}”? You need a new invitation to open it again.`))
      void attempt(() => api.removeMember(p.id, user!.id), { text: `You left “${p.name}”.` })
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
          <Link className="btn-main" to="/app/new">
            New project
          </Link>
        </div>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-b border-line">
          <div role="group" aria-label="Show" className="flex gap-5 text-lg sm:gap-6">
            {[
              ['projects', 'Projects'],
              ['designs', 'Saved designs'],
              ...(STATIC ? [] : [['shared', 'Shared with you']]),
            ].map(([k, n]) => (
              <button
                key={k}
                aria-pressed={kind === k}
                onClick={() => set('show', k === 'projects' ? null : k)}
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
                  to={`/app/projects/${it.project_id}?design=${it.id}`}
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
                  lines={[
                    `${CATEGORIES[it.category]}, ${sizeOf(it.scene)}`,
                    it.role === 'owner'
                      ? `Created ${day(it.created_at)}`
                      : `By ${it.owner}. You can ${it.role === 'edit' ? 'edit it' : 'look'}`,
                  ]}
                  actions={
                    it.role === 'owner'
                      ? [
                          ['Rename', () => setRenaming(it)],
                          ['Copy', () => copy(it)],
                          ['Delete', () => remove(it)],
                        ]
                      : [
                          ['Copy', () => copy(it)],
                          ['Leave', () => leave(it)],
                        ]
                  }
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
          ) : shared ? (
            <div className="py-20 text-center">
              <h2 className="text-2xl">Nothing is shared with you yet</h2>
              <p className="mx-auto mt-2 max-w-md text-mute">
                When somebody invites you to a project, open their link and it appears here.
              </p>
            </div>
          ) : designs ? (
            <div className="py-20 text-center">
              <h2 className="text-2xl">No saved designs yet</h2>
              <p className="mx-auto mt-2 max-w-md text-mute">
                Open a project and choose “Save a version” to keep a copy of how it looks.
              </p>
            </div>
          ) : (
            <Empty />
          ))}
      </main>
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

function Empty() {
  return (
    <div className="mt-12">
      <h2 className="text-3xl">What would you like to design?</h2>
      <p className="mt-2 text-lg text-mute">Pick one, enter its size, and start from a first layout.</p>
      <ul className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {CATEGORY_KEYS.map((c) => (
          <li key={c}>
            <Link to={`/app/new?kind=${c}`} className="block w-full rounded-xl bg-blush p-4 text-left hover:bg-line">
              <PlanThumb scene={starterScene(c)} className="mx-auto h-32 w-full" />
              <span className="mt-3 block text-lg font-semibold">{CATEGORIES[c]}</span>
            </Link>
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
