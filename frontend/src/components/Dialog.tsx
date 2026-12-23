import { useEffect, useRef, type ReactNode } from 'react'

/** Mount it to open it. Escape and a click outside call onClose. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
      className="m-auto w-[min(600px,calc(100vw-32px))] rounded-2xl bg-white p-0 text-ink"
    >
      <div className="p-6 sm:p-8">
        <h2 className="mb-5 text-2xl">{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
