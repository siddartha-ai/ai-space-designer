import { useState, type PointerEvent } from 'react'
import type { Drive } from '../engine/Walker'
import type { Room } from '../engine/scene'

const PAD: [string, string, number, number, string][] = [
  ['Forwards', '↑', 0, 1, 'col-start-2'],
  ['Left', '←', -1, 0, 'col-start-1 row-start-2'],
  ['Back', '↓', 0, -1, 'col-start-2 row-start-2'],
  ['Right', '→', 1, 0, 'col-start-3 row-start-2'],
]
/** What is on screen while somebody walks through a design */
export function WalkBar({
  rooms,
  levels,
  here,
  full,
  drive,
  onGo,
  onLeave,
}: {
  rooms: Room[]
  levels: { name: string }[]
  here: string
  full: boolean
  drive: { current: Drive }
  onGo: (room: string) => void
  onLeave: () => void
}) {
  const [help, setHelp] = useState(true)
  const push = (x: number, z: number) => ({
    onPointerDown: (e: PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      Object.assign(drive.current, { x, z })
      // the view draws only when it is asked to
      window.dispatchEvent(new Event('walk'))
    },
    onPointerUp: () => Object.assign(drive.current, { x: 0, z: 0 }),
    onPointerCancel: () => Object.assign(drive.current, { x: 0, z: 0 }),
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  })
  return (
    <>
      <div className="absolute inset-x-2 top-2 flex flex-wrap items-center gap-2">
        <button className="btn-main h-10 min-h-10 px-3" onClick={onLeave}>
          Back to editing
        </button>
        {rooms.length > 1 ? (
          <label className="flex h-10 items-center gap-2 rounded-lg bg-white pl-3">
            <span className="text-sm text-mute">Room</span>
            <select
              aria-label="Room to walk in"
              className="h-10 rounded-lg bg-white pr-2"
              value={here}
              onChange={(e) => {
                onGo(e.target.value)
                e.target.blur()
              }}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {levels.length > 1 && `, ${levels[r.level]?.name ?? ''}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {full && (
        <p role="alert" className="absolute inset-x-4 top-1/2 mx-auto w-fit rounded-lg bg-white p-4">
          There is no free space to stand in this room. Move some furniture first.
        </p>
      )}
      {help && !full && (
        <div className="absolute bottom-3 left-3 flex max-w-[min(420px,62%)] items-start gap-3 rounded-lg bg-white px-3 py-2 text-[15px] pointer-coarse:max-w-[calc(100%-190px)] pointer-coarse:flex-col pointer-coarse:gap-0">
          <p>
            <span className="pointer-coarse:hidden">
              Walk with W A S D or the arrow keys, faster with Shift. Drag to look around, or click once to look with
              the mouse and press Esc to let go.
            </span>
            <span className="hidden pointer-coarse:inline">Drag to look around. Hold the arrows to walk.</span>
          </p>
          <button className="min-h-8 shrink-0 text-wine underline" onClick={() => setHelp(false)}>
            Hide
          </button>
        </div>
      )}
      <div
        role="group"
        aria-label="Walk"
        className="absolute right-3 bottom-3 hidden grid-cols-3 gap-1 select-none pointer-coarse:grid"
      >
        {PAD.map(([name, sign, x, z, at]) => (
          <button
            key={name}
            aria-label={name}
            className={`size-12 touch-none rounded-lg bg-white/90 text-xl ${at}`}
            {...push(x, z)}
          >
            {sign}
          </button>
        ))}
      </div>
    </>
  )
}
