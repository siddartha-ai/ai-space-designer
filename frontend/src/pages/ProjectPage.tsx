import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Room3D } from '../components/Room3D'
import type { CameraView } from '../engine/RoomView'
import {
  CATEGORIES,
  FLOORS,
  formatLength,
  MATERIALS,
  surface,
  WALLS,
  type MaterialKey,
  type Room,
  type Scene,
} from '../engine/scene'
import { api, ApiError, messageOf, type Project } from '../lib/api'

const VIEWS: [CameraView, string][] = [
  ['cutaway', '3D'],
  ['top', 'From above'],
  ['inside', 'Inside'],
]

/** Phase 1 project page: look at the room, change its finishes, keep versions. The full editor is phase 3. */
export default function ProjectPage() {
  const { id = '' } = useParams()
  const [project, setProject] = useState<Project | null>(null),
    [error, setError] = useState<ApiError | null>(null)
  const [view, setView] = useState<CameraView>('cutaway'),
    [note, setNote] = useState(''),
    [name, setName] = useState('')
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => {
    const c = new AbortController()
    api.project(id, c.signal).then(setProject, (e) => !c.signal.aborted && setError(e))
    return () => c.abort()
  }, [id])
  if (error)
    return (
      <>
        <AppHeader />
        <main className="wrap py-24 text-center">
          <h1 className="text-3xl">
            {error.status === 404 || error.status === 422
              ? 'This project does not exist'
              : 'The project could not be opened'}
          </h1>
          <p className="mt-3 text-mute">
            {error.status === 404 || error.status === 422 ? 'It may have been deleted.' : error.message}
          </p>
          <Link to="/app" className="btn-main mt-8">
            Back to your work
          </Link>
        </main>
      </>
    )
  if (!project)
    return (
      <>
        <AppHeader />
        <p className="py-24 text-center text-mute">Loading…</p>
      </>
    )
  const { scene } = project,
    room = scene.rooms[0]

  // Saves run one after another, so the newest change is always the last one written
  const save = (next: Scene) => {
    setProject({ ...project, scene: next })
    setNote('Saving…')
    const run = queue.current.then(() => api.updateProject(project.id, { scene: next }))
    queue.current = run.catch(() => {})
    run.then(
      () => setNote('Saved'),
      (e) => setNote(`Not saved. ${messageOf(e)}`),
    )
  }
  const change = (part: Partial<Room>) =>
    save({ ...scene, rooms: scene.rooms.map((r) => (r.id === room.id ? { ...r, ...part } : r)) })
  const keep = async () => {
    const label = name.trim()
    if (!label) return setNote('Give the version a name first.')
    await queue.current
    try {
      await api.saveDesign(project.id, label)
      setName('')
      setNote(`“${label}” is in your saved designs.`)
    } catch (e) {
      setNote(messageOf(e))
    }
  }
  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <AppHeader />
      <main className="grid flex-1 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="relative h-[60svh] bg-wine-deep lg:h-auto" aria-label="Room">
          <Room3D scene={scene} view={view} label={`${project.name} in 3D. Drag to turn it.`}>
            <p className="absolute inset-0 grid place-items-center text-white">Loading the 3D view…</p>
          </Room3D>
          <div role="group" aria-label="Camera" className="absolute top-4 left-4 flex gap-1.5">
            {VIEWS.map(([v, n]) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className="min-h-11 rounded-lg bg-white px-4 aria-pressed:bg-coral"
              >
                {n}
              </button>
            ))}
          </div>
        </section>
        <aside className="space-y-7 overflow-y-auto p-6">
          <div>
            <Link to="/app" className="text-wine underline">
              Your work
            </Link>
            <h1 className="mt-2 text-3xl break-words">{project.name}</h1>
            <p className="mt-1 text-mute">
              {CATEGORIES[project.category]}, {formatLength(room.size.length, scene.units)} ×{' '}
              {formatLength(room.size.width, scene.units)}, {formatLength(room.size.height, scene.units)} high
            </p>
          </div>
          {(
            [
              ['floor', 'Floor', FLOORS],
              ['walls', 'Walls', WALLS],
            ] as const
          ).map(([k, n, list]) => (
            <div key={k} className="grid grid-cols-[minmax(0,1fr)_52px] items-end gap-2">
              <label className="font-medium">
                {n}
                <select
                  value={room[k].material}
                  onChange={(e) => change({ [k]: surface(e.target.value as MaterialKey) })}
                  className="field mt-1.5"
                >
                  {list.map((m) => (
                    <option key={m} value={m}>
                      {MATERIALS[m].name}
                    </option>
                  ))}
                </select>
              </label>
              <Colour
                value={room[k].color}
                label={`${n} colour`}
                onPick={(color) => change({ [k]: { ...room[k], color } })}
              />
            </div>
          ))}
          <div role="group" aria-label="Light" className="flex gap-2">
            {(
              [
                ['day', 'Daylight'],
                ['evening', 'Evening'],
              ] as const
            ).map(([p, n]) => (
              <button
                key={p}
                aria-pressed={scene.lighting.preset === p}
                onClick={() => save({ ...scene, lighting: { preset: p } })}
                className="btn-line flex-1 aria-pressed:border-wine aria-pressed:bg-wine aria-pressed:text-white"
              >
                {n}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              keep()
            }}
          >
            <label className="font-medium">
              Save a version
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                placeholder="White marble idea"
                className="field mt-1.5"
              />
            </label>
            <button className="btn-main mt-3 w-full">Save a version</button>
          </form>
          <p role="status" className="min-h-6 text-mute">
            {note}
          </p>
        </aside>
      </main>
    </div>
  )
}

/** Reports a colour once the picker closes, not on every move inside it. */
function Colour({ value, label, onPick }: { value: string; label: string; onPick: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null),
    pick = useRef(onPick)
  useEffect(() => {
    pick.current = onPick
  })
  useEffect(() => {
    const el = ref.current!
    const f = () => pick.current(el.value)
    el.addEventListener('change', f)
    return () => el.removeEventListener('change', f)
  }, [])
  useEffect(() => {
    ref.current!.value = value
  }, [value])
  return (
    <input
      ref={ref}
      type="color"
      defaultValue={value}
      aria-label={label}
      className="h-12 w-full cursor-pointer rounded-lg border border-line bg-white p-1"
    />
  )
}
