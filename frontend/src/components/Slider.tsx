import { useState } from 'react'

/** A slider that shows its value while it moves. `onMove` hears every step, `onDone` only the last one. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  show,
  disabled,
  onMove,
  onDone,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  show: (v: number) => string
  disabled?: boolean
  onMove?: (v: number) => void
  onDone: (v: number) => void
}) {
  const [now, setNow] = useState<number | null>(null),
    v = now ?? value
  const done = () => {
    if (now === null) return
    onDone(now)
    setNow(null)
  }
  return (
    <label className="block font-medium has-disabled:opacity-50">
      <span className="flex justify-between gap-2">
        {label}
        <span className="font-normal text-mute">{show(v)}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={show(v)}
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={disabled}
        onChange={(e) => {
          setNow(+e.target.value)
          onMove?.(+e.target.value)
        }}
        onPointerUp={done}
        onKeyUp={done}
        onBlur={done}
        className="mt-1 h-8 w-full accent-wine"
      />
    </label>
  )
}
export const percent = (v: number) => `${Math.round(v * 100)}%`
