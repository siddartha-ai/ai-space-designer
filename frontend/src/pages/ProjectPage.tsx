import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { ChatPanel } from '../components/ChatPanel'
import { Dialog } from '../components/Dialog'
import { HistoryDialog } from '../components/HistoryDialog'
import { Library } from '../components/Library'
import { IdeasPanel } from '../components/IdeasPanel'
import { PhotosPanel } from '../components/PhotosPanel'
import { WalkBar } from '../components/WalkBar'
import { PlanEditor, type Tool } from '../components/PlanEditor'
import { Properties } from '../components/Properties'
import { Room3D } from '../components/Room3D'
import { ShareDialog } from '../components/ShareDialog'
import { Viewer } from '../components/Viewer'
import type { Stage } from '../engine/exportScene'
import type { CameraView, Edit3D } from '../engine/SceneView'
import type { Drive } from '../engine/Walker'
import type { Shot } from '../engine/shoot'
import { area, inside, problems, worldPoints } from '../engine/geometry'
import * as plan from '../engine/plan'
import { QUALITIES, useQuality, type Quality } from '../engine/quality'
import {
  CATEGORIES,
  CATEGORY_KEYS,
  formatArea,
  hangs,
  OPENINGS,
  UNIT_NAMES,
  type Category,
  type Kind,
  type OpeningType,
  type Point,
  type Scene,
  type Units,
} from '../engine/scene'
import { api, ApiError, messageOf } from '../lib/api'
import { useSync } from '../lib/useSync'
import { useAuth } from '../stores/auth'
import { useBudget } from '../stores/budget'
import { useEditor } from '../stores/editor'

const RenderPanel = lazy(() => import('../components/RenderPanel'))
const BudgetPanel = lazy(() => import('../components/BudgetPanel'))
const ExportPanel = lazy(() => import('../components/ExportPanel'))
type OnScreen = { onScreen: { shot: Shot; view: CameraView } | null }
const VIEWS: [CameraView, string][] = [
  ['cutaway', 'Outside'],
  ['top', 'From above'],
  ['inside', 'Inside'],
  ['walk', 'Walk'],
]
const TOOLS: [Tool, string][] = [
  ['select', 'Select'],
  ['room', 'Room'],
  ['hallway', 'Hallway'],
  ['wall', 'Wall'],
  ['door', 'Door'],
  ['window', 'Window'],
  ['opening', 'Opening'],
  ['stairs', 'Stairs'],
  ['measure', 'Measure'],
]
/** The styles offered once Door or Window is picked */
const STYLES: OpeningType[][] = [
  ['door', 'double', 'sliding', 'glass'],
  ['window', 'slidingwindow', 'full'],
]
const HINT: Partial<Record<Tool, string>> = {
  select: '',
  room: 'Drag from one corner of the new room to the opposite one.',
  hallway: 'Drag from one corner of the hallway to the opposite one.',
  wall: 'Drag inside a room to draw a wall.',
  door: 'Click on a wall to place a door.',
  window: 'Click on a wall to place a window.',
  opening: 'Click on a wall to place an open passage.',
  stairs: 'Click in a room to place stairs to the floor above.',
  measure: 'Drag from one point to the other to measure.',
}
const isStyle = (t: Tool) => STYLES.some((s) => s.includes(t as OpeningType))
const SAVE = { saved: 'Saved', waiting: 'Saving…', saving: 'Saving…', failed: 'Not saved' }
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  t.closest('input:not([type=color]):not([type=checkbox]), textarea, select, dialog') !== null

