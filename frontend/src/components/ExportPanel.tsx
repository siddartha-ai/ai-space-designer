// The Download window: pictures, plans, lists and files of a project.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { toGlb, type Stage } from '../engine/exportScene'
import { rowsOf, toCsv } from '../engine/quantities'
import type { CameraView } from '../engine/SceneView'
import type { Scene } from '../engine/scene'
import type { Shot } from '../engine/shoot'
import { settled } from '../engine/textures'
import { api, messageOf, ApiError, type Project, type Render } from '../lib/api'
import { STATIC } from '../lib/env'
import { fileName, saveFile } from '../lib/save'
import { useBudget } from '../stores/budget'
import { Dialog } from './Dialog'
import { Room3D } from './Room3D'

const SIZES: [number, string][] = [
  [1280, 'Small, 1280 wide'],
  [1920, 'Full HD, 1920 wide'],
  [2560, 'Large, 2560 wide'],
  [3840, '4K, 3840 wide'],
]

export default function ExportPanel({
  scene,
  project,
  onScreen,
  roomId,
  level,
  low,
  onRender,
  onClose,
}: {
  scene: Scene
  project: Project
  /** What the editor shows right now */
  onScreen: { shot: Shot; view: CameraView } | null
  roomId?: string
  level: number | 'all'
  /** Walls cut down, as in the editor */
  low: boolean
  onRender: () => void
  onClose: () => void
}) {
  const { id, budget, problem, load } = useBudget()
  useEffect(() => void load(project.id), [load, project.id])
  const [renders, setRenders] = useState<Render[]>([]),
    [date] = useState(() => new Date()),
    [width, setWidth] = useState(1920),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [done, setDone] = useState(''),
    // the 3D file holds every floor with all of its walls, also those that the view leaves out
    [all, setAll] = useState(false)
  const stage = useRef<Stage | null>(null),
    keep = useCallback((s: Stage | null) => {
      stage.current = s
    }, [])
  useEffect(() => {
    api.renders(project.id).then(
      (r) => setRenders(r.filter((x) => x.status === 'done')),
      () => {},
    )
  }, [project.id])

  const about = { name: project.name, category: project.category, date },
    money = id === project.id ? budget : null
  const lowest = scene.rooms.reduce((a, b) => (b.level < a.level ? b : a), scene.rooms[0])
  const ready = () => {
    if (!stage.current?.picture) throw new Error('The 3D view is still loading, or 3D is not available here.')
    return stage.current
  }
  const picture = async (size: number) => {
    ready()
    await settled()
    return ready().picture!(size)
  }
  /** Makes one file at a time, and says what is going on */
  const make = (what: string, ending: string, work: () => Promise<Blob>) => async () => {
    setError('')
    setDone('')
    setBusy(what)
    try {
      const name = fileName(project.name, what, ending)
      const saved = await saveFile(name, await work())
      if (saved) setDone(`Downloaded “${saved}”.`)
    } catch (e) {
      setError(e instanceof ApiError || !(e instanceof Error) ? messageOf(e) : e.message)
    } finally {
      setBusy('')
    }
  }
  const pdf = () => import('../lib/pdf'),
    rows = () => rowsOf(scene, money!)
  const model = async () => {
    setAll(true)
    try {
      await settled()
      return await toGlb(ready())
    } finally {
      setAll(false)
    }
  }
  const design = async () =>
    new Blob(
      [
        JSON.stringify(
          {
            app: 'AI Space Designer',
            saved: about.date.toISOString(),
            name: project.name,
            category: project.category,
            scene,
            budget: money,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    )
  const view = all ? 'inside' : onScreen?.view === 'walk' ? 'inside' : (onScreen?.view ?? 'cutaway')
  const item = (name: string, about: string, run: () => Promise<void>, needs = true) => (
    <Item name={name} about={about}>
      <button
        className="btn-line"
        aria-label={`Download ${name}`}
        disabled={!!busy || !needs}
        onClick={() => void run()}
      >
        Download
      </button>
    </Item>
  )
  return (
    <Dialog title="Download" wide onClose={onClose}>
      <div className="grid gap-6 lg:h-[calc(100dvh-150px)] lg:grid-cols-[minmax(0,1fr)_440px]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="@container-size relative h-[40svh] overflow-hidden rounded-xl bg-ink lg:h-auto lg:flex-1">
            <div className="absolute inset-0 grid place-items-center">
              <div
                className="relative overflow-hidden bg-stage"
                style={{ width: 'min(100cqw, calc(100cqh * 16 / 9))', aspectRatio: '16 / 9' }}
              >
                <Room3D
                  scene={scene}
                  level={all ? 'all' : level}
                  room={all ? lowest.id : roomId}
                  view={view}
                  low={low && !all}
                  shot={all ? null : onScreen?.shot}
                  onStage={keep}
                  label="What will be in the picture. Drag to turn it."
                >
                  <p className="absolute inset-0 grid place-items-center">Loading the 3D view…</p>
                </Room3D>
                {busy && <p className="absolute inset-0 grid place-items-center bg-stage">Making the file…</p>}
              </div>
            </div>
          </div>
          <p role="status" aria-label="Downloads" className="min-h-6 text-mute">
            {busy ? `Making: ${busy}` : done || 'Drag to choose what is in the picture and on the summary.'}
          </p>
          {(error || problem) && (
            <p role="alert" className="text-wine">
              {error || `The prices could not be loaded. ${problem}`}
              {!error && (
                <button className="ml-2 min-h-11 underline" onClick={() => void load(project.id)}>
                  Try again
                </button>
              )}
            </p>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto pr-1">
          <Group title="Pictures">
            <Item name="Picture" about="The view beside this list, as in the editor. PNG.">
              <div className="flex flex-wrap justify-end gap-2">
                <select
                  aria-label="Size of the picture"
                  className="field h-11 w-auto py-0"
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value))}
                >
                  {SIZES.map(([n, text]) => (
                    <option key={n} value={n}>
                      {text}
                    </option>
                  ))}
                </select>
                <button
                  className="btn-line"
                  aria-label="Download Picture"
                  disabled={!!busy}
                  onClick={() => void make('picture', 'png', () => picture(width))()}
                >
                  Download
                </button>
              </div>
            </Item>
            {renders.map((r) => (
              <Item
                key={r.id}
                name={r.name}
                about={`Rendered, ${r.width} × ${r.height}. JPG.`}
                picture={api.pictureUrl(r.id)}
              >
                <button
                  className="btn-line"
                  aria-label={`Download ${r.name}`}
                  disabled={!!busy}
                  onClick={() => void make(r.name, 'jpg', () => api.pictureFile(r.id))()}
                >
                  Download
                </button>
              </Item>
            ))}
            {!renders.length && (
              <Item name="Rendered picture" about="Realistic light. There are none in this project yet.">
                <button className="btn-line" disabled={!!busy} onClick={onRender}>
                  Render
                </button>
              </Item>
            )}
          </Group>
          <Group title="Plans and lists">
            {item(
              'Floor plan',
              'Every floor to scale on A4, with sizes. PDF.',
              make('floor plan', 'pdf', async () => (await pdf()).planPdf(scene, about)),
            )}
            {item(
              'Project summary',
              'Picture, rooms, finishes and budget. PDF.',
              make('summary', 'pdf', async () => {
                // without 3D the summary simply has no picture
                const p = stage.current?.picture ? await picture(1600) : null
                return (await pdf()).summaryPdf(scene, rows(), money!.currency, about, p)
              }),
              !!money,
            )}
            {item(
              'Material list',
              'Floors, walls, ceilings, doors and windows. PDF.',
              make('material list', 'pdf', async () =>
                (await pdf()).listPdf(scene, rows(), money!.currency, 'materials', about),
              ),
              !!money,
            )}
            {item(
              'Furniture list',
              'Furniture and lighting with sizes. PDF.',
              make('furniture list', 'pdf', async () =>
                (await pdf()).listPdf(scene, rows(), money!.currency, 'furniture', about),
              ),
              !!money,
            )}
            {item(
              'Spreadsheet',
              'The whole budget for Excel or Google Sheets. CSV.',
              make(
                'budget',
                'csv',
                async () => new Blob([toCsv(rows(), scene.units, money!.currency)], { type: 'text/csv' }),
              ),
              !!money,
            )}
          </Group>
          <Group title="Files for other programs">
            {item(
              '3D model',
              `The whole design for Blender, SketchUp and others. GLB${STATIC ? ', in a zip file in this preview' : ''}. If you share it, name the makers on our Credits page.`,
              make('3D model', 'glb', model),
              !!lowest,
            )}
            {item('Design data', 'Every size, finish and position. JSON.', make('design', 'json', design), !!money)}
          </Group>
          <p className="text-sm text-mute">
            Plans and quantities are approximate and not checked by an architect or engineer.
          </p>
          <button className="btn-line mt-4" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  )
}
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="mb-5">
    <h3 className="border-b border-line pb-1 text-lg">{title}</h3>
    <ul className="divide-y divide-line">{children}</ul>
  </section>
)
const Item = ({
  name,
  about,
  picture,
  children,
}: {
  name: string
  about: string
  picture?: string
  children: ReactNode
}) => (
  <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
    {picture && <img src={picture} alt="" loading="lazy" className="h-11 w-16 shrink-0 rounded object-cover" />}
    <p className="min-w-40 flex-1">
      {name}
      <span className="block text-sm text-mute">{about}</span>
    </p>
    {children}
  </li>
)
