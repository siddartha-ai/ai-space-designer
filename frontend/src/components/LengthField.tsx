import { useState } from 'react'
import { formatLength, inUnits, parseLength, type Units } from '../engine/scene'

const SHORT = { m: 'm', ft: 'ft', in: 'in' }
/** A length in the person's own units. Reports metres on Enter or when they leave the field. */
export function LengthField({
  label,
  value,
  units,
  min,
  max,
  onChange,
  disabled,
}: {
  label: string
  value: number
  units: Units
  min: number
  max: number
  onChange: (metres: number) => void
  disabled?: boolean
}) {
  const shown = String(inUnits(value, units)),
    [text, setText] = useState(shown),
    [error, setError] = useState('')
  const [from, setFrom] = useState(shown)
  if (from !== shown) {
    setFrom(shown)
    setText(shown)
    setError('')
  } // changed somewhere else
  const apply = () => {
    if (text.trim() === shown) return setError('')
    const v = parseLength(text, units)
    if (v === null) return setError('Type a number, such as 3.5.')
    if (v < min - 1e-6 || v > max + 1e-6)
      return setError(`Between ${formatLength(min, units)} and ${formatLength(max, units)}.`)
    setError('')
    setText(String(inUnits(v, units)))
    onChange(v)
  }
  return (
    <label className="block font-medium">
      {label}
      <span className="relative mt-1 block">
        <input
          value={text}
          disabled={disabled}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={apply}
          aria-invalid={error !== ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply()
            } else if (e.key === 'Escape') {
              setText(shown)
              setError('')
            }
          }}
          className="field h-11 pr-10 font-normal aria-invalid:border-wine disabled:bg-blush"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-mute">
          {SHORT[units]}
        </span>
      </span>
      {error && (
        <span role="alert" className="mt-1 block text-sm font-normal text-wine">
          {error}
        </span>
      )}
    </label>
  )
}