export default function ProjectPage() {
  const { id = '' } = useParams(),
    [params, setParams] = useSearchParams(),
    designId = params.get('design'),
    versionId = params.get('version'),
    older = designId ?? versionId
  const project = useEditor((s) => s.project),
    lost = useEditor((s) => s.lost)
  const [error, setError] = useState<ApiError | null>(null),
    [design, setDesign] = useState<{ id: string; name: string; about: string; scene: Scene } | null>(null)
  useEffect(() => {
    const c = new AbortController()
    // the last changes of the project that was open before come first
    const begin = async () => {
      await useEditor.getState().flush()
      if (c.signal.aborted) return
      useEditor.setState({ project: null, scene: null, lost: false })
      const p = await api.project(id, c.signal)
      if (!c.signal.aborted) useEditor.getState().open(p, useAuth.getState().user!.id)
    }
    begin().catch((e) => !c.signal.aborted && setError(e))
    return () => {
      c.abort()
      void useEditor.getState().flush()
    }
  }, [id])
  useEffect(() => {
    if (!older) return
    const c = new AbortController()
    const get = designId
      ? api
          .design(designId, c.signal)
          .then((d) => ({ id: d.id, name: d.name, about: `Saved version of ${d.project_name}`, scene: d.scene }))
      : api.version(id, older).then((v) => ({
          id: v.id,
          name: `As it was at ${new Date(v.created_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`,
          about: new Date(v.created_at).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }),
          scene: v.scene,
        }))
    get.then(
      (d) => !c.signal.aborted && setDesign(d),
      (e) => !c.signal.aborted && setError(e),
    )
    return () => {
      c.abort()
      setDesign(null)
    }
  }, [id, designId, older])
  if (error || lost) {
    const gone = lost || error?.status === 404 || error?.status === 422
    return (
      <>
        <AppHeader />
        <main className="wrap py-24 text-center">
          <h1 className="text-3xl">{gone ? 'This project cannot be found' : 'The project could not be opened'}</h1>
          <p className="mt-3 text-mute">
            {gone ? 'It may have been deleted, or it is not shared with you any more.' : error?.message}
          </p>
          <Link to="/app" className="btn-main mt-8">
            Back to your work
          </Link>
        </main>
      </>
    )
  }
  if (project?.id !== id || (older && design?.id !== older))
    return (
      <>
        <AppHeader />
        <p className="py-24 text-center text-mute">Loading…</p>
      </>
    )
  if (older && design) return <Older {...design} onClose={() => setParams({}, { replace: true })} />
  if (project.role === 'view') return <ReadOnly />
  return <Editor />
}

/** An older design, shown without changing the project. */
function Older({ name, about, scene, onClose }: { name: string; about: string; scene: Scene; onClose: () => void }) {
  return (
    <Viewer scene={scene} name={name} about={about}>
      <button className="btn-line" onClick={onClose}>
        Back to the project
      </button>
      <button
        className="btn-main"
        onClick={() => {
          useEditor.getState().replace(scene)
          onClose()
        }}
      >
        Use this version
      </button>
    </Viewer>
  )
}

/** The project of somebody else, for people who may only look. It follows the changes. */
function ReadOnly() {
  const project = useEditor((s) => s.project)!,
    scene = useEditor((s) => s.base)!,
    navigate = useNavigate(),
    [problem, setProblem] = useState('')
  useSync(project.id)
  const copy = async () => {
    try {
      const p = await api.copyProject(project.id)
      void navigate(`/app/projects/${p.id}`)
    } catch (e) {
      setProblem(messageOf(e))
    }
  }
  return (
    <Viewer
      scene={scene}
      name={project.name}
      about={problem ? <span role="alert">{problem}</span> : `By ${project.owner}. You can look, but not change it.`}
    >
      <Link to="/app?show=shared" className="btn px-3 text-wine underline">
        Your work
      </Link>
      <button className="btn-line" onClick={() => void copy()}>
        Make my own copy
      </button>
    </Viewer>
  )
}

