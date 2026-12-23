// A try-out: the design is shown with changes that are not kept yet. It lives in the editor as an unfinished step, so
// nothing is saved, and Escape, undo or a change by hand ends it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Scene } from '../engine/scene'
import { useEditor } from '../stores/editor'

export function useTrial<T extends object = object>() {
  const scene = useEditor((s) => s.scene)!,
    before = useEditor((s) => s.before),
    { change, commit, cancel } = useEditor.getState()
  const [shown, setShown] = useState<(T & { after: Scene }) | null>(null),
    [old, setOld] = useState(false)
  const trying = !!shown && !!before && (scene === shown.after || (old && scene === before))
  const live = useRef(false),
    latest = useRef(0)
  useEffect(() => {
    live.current = trying
  }, [trying])
  useEffect(
    () => () => {
      latest.current++
      if (live.current) useEditor.getState().cancel()
    },
    [],
  )
  return {
    /** The design without the try-out */
    base: before ?? scene,
    trial: trying ? shown : null,
    old,
    /** Shows another one in its place. It is always made from the design as it was. */
    show: async (make: (base: Scene) => T & { after: Scene }) => {
      const turn = ++latest.current
      if (!live.current) {
        // a drag that was not finished is a step of its own, and what is not saved yet goes first
        commit()
        await useEditor.getState().flush()
        if (turn !== latest.current) return
      }
      const { before, scene } = useEditor.getState()
      if (!scene) return
      const next = make(before ?? scene)
      setShown(next)
      setOld(false)
      change(next.after, true)
    },
    compare: (on: boolean) => {
      if (!trying || !shown) return
      setOld(on)
      change(on ? before! : shown.after, true)
    },
    /** `whole`: it replaces so much that the design before it goes into the history too */
    keep: (whole = false) => {
      if (!trying || !shown) return
      if (old) change(shown.after, true)
      if (whole) useEditor.setState({ replaces: true })
      commit()
      setShown(null)
    },
    drop: () => {
      latest.current++
      if (trying) cancel()
      setShown(null)
    },
  }
}

export function TryBar({
  old,
  note = '',
  onKeep,
  onDrop,
  onCompare,
  children,
}: {
  old: boolean
  note?: string
  onKeep: () => void
  onDrop: () => void
  onCompare: (old: boolean) => void
  children?: ReactNode
}) {
  return (
    <div className="space-y-2">
      <p role="status" className="text-[15px]">
        This is a try-out. Nothing is saved yet.{note && ` ${note}`}
      </p>
      <div className="flex gap-2">
        <button className="btn-main flex-1 px-2" onClick={onKeep}>
          Keep it
        </button>
        <button className="btn-line flex-1 px-2" onClick={onDrop}>
          Put it back
        </button>
      </div>
      <div className="flex justify-between">
        <button className="min-h-10 text-wine underline" aria-pressed={old} onClick={() => onCompare(!old)}>
          {old ? 'See the new one' : 'See how it was'}
        </button>
        {children}
      </div>
    </div>
  )
}
