import { type ReactNode } from 'react'
import { area, dist, rectSize, stairPlan, riseOf } from '../engine/geometry'
import * as plan from '../engine/plan'
import {
  formatArea,
  formatLength,
  OPENINGS,
  PLAIN_TRIM,
  typeOf,
  wallSurface,
  type Opening,
  type OpeningType,
  type Room,
  type Scene,
  type Trim,
  isDark,
  TIMES,
  type Lighting,
  type Time,
} from '../engine/scene'
import { useEditor } from '../stores/editor'
import { hasCove } from '../engine/wallMesh'
import { Colour } from './Colour'
import { FinishPicker } from './FinishPicker'
import { LengthField } from './LengthField'
import { ObjectPanel } from './ObjectPanel'
import { percent, Slider } from './Slider'

const Title = ({ children, note }: { children: ReactNode; note?: string }) => (
  <div>
    <h2 className="text-xl break-words">{children}</h2>
    {note && <p className="text-mute">{note}</p>}
  </div>
)
const Danger = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button className="btn-line w-full text-wine" onClick={onClick}>
    {children}
  </button>
)

/** Everything that can be changed about the thing that is picked. */
export function Properties() {
  const scene = useEditor((s) => s.scene)!,
    selection = useEditor((s) => s.selection),
    change = useEditor((s) => s.change),
    select = useEditor((s) => s.select)
  const remove = (id: string) => {
    change(plan.removeItem(scene, id))
    select(null)
  }
  if (!selection) return <Whole scene={scene} />
  if (selection.type === 'room')
    return <RoomPanel key={selection.id} room={scene.rooms.find((r) => r.id === selection.id)!} scene={scene} />
  if (selection.type === 'wall')
    return <WallPanel room={scene.rooms.find((r) => r.id === selection.id)!} wall={selection.wall} scene={scene} />
  if (selection.type === 'opening')
    return (
      <OpeningPanel
        o={scene.openings.find((o) => o.id === selection.id)!}
        scene={scene}
        onRemove={() => remove(selection.id)}
      />
    )
  if (selection.type === 'partition') {
    const p = scene.partitions.find((x) => x.id === selection.id)!,
      room = scene.rooms.find((r) => r.id === p.room_id)!,
      length = dist(p.a, p.b)
    return (
      <div className="space-y-5">
        <Title note={`In ${room.name}`}>Inside wall</Title>
        <LengthField
          label="Length"
          value={length}
          units={scene.units}
          min={0.3}
          max={60}
          onChange={(v) =>
            change(
              plan.movePartition(scene, p.id, {
                b: [p.a[0] + ((p.b[0] - p.a[0]) / length) * v, p.a[1] + ((p.b[1] - p.a[1]) / length) * v],
              }),
            )
          }
        />
        <Danger onClick={() => remove(p.id)}>Remove wall</Danger>
      </div>
    )
  }
  if (selection.type === 'stairs') {
    const s = scene.stairs.find((x) => x.id === selection.id)!,
      room = scene.rooms.find((r) => r.id === s.room_id)!,
      rise = riseOf(scene, room),
      { steps, w, d } = stairPlan(s, rise)
    return (
      <div className="space-y-5">
        <Title
          note={`${steps} steps of ${Math.round((rise / steps) * 1000) / 10} cm. Takes ${formatLength(w, scene.units)} × ${formatLength(d, scene.units)}.`}
        >
          Stairs
        </Title>
        <label className="block font-medium">
          Shape
          <select
            value={s.shape}
            onChange={(e) => change(plan.editStairs(scene, s.id, { shape: e.target.value as 'u' | 'straight' }))}
            className="field mt-1 h-11 font-normal"
          >
            <option value="u">Turns back halfway</option>
            <option value="straight">Straight</option>
          </select>
        </label>
        <LengthField
          label="Width of the steps"
          value={s.width}
          units={scene.units}
          min={0.6}
          max={3}
          onChange={(width) => change(plan.editStairs(scene, s.id, { width }))}
        />
        <button
          className="btn-line w-full"
          onClick={() => change(plan.editStairs(scene, s.id, { rotation: ((s.rotation + 270) % 360) as 0 }))}
        >
          Turn a quarter
        </button>
        <Danger onClick={() => remove(s.id)}>Remove stairs</Danger>
      </div>
    )
  }
  return <ObjectPanel o={scene.objects.find((x) => x.id === selection.id)!} scene={scene} />
}