/** Two designs that cannot be put together. Nothing is lost: the other one goes into the history. */
function ChooseDialog() {
  const { choose } = useEditor.getState()
  return (
    <Dialog title="Two versions of this project" onClose={() => {}}>
      <p>
        Somebody else changed the building while you were working, for example by removing a floor. The two cannot be
        put together, so please choose one.
      </p>
      <p className="mt-3 text-mute">
        If you keep yours, the other one stays in the history. If you take theirs, you can still go back with Undo.
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button className="btn-line" onClick={() => choose('theirs')}>
          Take theirs
        </button>
        <button className="btn-main" onClick={() => choose('mine')}>
          Keep mine
        </button>
      </div>
    </Dialog>
  )
}

/** Kept on this computer, not in the project, because it depends on how fast the computer is. */
function PictureQuality() {
  const { quality, set } = useQuality()
  return (
    <label className="flex min-h-11 items-center gap-2 px-2">
      <span className="text-mute">Picture</span>
      <select
        aria-label="Picture quality"
        className="field h-10 w-auto py-0"
        value={quality}
        onChange={(e) => set(e.target.value as Quality)}
      >
        {QUALITIES.map(([q, n]) => (
          <option key={q} value={q}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function Editor() {
  const project = useEditor((s) => s.project)!,
    scene = useEditor((s) => s.scene)!,
    { selection, level, save, problem, others, news, other } = useEditor()
  const [, setParams] = useSearchParams()
  useSync(project.id)
  const canUndo = useEditor((s) => s.past.length > 0 || s.before !== null),
    canRedo = useEditor((s) => s.future.length > 0)
  const { change, undo, redo, select, setLevel, flush } = useEditor.getState()
  const [mode, setMode] = useState<'3d' | '2d'>('3d'),
    [view, setView] = useState<CameraView>('cutaway'),
    [whole, setWhole] = useState(false),
    [low, setLow] = useState(scene.rooms.length > 1),
    [measuring, setMeasuring] = useState(false),
    [useGrid, setUseGrid] = useState(true),
    [side, setSide] = useState<'rooms' | 'furniture' | 'photos' | 'ideas' | 'ask'>('rooms')
  const [tool, setTool] = useState<Tool>('select'),
    [hint, setHint] = useState(''),
    [reset, setReset] = useState(0),
    [dialog, setDialog] = useState<'details' | 'version' | 'budget' | 'share' | 'history' | null>(null),
    [toast, setToast] = useState(''),
    [render, setRender] = useState<OnScreen | null>(null),
    [download, setDownload] = useState<OnScreen | null>(null)
  // a walk: where it began, the room the person is in now, and how the arrows on the screen are held
  const [walk, setWalk] = useState({ start: { room: '', n: 0 }, here: '', full: false }),
    drive = useRef<Drive>({ x: 0, z: 0 }),
    walking = mode === '3d' && view === 'walk'
  const stage = useRef<Stage | null>(null),
    keepStage = useCallback((s: Stage | null) => {
      stage.current = s
    }, [])
  const rooms = scene.rooms.filter((r) => r.level === level),
    wrong = problems(scene)
  const all = whole && view !== 'inside' && view !== 'walk' && scene.levels.length > 1
  // the room to stand in: the picked one, otherwise the biggest on this floor
  const near =
    selection?.type === 'room' || selection?.type === 'wall'
      ? selection.id
      : selection?.type === 'object'
        ? scene.objects.find((o) => o.id === selection.id)?.room_id
        : undefined
  const stand =
    rooms.find((r) => r.id === near) ??
    [...rooms].sort(
      (a, b) => Number(a.use === 'hallway') - Number(b.use === 'hallway') || area(b.points) - area(a.points),
    )[0]

  const enter = (room: string) => setWalk((w) => ({ start: { room, n: w.start.n + 1 }, here: room, full: false }))
  /** Changes the view. After a walk, editing goes on in the room where it ended. */
  const look = (v: CameraView) => {
    if (v === 'walk') {
      if (!stand) return setToast('Add a room first.')
      select(null)
      setMeasuring(false)
      enter(stand.id)
    } else if (walking) leaveAt()
    setView(v)
  }
  const leaveAt = () => {
    const r = scene.rooms.find((x) => x.id === walk.here)
    if (!r) return
    setLevel(r.level)
    select({ type: 'room', id: r.id })
  }

  /** Puts furniture at a point on the plan, or at a good place in the room that is picked. */
  const add = (kind: Kind, at?: Point) => {
    const s = useEditor.getState().scene!,
      into = at ? s.rooms.find((r) => r.level === level && inside(at, worldPoints(r))) : stand
    if (!into) return setToast('Drop it inside a room.')
    const [next, id] = plan.addObject(s, kind, into.id, at)
    change(next)
    select({ type: 'object', id })
  }
  const edit = useMemo<Edit3D>(() => {
    const { change, commit } = useEditor.getState()
    return {
      move: (id, { x, z, y }, free) =>
        change((s) => {
          const o = s.objects.find((q) => q.id === id)!,
            to = plan.moveObject(s, id, x, z, free)
          return y !== undefined && hangs(o.kind) ? plan.editObject(to, id, { y }) : to
        }, true),
      turn: (id, rotation) => change((s) => plan.editObject(s, id, { rotation }), true),
      done: commit,
      drop: () => {},
    }
  }, [])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e.target)) return
      const mod = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase(),
        s = useEditor.getState()
      if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        s.redo()
      } else if (k === 'escape') {
        s.cancel()
        setTool('select')
        s.select(null)
      } else if ((k === 'delete' || k === 'backspace') && s.selection && s.selection.type !== 'wall') {
        e.preventDefault()
        const next = plan.removeItem(s.scene!, s.selection.id),
          gone = next.objects.length < s.scene!.objects.length || s.selection.type !== 'object'
        if (!gone) return setToast('It is locked in place. Unlock it first.')
        s.change(next)
        s.select(null)
      } else if (s.selection?.type === 'object') {
        const o = s.scene!.objects.find((x) => x.id === (s.selection as { id: string }).id)!,
          room = s.scene!.rooms.find((r) => r.id === o.room_id)!,
          way = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]
        if (way) {
          e.preventDefault()
          const by = e.shiftKey ? 0.25 : 0.05
          s.change(plan.moveObject(s.scene!, o.id, room.x + o.x + way[0] * by, room.z + o.z + way[1] * by, true))
        } else if (k === 'r' && !mod) s.change(plan.editObject(s.scene!, o.id, { rotation: o.rotation + 90 }))
        else if (k === 'd' && mod) {
          e.preventDefault()
          const [next, id] = plan.duplicateObject(s.scene!, o.id)
          s.change(next)
          s.select({ type: 'object', id })
        }
      }
    }
    const leave = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().save !== 'saved' || useBudget.getState().save !== 'saved') e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('beforeunload', leave)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('beforeunload', leave)
    }
  }, [])
  useEffect(() => {
    if (hint) {
      const t = setTimeout(() => setHint(''), 5000)
      return () => clearTimeout(t)
    }
  }, [hint])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(''), 6000)
      return () => clearTimeout(t)
    }
  }, [toast])
  useEffect(() => {
    if (!news) return
    const t = setTimeout(() => useEditor.setState({ news: '' }), 9000)
    return () => clearTimeout(t)
  }, [news])
  const pickTool = (t: Tool) => {
    setTool(t)
    setHint('')
    if (t !== 'select') select(null)
  }
  const note =
    mode === '2d'
      ? hint || HINT[tool] || (isStyle(tool) ? 'Click on a wall to place it.' : '')
      : measuring
        ? 'Click on two points to measure between them.'
        : ''
  const tab = 'min-h-11 rounded-lg px-3 aria-pressed:bg-wine aria-pressed:text-white'
  const step = 'grid min-h-11 place-items-center rounded-lg px-3 hover:bg-blush disabled:opacity-40'

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <Link to="/app" className="btn px-3 text-wine underline">
          Your work
        </Link>
        <h1 className="min-w-0 truncate text-xl">{project.name}</h1>
        <button className="btn px-2 text-wine underline" onClick={() => setDialog('details')}>
          Details
        </button>
        <button className="btn px-2 text-wine underline" onClick={() => setDialog('history')}>
          History
        </button>
        <p
          role="status"
          aria-label="Saving"
          title={problem}
          className={`px-1 ${save === 'failed' ? 'font-medium text-wine' : 'text-mute'}`}
        >
          {SAVE[save]}
          {save === 'failed' && (
            <button className="ml-2 min-h-11 underline" onClick={() => void flush()}>
              Try again
            </button>
          )}
        </p>
        <p role="status" aria-label="Other people" className="mr-auto min-w-0 truncate px-1">
          {others.length > 0 && (
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-coral" />
              {others.length > 2
                ? `${others.length} others are here`
                : `${others.join(' and ')} ${others.length > 1 ? 'are' : 'is'} here too`}
            </span>
          )}
        </p>
        <button className={step} disabled={!canUndo} onClick={undo}>
          Undo
        </button>
        <button className={step} disabled={!canRedo} onClick={redo}>
          Redo
        </button>
        <div role="group" aria-label="View" className="flex rounded-lg border border-line p-0.5">
          {(['2d', '3d'] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                if (walking && m === '2d') look('cutaway')
                setMode(m)
                pickTool('select')
              }}
              className="min-h-10 rounded-md px-4 aria-pressed:bg-wine aria-pressed:text-white"
            >
              {m === '2d' ? '2D plan' : '3D'}
            </button>
          ))}
        </div>
        <button className="btn-line" onClick={() => setDialog('budget')}>
          Budget
        </button>
        {project.role === 'owner' && (
          <button className="btn-line" onClick={() => setDialog('share')}>
            Share
          </button>
        )}
        <button className="btn-line" onClick={() => setDialog('version')}>
          Save a version
        </button>
        <button className="btn-line" disabled={!stand} onClick={() => void onScreen().then(setDownload)}>
          Download
        </button>
        <button className="btn-main" disabled={!stand} onClick={() => void onScreen().then(setRender)}>
          Render
        </button>
      </header>
      <main className="grid flex-1 lg:min-h-0 lg:grid-cols-[272px_minmax(0,1fr)_320px]">
        <div className="flex min-h-0 flex-col border-line lg:border-r">
          <div role="group" aria-label="List" className="flex border-b border-line p-1.5">
            {(['rooms', 'furniture', 'photos', 'ideas', 'ask'] as const).map((s) => (
              <button
                key={s}
                aria-pressed={side === s}
                onClick={() => setSide(s)}
                className="min-h-10 grow rounded-lg px-1 text-[15px] capitalize aria-pressed:bg-wine aria-pressed:text-white"
              >
                {s}
              </button>
            ))}
          </div>
          {side === 'ask' ? (
            <ChatPanel room={stand?.id} />
          ) : side === 'ideas' ? (
            <IdeasPanel room={stand?.id} />
          ) : side === 'photos' ? (
            <PhotosPanel room={stand?.id} />
          ) : side === 'rooms' ? (
            outline()
          ) : (
            <section aria-label="Furniture library" className="overflow-y-auto p-3">
              <Library units={scene.units} room={stand?.name} onAdd={add} />
            </section>
          )}
        </div>
        <section className="relative row-start-1 flex h-[64svh] flex-col lg:row-auto lg:h-auto" aria-label="Design">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5 text-[15px]">
            {mode === '2d' ? (
              <>
                <div role="group" aria-label="Tools" className="mr-auto flex flex-wrap gap-0.5">
                  {TOOLS.map(([t, n]) => (
                    <button
                      key={t}
                      aria-pressed={tool === t || STYLES.some((s) => s[0] === t && s.includes(tool as OpeningType))}
                      onClick={() => pickTool(t)}
                      className={tab}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <Toggle on={useGrid} set={setUseGrid}>
                  Grid
                </Toggle>
                <button className={step} onClick={() => setReset((n) => n + 1)}>
                  Fit to screen
                </button>
              </>
            ) : (
              <>
                <div role="group" aria-label="Camera" className="mr-auto flex flex-wrap gap-0.5">
                  {VIEWS.map(([v, n]) => (
                    <button key={v} aria-pressed={view === v} onClick={() => look(v)} className={tab}>
                      {n}
                    </button>
                  ))}
                </div>
                {scene.levels.length > 1 && (view === 'cutaway' || view === 'top') && (
                  <Toggle on={whole} set={setWhole}>
                    All floors
                  </Toggle>
                )}
                {(view === 'cutaway' || view === 'top') && (
                  <Toggle on={low} set={setLow}>
                    Low walls
                  </Toggle>
                )}
                {view !== 'walk' && (
                  <button aria-pressed={measuring} onClick={() => setMeasuring(!measuring)} className={tab}>
                    Measure
                  </button>
                )}
                <PictureQuality />
                <button className={step} onClick={() => (walking ? enter(walk.start.room) : setReset((n) => n + 1))}>
                  Reset camera
                </button>
              </>
            )}
          </div>
          <div className="relative flex-1 bg-stage">
            {mode === '2d' ? (
              <PlanEditor
                tool={tool}
                fit={reset}
                useGrid={useGrid}
                onDone={() => setTool('select')}
                onHint={setHint}
                onDrop={add}
              />
            ) : rooms.length || all || walking ? (
              <>
                <Room3D
                  scene={scene}
                  level={all ? 'all' : level}
                  view={view}
                  low={low}
                  room={walking ? walk.here : stand?.id}
                  walk={
                    walking
                      ? {
                          start: walk.start,
                          drive,
                          onRoom: (here) => setWalk((w) => ({ ...w, here })),
                          onFull: () => setWalk((w) => ({ ...w, full: true })),
                        }
                      : undefined
                  }
                  reset={reset}
                  selected={selection}
                  onSelect={select}
                  edit={{ ...edit, drop: add }}
                  measuring={measuring}
                  onStage={keepStage}
                  label={walking ? `Walking through ${project.name}` : `${project.name} in 3D. Drag to turn it.`}
                >
                  <p className="absolute inset-0 grid place-items-center text-ink">Loading the 3D view…</p>
                </Room3D>
                {walking && (
                  <WalkBar
                    rooms={scene.rooms}
                    levels={scene.levels}
                    here={walk.here}
                    full={walk.full}
                    drive={drive}
                    onGo={enter}
                    onLeave={() => look('cutaway')}
                  />
                )}
              </>
            ) : (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-ink">
                This floor is empty. Add a room, or draw one in the 2D plan.
              </p>
            )}
            {mode === '2d' && isStyle(tool) && (
              <div
                role="group"
                aria-label="Style"
                className="absolute top-2 left-2 flex flex-wrap gap-0.5 rounded-xl border border-line bg-white p-1"
              >
                {STYLES.find((s) => s.includes(tool as OpeningType))!.map((t) => (
                  <button key={t} aria-pressed={tool === t} onClick={() => pickTool(t)} className={tab}>
                    {OPENINGS[t].name}
                  </button>
                ))}
              </div>
            )}
            {note && (
              <p
                role="status"
                className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit max-w-[90%] rounded-lg bg-ink px-4 py-2 text-center text-white"
              >
                {note}
              </p>
            )}
          </div>
        </section>
        <aside className="overflow-y-auto border-line p-5 lg:border-l" aria-label="Properties">
          <Properties />
        </aside>
      </main>
      <div
        role="status"
        aria-label="Messages"
        className="pointer-events-none fixed inset-x-4 bottom-5 flex justify-center"
      >
        {(toast || news) && <p className="rounded-xl bg-ink px-5 py-3 text-white">{toast || news}</p>}
      </div>
      {render && stand && (
        <Suspense>
          <RenderPanel
            scene={scene}
            projectId={project.id}
            roomId={walking ? walk.here : stand.id}
            onScreen={render.onScreen}
            onClose={() => setRender(null)}
          />
        </Suspense>
      )}
      {download && (
        <Suspense>
          <ExportPanel
            scene={scene}
            project={project}
            onScreen={download.onScreen}
            roomId={walking ? walk.here : stand?.id}
            level={all ? 'all' : level}
            low={low}
            onRender={() => {
              setRender(download)
              setDownload(null)
            }}
            onClose={() => setDownload(null)}
          />
        </Suspense>
      )}
      {dialog === 'budget' && (
        <Suspense>
          <BudgetPanel scene={scene} projectId={project.id} name={project.name} onClose={() => setDialog(null)} />
        </Suspense>
      )}
      {dialog === 'version' && (
        <VersionDialog
          onClose={() => setDialog(null)}
          onDone={(n) => {
            setDialog(null)
            setToast(`“${n}” is in your saved designs.`)
          }}
        />
      )}
      {dialog === 'share' && <ShareDialog project={project} onClose={() => setDialog(null)} />}
      {dialog === 'history' && (
        <HistoryDialog
          projectId={project.id}
          onPick={(version) => {
            setDialog(null)
            setParams({ version })
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {other && <ChooseDialog />}
      {dialog === 'details' && <DetailsDialog scene={scene} change={change} onClose={() => setDialog(null)} />}
    </div>
  )

  function outline() {
    return (
      <nav className="overflow-y-auto p-3" aria-label="Floors and rooms">
        <ul className="space-y-1">
          {scene.levels
            .map((_, i) => i)
            .reverse()
            .map((i) => (
              <li key={i}>
                <button
                  aria-pressed={level === i}
                  onClick={() => setLevel(i)}
                  className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left font-semibold hover:bg-blush aria-pressed:bg-blush"
                >
                  {scene.levels[i].name}
                  <span className="font-normal text-mute">{scene.rooms.filter((r) => r.level === i).length}</span>
                </button>
                {level === i && (
                  <>
                    <ul className="my-1 ml-3 border-l-2 border-line pl-1">
                      {rooms.map((r) => (
                        <li key={r.id}>
                          <button
                            aria-pressed={near === r.id}
                            onClick={() => select({ type: 'room', id: r.id })}
                            className="flex min-h-10 w-full items-baseline justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-blush aria-pressed:bg-wine aria-pressed:text-white"
                          >
                            <span className="truncate">{r.name}</span>
                            <span className="shrink-0 text-sm opacity-75">
                              {formatArea(area(r.points), scene.units)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="mb-3 ml-3 flex flex-wrap gap-x-3 px-3 text-wine">
                      <button className="min-h-10 underline" onClick={addRoom}>
                        Add a room
                      </button>
                      <button
                        className="min-h-10 underline"
                        onClick={() => {
                          const name = prompt('Name of this floor', scene.levels[i].name)?.trim().slice(0, 80)
                          if (name) change(plan.renameLevel(scene, i, name))
                        }}
                      >
                        Rename floor
                      </button>
                      {scene.rooms.some((r) => r.level !== i) && (
                        <button className="min-h-10 underline" onClick={() => change(plan.removeLevel(scene, i))}>
                          Remove floor
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            ))}
        </ul>
        {scene.levels.length < 20 && (
          <div className="mt-2 grid gap-2 border-t border-line pt-3">
            <button
              className="btn-line w-full px-2"
              onClick={() => {
                change(plan.copyLevel(scene, level))
                setLevel(scene.levels.length)
              }}
            >
              Copy this floor on top
            </button>
            <button
              className="btn-line w-full px-2"
              onClick={() => {
                change(plan.addLevel(scene))
                setLevel(scene.levels.length)
              }}
            >
              Add an empty floor
            </button>
          </div>
        )}
        {wrong.length > 0 && (
          <div className="mt-4 rounded-lg bg-blush p-3" role="note">
            <h2 className="font-semibold">Needs a look</h2>
            <ul className="mt-1 space-y-1">
              {wrong.slice(0, 5).map((w) => (
                <li key={w.text}>
                  <button
                    className="text-left underline"
                    onClick={() => {
                      const r = scene.rooms.find((x) => x.id === w.room)
                      if (r) {
                        setLevel(r.level)
                        select({ type: 'room', id: r.id })
                      }
                    }}
                  >
                    {w.text}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
    )
  }
  /** Where the camera of the 3D view is, to begin with in a picture */
  async function onScreen(): Promise<OnScreen> {
    const s = stage.current
    if (!s) return { onScreen: null }
    const { shotFrom } = await import('../engine/shoot')
    return { onScreen: { shot: shotFrom(s), view } }
  }
  function addRoom() {
    const [s, id] = plan.addRoomBeside(scene, level)
    change(s)
    select({ type: 'room', id })
    setReset((n) => n + 1)
  }
}
const Toggle = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: string }) => (
  <label className="flex min-h-11 cursor-pointer items-center gap-2 px-2">
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="size-4 accent-wine" />
    {children}
  </label>
)

function VersionDialog({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    { project, flush } = useEditor.getState()
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name')).trim()
    if (!name) return setError('Give the version a name.')
    setBusy(true)
    try {
      if (!(await flush())) throw new ApiError(0, 'Your last changes are not saved yet. Try again in a moment.')
      await api.saveDesign(project!.id, name)
      onDone(name)
    } catch (x) {
      setError(messageOf(x))
      setBusy(false)
    }
  }
  return (
    <Dialog title="Save a version" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="mb-4 text-mute">Keeps a copy of the design as it is now, so you can come back to it.</p>
        <label className="block font-medium">
          Name
          <input
            name="name"
            autoFocus
            maxLength={120}
            placeholder="White marble idea"
            className="field mt-1 font-normal"
          />
        </label>
        <p role="alert" className="mt-3 font-medium text-wine empty:hidden">
          {error}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className="btn-line" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-main" disabled={busy}>
            Save version
          </button>
        </div>
      </form>
    </Dialog>
  )
}
function DetailsDialog({ scene, change, onClose }: { scene: Scene; change: (s: Scene) => void; onClose: () => void }) {
  const project = useEditor((s) => s.project)!,
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget),
      name = String(f.get('name')).trim(),
      category = f.get('category') as Category,
      units = f.get('units') as Units
    if (!name) return setError('Give it a name.')
    setBusy(true)
    try {
      if (name !== project.name || category !== project.category) await useEditor.getState().edit({ name, category })
      if (units !== scene.units) change({ ...scene, units })
      onClose()
    } catch (x) {
      setError(messageOf(x))
      setBusy(false)
    }
  }
  return (
    <Dialog title="Project details" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block font-medium">
          Name
          <input name="name" defaultValue={project.name} maxLength={120} className="field mt-1 font-normal" />
        </label>
        <label className="block font-medium">
          Kind of space
          <select name="category" defaultValue={project.category} className="field mt-1 font-normal">
            {CATEGORY_KEYS.map((c) => (
              <option key={c} value={c}>
                {CATEGORIES[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block font-medium">
          Measure in
          <select name="units" defaultValue={scene.units} className="field mt-1 font-normal">
            {(['m', 'ft', 'in'] as const).map((u) => (
              <option key={u} value={u}>
                {UNIT_NAMES[u]}
              </option>
            ))}
          </select>
        </label>
        <p role="alert" className="font-medium text-wine empty:hidden">
          {error}
        </p>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" className="btn-line" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-main" disabled={busy}>
            Save details
          </button>
        </div>
      </form>
    </Dialog>
  )
}
