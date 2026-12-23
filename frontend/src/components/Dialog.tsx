import { useEffect, useRef, type ReactNode } from 'react'

/** Mount it to open it. Escape and a click outside call onClose. */
export function Dialog({
  title,
  onClose,
  wide = false,
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className={`m-auto rounded-2xl bg-white p-0 text-ink ${wide ? 'w-[min(1320px,calc(100vw-24px))] max-w-none' : 'w-[min(600px,calc(100vw-32px))]'}`}
    >
      <div className={wide ? 'p-4 sm:p-6' : 'p-6 sm:p-8'}>
        <h2 className="mb-5 text-2xl">{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
