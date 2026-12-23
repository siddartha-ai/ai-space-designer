import { useState } from 'react'

/** A number that may be empty. Reports it on Enter or when the person leaves the field. */
export function NumberField({
  label,
  value,
  max = 1e9,
  min = 0,
  empty,
  onChange,
  className = '',
}: {
  label: string
  value: number | null
  min?: number
  max?: number
  /** What an empty field means. Without it a number has to be there */
  empty?: () => void
  onChange: (v: number) => void
  className?: string
}) {
  const shown = value === null ? '' : String(value),
    [text, setText] = useState(shown),
    [from, setFrom] = useState(shown),
    [wrong, setWrong] = useState(false)
  if (from !== shown) {
    setFrom(shown)
    setText(shown)
    setWrong(false)
  }
  const apply = () => {
    const t = text.replace(/[\s,]/g, '')
    if (t === shown) {
      setText(shown)
      return setWrong(false)
    }
    if (!t && empty) {
      setWrong(false)
      return empty()
    }
    const v = Number(t)
    if (!t || !/^\d*\.?\d*$/.test(t) || !(v >= min && v <= max)) return setWrong(true)
    setWrong(false)
    setText(String(v))
    onChange(v)
  }
  return (
    <input
      aria-label={label}
      aria-invalid={wrong}
      title={wrong ? `Type a number from ${min} to ${max.toLocaleString('en')}.` : undefined}
      inputMode="decimal"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === 'Enter') apply()
        else if (e.key === 'Escape' && text !== shown) {
          e.preventDefault()
          e.stopPropagation()
          setText(shown)
          setWrong(false)
        }
      }}
      className={`field h-10 px-2 text-right tabular-nums aria-invalid:border-wine aria-invalid:bg-blush ${className}`}
    />
  )
}
export function Price({
  label,
  ...rest
}: {
  label: string
  value: number | null
  empty: () => void
  onChange: (v: number) => void
}) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-sm text-mute">at</span>
      <NumberField label={label} max={1e12} {...rest} />
    </span>
  )
}
