import { useEffect, useState } from 'react'
import { api, messageOf, type Version } from '../lib/api'
import { Dialog } from './Dialog'

const day = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
  time = (d: Date) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** How the project looked before. These are kept by themselves while people work. */
export function HistoryDialog({
  projectId,
  onPick,
  onClose,
}: {
  projectId: string
  onPick: (version: string) => void
  onClose: () => void
}) {
  const [list, setList] = useState<Version[] | null>(null),
    [error, setError] = useState('')
  useEffect(() => {
    api.versions(projectId).then(setList, (e) => setError(messageOf(e)))
  }, [projectId])
  const days = new Map<string, Version[]>()
  for (const v of list ?? []) {
    const d = day(new Date(v.created_at))
    days.set(d, [...(days.get(d) ?? []), v])
  }
  return (
    <Dialog title="History" onClose={onClose}>
      <p className="text-mute">
        How the design looked at these moments. It is kept by itself while you work, so you can always go back. To keep
        one for good, choose “Save a version”.
      </p>
      <p role="alert" className="mt-3 font-medium text-wine empty:hidden">
        {error}
      </p>
      {!list && !error && <p className="py-8 text-center text-mute">Loading…</p>}
      {list?.length === 0 && <p className="mt-5">There is nothing here yet. It starts with your first change.</p>}
      <div className="max-h-[50svh] overflow-y-auto">
        {[...days].map(([d, versions]) => (
          <section key={d} aria-label={d} className="mt-5">
            <h3 className="font-semibold">{d}</h3>
            <ul>
              {versions.map((v) => (
                <li key={v.id} className="border-b border-line">
                  <button
                    className="flex min-h-12 w-full items-center justify-between px-1 text-left hover:bg-blush"
                    onClick={() => onPick(v.id)}
                  >
                    {time(new Date(v.created_at))}
                    <span className="text-wine underline">Look</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="mt-6 text-right">
        <button className="btn-line" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}
