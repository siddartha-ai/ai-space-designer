import { useCallback, useRef, useState, type ReactNode } from 'react'
import type { Drive } from '../engine/Walker'
import type { CameraView } from '../engine/SceneView'
import { area } from '../engine/geometry'
import type { Scene } from '../engine/scene'
import { Room3D } from './Room3D'
import { WalkBar } from './WalkBar'

const VIEWS: [CameraView, string][] = [
  ['cutaway', 'Outside'],
  ['top', 'From above'],
  ['inside', 'Inside'],
  ['walk', 'Walk'],
]

/** A design to look at and walk through, without changing it. `children` are the buttons at the end of the header. */
export function Viewer({
  scene,
  name,
  about,
  children,
}: {
  scene: Scene
  name: string
  about: ReactNode
  children?: ReactNode
}) {
  const floors = scene.levels.length
  const [picked, setPicked] = useState<number | 'all'>(floors > 1 ? 'all' : 0),
    [view, setView] = useState<CameraView>('cutaway'),
    [room, setRoom] = useState(''),
    [walk, setWalk] = useState({ start: { room: '', n: 0 }, here: '', full: false }),
    drive = useRef<Drive>({ x: 0, z: 0 })
  // the design may change while somebody looks at it
  const level = picked !== 'all' && picked >= floors ? 0 : picked,
    here = scene.rooms.filter((r) => level === 'all' || r.level === level),
    best = [...here].sort(
      (a, b) => Number(a.use === 'hallway') - Number(b.use === 'hallway') || area(b.points) - area(a.points),
    )[0],
    stand = here.find((r) => r.id === room) ?? best,
    walking = view === 'walk',
    whole = level === 'all' && (view === 'cutaway' || view === 'top')
  const enter = useCallback(
    (id: string) => setWalk((w) => ({ start: { room: id, n: w.start.n + 1 }, here: id, full: false })),
    [],
  )
  const look = (v: CameraView) => {
    if (v === 'walk' && stand) enter(stand.id)
    setView(v)
  }
  const tab = 'min-h-11 rounded-lg px-3 aria-pressed:bg-wine aria-pressed:text-white'
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-xl">{name}</h1>
          <div className="text-mute">{about}</div>
        </div>
        {children}
      </header>
      {scene.rooms.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5 text-[15px]">
          <div role="group" aria-label="Camera" className="mr-auto flex flex-wrap gap-0.5">
            {VIEWS.map(([v, n]) => (
              <button key={v} aria-pressed={view === v} onClick={() => look(v)} className={tab}>
                {n}
              </button>
            ))}
          </div>
          {floors > 1 && !walking && (
            <select
              aria-label="Floor"
              className="field h-11 w-auto py-0"
              value={level}
              onChange={(e) => setPicked(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            >
              <option value="all">Whole building</option>
              {scene.levels.map((l, i) => (
                <option key={i} value={i}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          {view === 'inside' && here.length > 1 && (
            <select
              aria-label="Room"
              className="field h-11 w-auto py-0"
              value={stand?.id}
              onChange={(e) => setRoom(e.target.value)}
            >
              {here.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <main className="relative flex-1 bg-stage">
        {stand ? (
          <Room3D
            scene={scene}
            level={whole ? 'all' : stand.level}
            view={view}
            low={scene.rooms.length > 1 && !whole}
            room={walking ? walk.here : stand.id}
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
            label={walking ? `Walking through ${name}` : `${name} in 3D. Drag to turn it.`}
          >
            <p className="absolute inset-0 grid place-items-center text-ink">Loading the 3D view…</p>
          </Room3D>
        ) : (
          <p className="absolute inset-0 grid place-items-center p-6 text-center">
            There is nothing on this floor yet.
          </p>
        )}
        {walking && (
          <WalkBar
            rooms={scene.rooms}
            levels={scene.levels}
            here={walk.here}
            full={walk.full}
            drive={drive}
            onGo={enter}
            onLeave={() => setView('cutaway')}
          />
        )}
      </main>
    </div>
  )
}