function Whole({ scene }: { scene: Scene }) {
  const total = scene.rooms.reduce((n, r) => n + area(r.points), 0)
  return (
    <div className="space-y-5">
      <Title
        note={`${formatArea(total, scene.units)} of floor in ${scene.rooms.length} ${scene.rooms.length === 1 ? 'room' : 'rooms'}`}
      >
        Whole design
      </Title>
      <Light scene={scene} />
      <p className="text-mute">Pick a room, wall, door, window or piece of furniture to change it.</p>
    </div>
  )
}

const COMPASS = ['top', 'top right', 'right', 'bottom right', 'bottom', 'bottom left', 'left', 'top left']
/** Time of day, sun and light from the sky for the whole design */
function Light({ scene }: { scene: Scene }) {
  const { change, commit } = useEditor.getState(),
    l = scene.lighting,
    dark = isDark(l)
  const set = (part: Partial<Lighting>, live = false) => change({ ...scene, lighting: { ...l, ...part } }, live)
  // a slider changes the view as it moves, and counts as one step for undo
  const slide = (f: (v: number) => Partial<Lighting>) => ({
    onMove: (v: number) => set(f(v), true),
    onDone: commit,
  })
  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">Light</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        {(Object.entries(TIMES) as [Time, string][]).map(([k, name]) => (
          <button
            key={k}
            aria-pressed={l.preset === k}
            onClick={() => set({ preset: k })}
            className="btn-line px-2 aria-pressed:border-wine aria-pressed:bg-wine aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <Slider
        label={dark ? 'Moonlight' : 'Sun'}
        value={l.sun ?? 1}
        min={0}
        max={2}
        step={0.05}
        show={(v) => (v ? percent(v) : 'Off')}
        {...slide((sun) => ({ sun }))}
      />
      <Slider
        label="Light all around"
        value={l.ambient ?? 1}
        min={0.1}
        max={2}
        step={0.05}
        show={percent}
        {...slide((ambient) => ({ ambient }))}
      />
      <Check
        on={l.turn != null || l.height != null}
        set={(on) => set(on ? { turn: 225, height: 35 } : { turn: null, height: null })}
      >
        Choose where the sun stands
      </Check>
      {l.turn != null && (
        <Slider
          label="Sun comes from"
          value={l.turn}
          min={0}
          max={345}
          step={15}
          show={(v) => `${COMPASS[Math.round(v / 45) % 8]} of the plan`}
          {...slide((turn) => ({ turn }))}
        />
      )}
      {l.height != null && (
        <Slider
          label="Height of the sun"
          value={l.height}
          min={5}
          max={80}
          step={5}
          show={(v) => `${v}°`}
          {...slide((height) => ({ height }))}
        />
      )}
      <p className="text-mute">Add lamps from the furniture list, under Lighting.</p>
    </fieldset>
  )
}

