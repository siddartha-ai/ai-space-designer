// The Render panel: frame the picture on the left, choose light and quality on the right, and keep the results.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { solids, toGlb, type Stage } from '../engine/exportScene'
import { elevation } from '../engine/geometry'
import type { CameraView } from '../engine/SceneView'
import type { Scene } from '../engine/scene'
import {
  CAMERAS,
  lens,
  LIGHT_AT,
  LIGHTS,
  setupFor,
  shotFrom,
  shotOf,
  type CameraName,
  type LightName,
  type Setup,
  type Shot,
} from '../engine/shoot'
import { NotSupported, trace } from '../engine/trace'
import { api, messageOf, type Render, type RenderQuality } from '../lib/api'
import { fileName, saveFile } from '../lib/save'
import { Dialog } from './Dialog'
import { Room3D } from './Room3D'

const QUALITY: Record<RenderQuality, [string, string]> = {
  preview: ['Preview', 'Quick and a little rough, to check light and camera.'],
  high: ['High', 'Clean, for showing to others.'],
  ultra: ['Ultra', 'The finest detail. Takes much longer.'],
}
const SIZES: [number, string][] = [
  [1280, 'Small, 1280'],
  [1920, 'Full HD, 1920'],
  [2560, 'Large, 2560'],
  [3840, '4K, 3840'],
]
const SHAPES: Record<string, [string, number]> = {
  wide: ['Wide 16:9', 16 / 9],
  photo: ['Photo 3:2', 3 / 2],
  square: ['Square', 1],
  tall: ['Portrait 4:5', 4 / 5],
}
const BLUR: Record<string, [string, number | undefined]> = {
  none: ['Everything sharp', undefined],
  some: ['Soft background', 1.8],
  much: ['Very soft background', 0.7],
}
/** One press for the size and quality together */
const PRESETS: [string, string, RenderQuality, number][] = [
  ['Draft', 'To check light and camera', 'preview', 1280],
  ['Balanced', 'To show to others', 'high', 1920],
  ['High quality', 'To print or present', 'ultra', 2560],
]
const FLAT: CameraName[] = ['isometric', 'top']
const OPEN: Render['status'][] = ['waiting', 'queued', 'running']
const sizeOf = (long: number, aspect: number): [number, number] =>
  aspect >= 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long]
/** Millimetres of a lens from its angle of view */
const mmOf = (fov: number) => Math.round(12 / Math.tan((fov * Math.PI) / 360))
/** Distance to what is in the middle of the picture */
function focusOf(stage: Stage) {
  const root = solids(stage.scene)
  root.updateMatrixWorld(true)
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(0, -0.12), stage.camera)
  return ray.intersectObject(root)[0]?.distance
}

