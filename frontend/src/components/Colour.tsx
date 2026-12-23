import { useEffect, useRef } from 'react'

/** Reports a colour once the picker closes, not on every move inside it. */
export function Colour({
  value,
  label,
  onPick,
  disabled,
}: {
  value: string
  label: string
  onPick: (c: string) => void
  disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null),
    pick = useRef(onPick)
  useEffect(() => {
    pick.current = onPick
  })
  useEffect(() => {
    const el = ref.current!,
      f = () => pick.current(el.value)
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
      disabled={disabled}
      defaultValue={value}
      aria-label={label}
      className="h-11 w-full cursor-pointer rounded-lg border border-line bg-white p-1"
    />
  )
}