function RoomPanel({ room, scene }: { room: Room; scene: Scene }) {
  const change = useEditor((s) => s.change),
    select = useEditor((s) => s.select),
    size = rectSize(room.points)
  const set = (part: Partial<Room>) => change(plan.editRoom(scene, room.id, part))
  return (
    <div className="space-y-5">
      <label className="block font-medium">
        Room name
        <input
          key={room.name}
          defaultValue={room.name}
          maxLength={80}
          className="field mt-1 h-11 font-normal"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const name = e.target.value.trim()
            if (name && name !== room.name) set({ name })
            else e.target.value = room.name
          }}
        />
      </label>
      {size ? (
        <div className="grid grid-cols-2 gap-3">
          <LengthField
            label="Length"
            value={size.length}
            units={scene.units}
            min={0.8}
            max={80}
            onChange={(length) => change(plan.setRoomSize(scene, room.id, { length }))}
          />
          <LengthField
            label="Width"
            value={size.width}
            units={scene.units}
            min={0.8}
            max={80}
            onChange={(width) => change(plan.setRoomSize(scene, room.id, { width }))}
          />
        </div>
      ) : (
        <p className="text-mute">
          {formatArea(area(room.points), scene.units)}, {room.points.length} walls. Pick a wall to change its length.
        </p>
      )}
      <LengthField
        label="Height"
        value={room.height}
        units={scene.units}
        min={2}
        max={20}
        onChange={(h) => change(plan.setRoomHeight(scene, room.id, h))}
      />
      <FinishPicker label="Floor" place="floor" value={room.floor} onChange={(floor) => set({ floor })} />
      <FinishPicker label="Walls" place="wall" value={room.walls} onChange={(walls) => set({ walls })} />
      <FinishPicker label="Ceiling" place="ceiling" value={room.ceiling} onChange={(ceiling) => set({ ceiling })} />
      <Details room={room} scene={scene} set={(trim) => set({ trim })} />
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-line px-2"
          onClick={() => {
            const [s, id] = plan.duplicateRoom(scene, room.id)
            change(s)
            select({ type: 'room', id })
          }}
        >
          Duplicate
        </button>
        <button className="btn-line px-2" onClick={() => change(plan.turnRoom(scene, room.id))}>
          Turn a quarter
        </button>
      </div>
      {scene.rooms.length > 1 && (
        <Danger
          onClick={() => {
            change(plan.removeRooms(scene, [room.id]))
            select(null)
          }}
        >
          Remove room
        </Danger>
      )}
    </div>
  )
}

const Check = ({
  on,
  set,
  disabled,
  children,
}: {
  on: boolean
  set: (on: boolean) => void
  disabled?: boolean
  children: ReactNode
}) => (
  <label className="flex min-h-11 items-center gap-2.5 has-disabled:opacity-50">
    <input
      type="checkbox"
      checked={on}
      disabled={disabled}
      onChange={(e) => set(e.target.checked)}
      className="size-4 shrink-0 accent-wine"
    />
    {children}
  </label>
)
/** Skirting boards, beams and light in the ceiling */
function Details({ room, scene, set }: { room: Room; scene: Scene; set: (t: Trim) => void }) {
  const t = room.trim ?? PLAIN_TRIM,
    { skirting, beam } = t,
    fits = hasCove(room.points)
  return (
    <details className="rounded-lg border border-line px-3">
      <summary className="flex min-h-11 items-center font-medium">Skirting and ceiling</summary>
      <div className="space-y-2 pb-3">
        <div className="grid grid-cols-[minmax(0,1fr)_48px] items-end gap-2">
          <LengthField
            label="Skirting height"
            value={skirting.height}
            units={scene.units}
            min={0.01}
            max={0.4}
            onChange={(height) => set({ ...t, skirting: { ...skirting, height } })}
          />
          <Colour
            value={skirting.color}
            label="Skirting colour"
            onPick={(color) => set({ ...t, skirting: { ...skirting, color } })}
          />
        </div>
        <Check
          on={!!beam}
          set={(on) => set({ ...t, beam: on ? { height: 0.2, depth: 0.12, color: '#a97c50' } : null })}
        >
          Beam along the top of the walls
        </Check>
        {beam && (
          <Colour value={beam.color} label="Beam colour" onPick={(color) => set({ ...t, beam: { ...beam, color } })} />
        )}
        <Check on={!!t.cove && fits} disabled={!fits} set={(cove) => set({ ...t, cove })}>
          Hidden light around the ceiling
        </Check>
        <Check on={!!t.downlights} set={(downlights) => set({ ...t, downlights })}>
          Small lights in the ceiling
        </Check>
      </div>
    </details>
  )
}

