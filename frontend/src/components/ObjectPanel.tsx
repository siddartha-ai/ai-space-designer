import * as plan from '../engine/plan'
import { givesLight } from '../engine/lamps'
import { hangs, KINDS, PLAIN_LAMP, sizeOf, type Lamp, type Scene, type SceneObject } from '../engine/scene'
import { useEditor } from '../stores/editor'
import { LengthField } from './LengthField'
import { Thumb } from './Library'
import { Colour } from './Colour'
import { percent, Slider } from './Slider'

/** Size, turn, colour and place of a piece of furniture. */
export function ObjectPanel({ o, scene }: { o: SceneObject; scene: Scene }) {
  const { change, select } = useEditor.getState()
  const k = KINDS[o.kind],
    size = sizeOf(o),
    room = scene.rooms.find((r) => r.id === o.room_id)!,
    locked = !!o.locked,
    changed = o.scale?.some((v) => v !== 1)
  const set = (part: Partial<SceneObject>) => change(plan.editObject(scene, o.id, part))
  const side = (label: string, s: 'w' | 'h' | 'd') => (
    <LengthField
      label={label}
      value={size[s]}
      units={scene.units}
      min={k[s] * 0.25}
      max={k[s] * 4}
      disabled={locked}
      onChange={(v) => change(plan.resizeObject(scene, o.id, s, v))}
    />
  )
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Thumb kind={o.kind} className="w-20 shrink-0 rounded-lg border border-line" />
        <div className="min-w-0">
          <h2 className="text-xl break-words">{k.name}</h2>
          <p className="text-mute">In {room.name}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {side('Width', 'w')}
        {side('Depth', 'd')}
        {side('Height', 'h')}
      </div>
      {changed && !locked && (
        <button className="min-h-10 text-wine underline" onClick={() => set({ scale: [1, 1, 1] })}>
          Back to its real size
        </button>
      )}
      {hangs(o.kind) ? (
        <LengthField
          label="Middle above the floor"
          value={o.y}
          units={scene.units}
          min={size.h / 2}
          max={Math.max(size.h / 2, room.height - size.h / 2)}
          disabled={locked}
          onChange={(y) => set({ y })}
        />
      ) : (
        <div>
          <span className="font-medium" id="turn">
            Turned {o.rotation}°
          </span>
          <input
            type="range"
            aria-labelledby="turn"
            min={0}
            max={345}
            step={15}
            value={o.rotation}
            disabled={locked}
            onChange={(e) => change(plan.editObject(scene, o.id, { rotation: Number(e.target.value) }), true)}
            onPointerUp={() => useEditor.getState().commit()}
            onKeyUp={() => useEditor.getState().commit()}
            onBlur={() => useEditor.getState().commit()}
            className="mt-2 h-8 w-full accent-wine"
          />
          <button
            className="btn-line mt-1 w-full"
            disabled={locked}
            onClick={() => set({ rotation: (o.rotation + 270) % 360 })}
          >
            Turn a quarter
          </button>
        </div>
      )}
      {k.tint && (
        <div className="grid grid-cols-[minmax(0,1fr)_48px] items-center gap-2">
          <div>
            <p className="font-medium">Colour</p>
            {o.color ? (
              <button className="min-h-9 text-wine underline" disabled={locked} onClick={() => set({ color: null })}>
                Back to its own colour
              </button>
            ) : (
              <p className="text-mute">Its own</p>
            )}
          </div>
          <Colour
            value={o.color ?? k.color}
            label="Furniture colour"
            disabled={locked}
            onPick={(color) => set({ color })}
          />
        </div>
      )}
      {k.tint && (
        <details className="rounded-lg border border-line px-3">
          <summary className="flex min-h-11 items-center">Shine</summary>
          <div className="space-y-2 pb-3">
            <Slider
              label="Roughness"
              value={o.rough ?? 0.6}
              min={0.05}
              max={1}
              step={0.05}
              disabled={locked}
              show={(v) => (o.rough == null && v === 0.6 ? 'Its own' : percent(v))}
              onDone={(rough) => set({ rough })}
            />
            <Slider
              label="Reflection"
              value={o.polish ?? 0}
              min={0}
              max={1}
              step={0.05}
              disabled={locked}
              show={(v) => (v ? percent(v) : 'None added')}
              onDone={(polish) => set({ polish })}
            />
            {(o.rough != null || !!o.polish) && (
              <button
                className="min-h-10 text-wine underline"
                disabled={locked}
                onClick={() => set({ rough: null, polish: 0 })}
              >
                Back to its own
              </button>
            )}
          </div>
        </details>
      )}
      {givesLight(o.kind) && <LampControls o={o} scene={scene} />}
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-wine"
          checked={locked}
          onChange={(e) => set({ locked: e.target.checked })}
        />
        Lock in place
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-line px-2"
          onClick={() => {
            const [s, id] = plan.duplicateObject(scene, o.id)
            change(s)
            select({ type: 'object', id })
          }}
        >
          Duplicate
        </button>
        <button
          className="btn-line px-2 text-wine"
          disabled={locked}
          onClick={() => {
            change(plan.removeItem(scene, o.id))
            select(null)
          }}
        >
          Remove
        </button>
      </div>
      <p className="text-mute">
        Drag it to move it. Arrow keys nudge it, R turns it and Ctrl+D copies it. Hold Alt while dragging to place it
        freely.
      </p>
    </div>
  )
}

/** On or off, how bright and how warm */
function LampControls({ o, scene }: { o: SceneObject; scene: Scene }) {
  const { change, commit } = useEditor.getState(),
    lamp = o.lamp ?? PLAIN_LAMP,
    off = lamp.on === false || !!o.locked
  const set = (part: Partial<Lamp>, live = false) =>
    change(plan.editObject(scene, o.id, { lamp: { ...lamp, ...part } }), live)
  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">Light</legend>
      <select
        aria-label="When the lamp is on"
        className="field mt-1 h-11"
        disabled={!!o.locked}
        value={lamp.on === null ? 'auto' : lamp.on ? 'on' : 'off'}
        onChange={(e) => set({ on: e.target.value === 'auto' ? null : e.target.value === 'on' })}
      >
        <option value="auto">On in the evening and at night</option>
        <option value="on">Always on</option>
        <option value="off">Off</option>
      </select>
      <Slider
        label="Brightness"
        value={lamp.level}
        min={0.1}
        max={3}
        step={0.1}
        disabled={off}
        show={percent}
        onMove={(level) => set({ level }, true)}
        onDone={commit}
      />
      <Slider
        label="Colour of the light"
        value={lamp.kelvin}
        min={2000}
        max={6500}
        step={100}
        disabled={off}
        show={(v) => `${v} K, ${v < 3300 ? 'warm' : v < 4600 ? 'neutral' : 'cool'}`}
        onMove={(kelvin) => set({ kelvin }, true)}
        onDone={commit}
      />
    </fieldset>
  )
}