export default function RenderPanel({
  scene,
  projectId,
  roomId,
  onScreen,
  onClose,
}: {
  scene: Scene
  projectId: string
  /** The room to start with */
  roomId: string
  /** What the editor shows right now */
  onScreen: { shot: Shot; view: CameraView } | null
  onClose: () => void
}) {
  const [room, setRoom] = useState(roomId),
    [camera, setCamera] = useState<CameraName>('corner'),
    [turn, setTurn] = useState(0),
    [shape, setShape] = useState('wide'),
    [long, setLong] = useState(1920),
    [quality, setQuality] = useState<RenderQuality>('high'),
    [light, setLight] = useState<LightName>(LIGHT_AT[scene.lighting.preset]),
    [warmth, setWarmth] = useState(0),
    [kelvin, setKelvin] = useState(2900),
    [brightness, setBrightness] = useState(0),
    [contrast, setContrast] = useState<Setup['contrast'] | ''>(''),
    [blur, setBlur] = useState('none')
  const at = scene.rooms.find((r) => r.id === room) ?? scene.rooms[0],
    aspect = SHAPES[shape][1]
  const [shot, setShot] = useState<Shot>(() => shotOf(scene, at, 'corner', aspect)),
    [reset, setReset] = useState(0)
  const stage = useRef<Stage | null>(null),
    keep = useCallback((s: Stage | null) => {
      stage.current = s
    }, [])
  const [renders, setRenders] = useState<Render[]>([]),
    [server, setServer] = useState<boolean | null>(null),
    [open, setOpen] = useState<string | null>(null),
    [busy, setBusy] = useState(''),
    [part, setPart] = useState(0),
    [error, setError] = useState('')
  const own = useRef<{ id: string; stop: AbortController } | null>(null),
    live = useRef<HTMLDivElement>(null)

  const load = useCallback(
    () =>
      api.renders(projectId).then(
        (r) => setRenders(r),
        (e) => setError(messageOf(e)),
      ),
    [projectId],
  )
  useEffect(() => {
    void load()
    api.renderEngine().then(
      (e) => setServer(e.cycles),
      () => setServer(false),
    )
    return () => own.current?.stop.abort()
  }, [load])
  const waiting = renders.some((r) => r.engine === 'cycles' && OPEN.includes(r.status))
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => void load(), 1500)
    return () => clearInterval(t)
  }, [waiting, load])

  const flat = FLAT.includes(camera)
  const frame = (name: CameraName, r = at, n = 0, a = aspect) => {
    setCamera(name)
    setTurn(n)
    setOpen(null)
    if (name !== 'now') setShot(shotOf(scene, r, name, a, n))
    else if (onScreen) setShot(onScreen.shot)
    setReset((x) => x + 1)
  }
  /** Changes the camera from where the person has turned it to */
  const adjust = (part: Partial<{ fov: number; y: number }>) => {
    if (!stage.current) return
    const s = shotFrom(stage.current)
    if (part.y !== undefined) {
      s.to[1] += part.y - s.at[1]
      s.at[1] = part.y
    }
    if (part.fov) s.fov = part.fov
    setShot(s)
  }
  const view: CameraView =
      camera === 'now'
        ? onScreen?.view === 'walk'
          ? 'inside'
          : (onScreen?.view ?? 'inside')
        : flat
          ? 'cutaway'
          : 'inside',
    ground = elevation(scene, at.level)

  const start = async () => {
    const s = stage.current
    if (!s) return setError('The 3D view is still loading. Try again in a moment.')
    setError('')
    setBusy('Preparing the room')
    setPart(0)
    let id = ''
    try {
      const height = shot.height && tallOf(s, shot),
        setup = setupFor(scene, s, {
          light,
          kelvin,
          warmth,
          brightness,
          contrast: contrast || undefined,
          height,
          focus: BLUR[blur][1] && focusOf(s),
          fstop: BLUR[blur][1],
          level: at.level,
        }),
        size = sizeOf(long, aspect)
      const r = await api.askRender(projectId, {
        name: `${at.name}, ${LIGHTS[light].name.toLowerCase()}`,
        engine: server ? 'cycles' : 'browser',
        quality,
        size,
        setup,
      })
      id = r.id
      if (server) {
        await api.sendModel(id, await toGlb(s))
      } else {
        const stop = new AbortController()
        own.current = { id, stop }
        setBusy('Following the light')
        const picture = await trace(s, setup, size, quality, {
          signal: stop.signal,
          onProgress: setPart,
          show: (c) => {
            c.className = 'absolute inset-0 size-full'
            if (c.parentElement !== live.current) live.current?.append(c)
          },
        })
        await api.sendPicture(id, picture)
      }
      await load()
      setOpen(id)
    } catch (e) {
      const stopped = e instanceof DOMException && e.name === 'AbortError'
      if (!stopped) setError(e instanceof NotSupported ? e.message : messageOf(e))
      if (id) await api.deleteRender(id).catch(() => {})
    } finally {
      own.current = null
      live.current?.replaceChildren()
      setBusy('')
    }
  }
  const remove = async (r: Render) => {
    if (r.status === 'done' && !confirm('Remove this picture? It cannot be brought back.')) return
    try {
      if (OPEN.includes(r.status)) await api.cancelRender(r.id)
      await api.deleteRender(r.id)
      if (open === r.id) setOpen(null)
    } catch (e) {
      setError(messageOf(e))
    }
    await load()
  }
  const download = async (r: Render) => {
    try {
      await saveFile(fileName(r.name, '', 'jpg'), await api.pictureFile(r.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : messageOf(e))
    }
  }
  const listed = renders.filter((r) => r.status !== 'waiting' && r.status !== 'cancelled'),
    shown = listed.find((r) => r.id === open)
  const box = useMemo(() => ({ width: `min(100cqw, calc(100cqh * ${aspect}))`, aspectRatio: String(aspect) }), [aspect])

  return (
    <Dialog title="Render a picture" wide onClose={onClose}>
      <div className="grid gap-5 lg:h-[calc(100dvh-150px)] lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="@container-size relative h-[48svh] overflow-hidden rounded-xl bg-ink lg:h-auto lg:flex-1">
            {/* stays in place while a finished picture is on top, so that the camera is kept */}
            <div className="absolute inset-0 grid place-items-center">
              <div className="relative overflow-hidden bg-stage" style={box}>
                <Room3D
                  scene={scene}
                  level={at.level}
                  room={at.id}
                  view={view}
                  shot={shot}
                  reset={reset}
                  onStage={keep}
                  label="What will be in the picture. Drag to turn the camera."
                >
                  <p className="absolute inset-0 grid place-items-center">Loading the 3D view…</p>
                </Room3D>
                <div ref={live} className="pointer-events-none absolute inset-0" />
              </div>
            </div>
            {shown && (
              <div className="absolute inset-0 grid place-items-center bg-ink p-2">
                {shown.status === 'done' ? (
                  <img
                    src={api.pictureUrl(shown.id)}
                    alt={shown.name}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <Working render={shown} onCancel={() => void remove(shown)} />
                )}
              </div>
            )}
            {busy && (
              <div className="absolute inset-x-4 bottom-4 mx-auto max-w-sm rounded-xl bg-white p-4">
                <Bar part={part} label={busy} />
                {!server && (
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-sm text-mute">Keep this page open.</p>
                    <button className="min-h-11 text-wine underline" onClick={() => own.current?.stop.abort()}>
                      Stop
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {shown?.status === 'done' && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto min-w-0">
                <span className="font-semibold">{shown.name}</span>
                <span className="block text-sm text-mute">
                  {shown.width} × {shown.height}, {QUALITY[shown.quality][0].toLowerCase()} quality,{' '}
                  {shown.engine === 'cycles' ? 'made with Blender Cycles' : 'made by this browser'}
                </span>
              </p>
              <button className="btn-line" onClick={() => void remove(shown)}>
                Remove
              </button>
              <button className="btn-line" onClick={() => setOpen(null)}>
                Back to the camera
              </button>
              <button className="btn-main" onClick={() => void download(shown)}>
                Download
              </button>
              <p className="w-full text-sm text-mute">A picture of the idea, not a drawing to build from.</p>
            </div>
          )}
          {listed.length > 0 && (
            <ul aria-label="Pictures of this project" className="flex shrink-0 gap-2 overflow-x-auto p-1">
              {listed.map((r) => (
                <li key={r.id} className="shrink-0">
                  <button
                    aria-pressed={open === r.id}
                    aria-label={`${r.name}, ${r.status === 'done' ? 'ready' : r.status}`}
                    onClick={() => setOpen(r.id)}
                    className="grid h-16 w-24 place-items-center overflow-hidden rounded-lg bg-stage text-sm outline-wine aria-pressed:outline-3"
                  >
                    {r.status === 'done' ? (
                      <img src={api.pictureUrl(r.id)} alt="" loading="lazy" className="size-full object-cover" />
                    ) : r.status === 'failed' ? (
                      'Failed'
                    ) : (
                      `${Math.round(r.progress * 100)}%`
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            void start()
          }}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-4">
            <div role="group" aria-label="Ready-made settings" className="grid grid-cols-3 gap-2">
              {PRESETS.map(([name, text, q, n]) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={quality === q && long === n}
                  onClick={() => {
                    setQuality(q)
                    setLong(n)
                  }}
                  className="rounded-lg border border-line px-2 py-2 text-left hover:border-wine aria-pressed:border-wine aria-pressed:bg-blush"
                >
                  <span className="block font-medium">{name}</span>
                  <span className="block text-sm leading-snug text-mute">{text}</span>
                </button>
              ))}
            </div>
            <Pick label="Camera" value={camera} set={(v) => frame(v as CameraName)}>
              {Object.entries(CAMERAS)
                .filter(([k]) => k !== 'now' || onScreen)
                .map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
            </Pick>
            {scene.rooms.length > 1 && camera !== 'now' && (
              <Pick
                label="Room"
                value={at.id}
                set={(v) => {
                  setRoom(v)
                  frame(
                    camera,
                    scene.rooms.find((r) => r.id === v)!,
                  )
                }}
              >
                {scene.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Pick>
            )}
            <div className="flex flex-wrap items-center gap-x-4">
              {['corner', 'wide', 'detail', 'isometric'].includes(camera) && (
                <button
                  type="button"
                  className="min-h-11 text-wine underline"
                  onClick={() => frame(camera, at, turn + 1)}
                >
                  From another corner
                </button>
              )}
              <p className="text-sm text-mute">Drag the picture to turn the camera.</p>
            </div>
            {!shot.height && (
              <Slide label="Lens" value={mmOf(shot.fov)} min={14} max={70} set={(v) => adjust({ fov: lens(v) })}>
                {(v) => `${v} mm`}
              </Slide>
            )}
            {view === 'inside' && (
              <Slide
                label="Camera height"
                value={Math.min(at.height - 0.2, Math.max(0.3, shot.at[1] - ground))}
                min={0.3}
                max={at.height - 0.2}
                step={0.05}
                set={(v) => adjust({ y: ground + v })}
              >
                {(v) => (scene.units === 'm' ? `${v.toFixed(2)} m` : `${(v / 0.3048).toFixed(1)} ft`)}
              </Slide>
            )}
            <Pick label="Light" value={light} set={(v) => setLight(v as LightName)}>
              {Object.entries(LIGHTS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l.name}
                </option>
              ))}
            </Pick>
            <Slide label="Colour of the picture" value={warmth} min={-1} max={1} step={0.1} set={setWarmth}>
              {(v) => (Math.abs(v) < 0.05 ? 'Neutral' : v > 0 ? 'Warmer' : 'Cooler')}
            </Slide>
            {LIGHTS[light].lamps > 0 && (
              <Slide label="Colour of the lamps" value={kelvin} min={2200} max={5000} step={100} set={setKelvin}>
                {(v) => `${v} K`}
              </Slide>
            )}
            <Slide label="Brightness" value={brightness} min={-1.5} max={1.5} step={0.1} set={setBrightness}>
              {(v) => (Math.abs(v) < 0.05 ? 'Automatic' : v > 0 ? 'Lighter' : 'Darker')}
            </Slide>
            <div className="grid grid-cols-2 gap-3">
              <Pick label="Contrast" value={contrast} set={(v) => setContrast(v as Setup['contrast'] | '')}>
                <option value="">Automatic</option>
                <option value="soft">Soft</option>
                <option value="strong">Strong</option>
              </Pick>
              {!shot.height && (
                <Pick label="Focus" value={blur} set={setBlur}>
                  {Object.entries(BLUR).map(([k, [n]]) => (
                    <option key={k} value={k}>
                      {n}
                    </option>
                  ))}
                </Pick>
              )}
              <Pick
                label="Shape"
                value={shape}
                set={(v) => {
                  setShape(v)
                  if (camera !== 'now') frame(camera, at, turn, SHAPES[v][1])
                }}
              >
                {Object.entries(SHAPES).map(([k, [n]]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </Pick>
              <Pick label="Size" value={long} set={(v) => setLong(Number(v))}>
                {SIZES.map(([n, t]) => (
                  <option key={n} value={n}>
                    {t}
                  </option>
                ))}
              </Pick>
            </div>
            <fieldset>
              <legend className="mb-1.5 font-medium">Quality</legend>
              <div className="flex rounded-lg border border-line p-0.5">
                {(Object.keys(QUALITY) as RenderQuality[]).map((q) => (
                  <button
                    type="button"
                    key={q}
                    aria-pressed={quality === q}
                    onClick={() => setQuality(q)}
                    className="min-h-11 flex-1 rounded-md aria-pressed:bg-wine aria-pressed:text-white"
                  >
                    {QUALITY[q][0]}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-sm text-mute">{QUALITY[quality][1]}</p>
            </fieldset>
          </div>
          <div className="border-t border-line pt-3">
            {error && (
              <p role="alert" className="mb-3 rounded-lg bg-blush p-3 text-wine">
                {error}
              </p>
            )}
            {server === false && (
              <p className="mb-3 text-sm text-mute">
                There is no render server here, so your own computer follows the light. A fast graphics card helps, and
                the result is a little less fine.
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" className="btn-line" onClick={onClose}>
                Close
              </button>
              <button className="btn-main flex-1" disabled={server === null || busy !== ''}>
                {busy ? 'Working…' : 'Render'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </Dialog>
  )
}

/** Height in metres of what a far camera shows, also after the person has zoomed */
function tallOf(stage: Stage, shot: Shot) {
  const far = new THREE.Vector3(...shot.to)
    .sub(stage.camera.position)
    .dot(stage.camera.getWorldDirection(new THREE.Vector3()))
  return Math.max(0.2, 2 * Math.tan((stage.camera.fov * Math.PI) / 360) * far)
}

const Bar = ({ part, label }: { part: number; label: string }) => (
  <div>
    <p className="flex justify-between gap-3" role="status">
      <span>{label}</span>
      <span>{Math.round(part * 100)}%</span>
    </p>
    <progress value={part} max={1} aria-label={label} className="mt-1.5 h-2 w-full accent-wine" />
  </div>
)
function Working({ render: r, onCancel }: { render: Render; onCancel: () => void }) {
  const failed = r.status === 'failed'
  return (
    <div className="w-[min(380px,90%)] rounded-xl bg-white p-5">
      {failed ? (
        <p role="alert">{r.message ?? 'This picture could not be made.'}</p>
      ) : (
        <>
          <Bar part={r.progress} label={r.status === 'running' ? 'Making the picture' : 'Waiting for its turn'} />
          <p className="mt-3 text-sm text-mute">You can close this and go on designing. The picture is kept here.</p>
        </>
      )}
      <button className="mt-2 min-h-11 text-wine underline" onClick={onCancel}>
        {failed ? 'Remove' : 'Stop'}
      </button>
    </div>
  )
}
function Pick({
  label,
  value,
  set,
  children,
}: {
  label: string
  value: string | number
  set: (v: string) => void
  children: ReactNode
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block font-medium">{label}</span>
      <select aria-label={label} className="field h-11" value={value} onChange={(e) => set(e.target.value)}>
        {children}
      </select>
    </label>
  )
}
function Slide({
  label,
  value,
  min,
  max,
  step = 1,
  set,
  children,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  set: (v: number) => void
  children: (v: number) => string
}) {
  return (
    <label className="block">
      <span className="flex justify-between">
        <span className="font-medium">{label}</span>
        <span className="text-mute">{children(value)}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={children(value)}
        className="h-9 w-full accent-wine"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  )
}