function WallPanel({ room, wall, scene }: { room: Room; wall: number; scene: Scene }) {
  const change = useEditor((s) => s.change),
    select = useEditor((s) => s.select)
  const a = room.points[wall],
    b = room.points[(wall + 1) % room.points.length],
    length = dist(a, b)
  const add = (type: OpeningType) => {
    const [s, id] = plan.addOpening(scene, type, {
      host: room.id,
      wall,
      length,
      height: room.height,
      offset: length / 2,
    })
    if (id) {
      change(s)
      select({ type: 'opening', id })
    }
  }
  return (
    <div className="space-y-5">
      <Title note={room.name}>Wall</Title>
      <LengthField
        label="Length"
        value={length}
        units={scene.units}
        min={0.3}
        max={80}
        onChange={(v) => change(plan.setWallLength(scene, room.id, wall, v))}
      />
      <div>
        <h3 className="mb-1.5 font-medium">Add to this wall</h3>
        <div className="grid grid-cols-2 gap-2">
          {OPENING_TYPES.map((k) => (
            <button key={k} className="btn-line px-2 leading-tight" disabled={length < 0.7} onClick={() => add(k)}>
              {OPENINGS[k].name}
            </button>
          ))}
        </div>
      </div>
      <FinishPicker
        key={wall}
        label="Finish on this wall"
        place="wall"
        value={wallSurface(room, wall)}
        onChange={(s) => change(plan.finishWall(scene, room.id, wall, s))}
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-line px-2 leading-tight"
          onClick={() => change(plan.editRoom(scene, room.id, { walls: wallSurface(room, wall), own_walls: {} }))}
        >
          Use on every wall
        </button>
        <button
          className="btn-line px-2 leading-tight"
          disabled={!room.own_walls?.[wall]}
          onClick={() => change(plan.finishWall(scene, room.id, wall, null))}
        >
          Same as the others
        </button>
      </div>
      <button
        className="btn-line w-full"
        disabled={length < 1.2}
        onClick={() => {
          change(plan.stepWall(scene, room.id, wall))
          select({ type: 'room', id: room.id })
        }}
      >
        Push out half of this wall
      </button>
      <button className="btn-line w-full" onClick={() => select({ type: 'room', id: room.id })}>
        Go to {room.name}
      </button>
    </div>
  )
}

const OPENING_TYPES = Object.keys(OPENINGS) as OpeningType[]
function OpeningPanel({ o, scene, onRemove }: { o: Opening; scene: Scene; onRemove: () => void }) {
  const change = useEditor((s) => s.change),
    h = plan.hostOf(scene, o),
    units = scene.units,
    type = typeOf(o)
  const set = (part: Partial<Opening>) => change(plan.editOpening(scene, o.id, part))
  return (
    <div className="space-y-5">
      <Title note={`In a wall of ${h.room.name}`}>{OPENINGS[type].name}</Title>
      <label className="block font-medium">
        Kind
        <select
          value={type}
          className="field mt-1 h-11 font-normal"
          onChange={(e) => {
            const { kind, style, width, height, sill } = OPENINGS[e.target.value as OpeningType]
            set({ kind, style, sill, height, width: Math.min(width, h.length) })
          }}
        >
          {OPENING_TYPES.map((k) => (
            <option key={k} value={k}>
              {OPENINGS[k].name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <LengthField
          label="Width"
          value={o.width}
          units={units}
          min={0.3}
          max={Math.max(0.3, h.length)}
          onChange={(width) => set({ width })}
        />
        <LengthField
          label="Height"
          value={o.height}
          units={units}
          min={0.3}
          max={h.height}
          onChange={(height) => set({ height })}
        />
        {o.kind === 'window' && (
          <LengthField
            label="Above floor"
            value={o.sill}
            units={units}
            min={0}
            max={h.height - 0.3}
            onChange={(sill) => set({ sill })}
          />
        )}
        <LengthField
          label="From corner"
          value={Math.max(0, o.offset - o.width / 2)}
          units={units}
          min={0}
          max={Math.max(0, h.length - o.width)}
          onChange={(v) => set({ offset: v + o.width / 2 })}
        />
      </div>
      {o.kind === 'window' && (
        <Check on={o.bar != null} set={(on) => set({ bar: on ? Math.min(0.9, o.height / 2) : null })}>
          A bar across the glass
        </Check>
      )}
      {o.kind !== 'opening' && (
        <div className="grid grid-cols-[minmax(0,1fr)_48px] items-center gap-2">
          <p className="font-medium">Frame colour</p>
          <Colour value={o.frame ?? '#f7f3ee'} label="Frame colour" onPick={(frame) => set({ frame })} />
        </div>
      )}
      <Danger onClick={onRemove}>Remove {OPENINGS[type].name.toLowerCase()}</Danger>
    </div>
  )
}
