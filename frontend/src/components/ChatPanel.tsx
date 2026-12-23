import { useEffect, useRef, useState } from 'react'
import { FIRST_IDEAS } from '../engine/reader'
import { KINDS, type Scene, type Selection } from '../engine/scene'
import { useChat, type Edit, type Line } from '../stores/chat'
import { useEditor } from '../stores/editor'

/** What "this" means in a message */
function pickedName(s: Scene, p: Selection | null, room?: string): string {
  const name = (id?: string) => s.rooms.find((r) => r.id === id)?.name ?? ''
  if (p?.type === 'object') return KINDS[s.objects.find((o) => o.id === p.id)!.kind].name
  if (p?.type === 'wall') return `one wall of ${name(p.id)}`
  if (p?.type === 'opening') return 'a door or window'
  if (p?.type === 'stairs') return 'the stairs'
  if (p?.type === 'partition') return 'a wall inside the room'
  return name(p?.id ?? room)
}

/** Write what should change. The changes appear in the design at once and can be taken back. */
export function ChatPanel({ room }: { room?: string }) {
  const { lines, busy, mind } = useChat(),
    { send, stop, open } = useChat.getState()
  const project = useEditor((s) => s.project!.id),
    scene = useEditor((s) => s.scene)!,
    selection = useEditor((s) => s.selection)
  const [text, setText] = useState(''),
    end = useRef<HTMLDivElement>(null)
  useEffect(() => open(project), [open, project])
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' })
  }, [lines.length, busy])
  const go = (t: string) => {
    if (busy || !t.trim()) return
    setText('')
    void send(t, room)
  }
  const about = pickedName(scene, selection, room),
    ideas = lines.length ? (lines.at(-1)!.ideas ?? []) : FIRST_IDEAS
  return (
    <section aria-label="Assistant" className="flex min-h-0 flex-1 flex-col">
      <div className="max-h-[50svh] flex-1 space-y-4 overflow-y-auto p-3 lg:max-h-none">
        {!lines.length && (
          <p>Write what you would like to change. It happens in the design at once, and you can take it back.</p>
        )}
        <ol className="space-y-4" aria-label="Conversation" aria-live="polite">
          {lines.map((l) => (
            <li key={l.id}>
              <Message line={l} />
            </li>
          ))}
        </ol>
        {busy && (
          <p className="flex items-center justify-between text-mute">
            Thinking…
            <button className="min-h-10 px-2 text-wine underline" onClick={stop}>
              Stop
            </button>
          </p>
        )}
        {!busy && ideas.length > 0 && (
          <ul className="space-y-1.5" aria-label="Ideas">
            {ideas.map((i) => (
              <li key={i}>
                <button
                  className="min-h-10 w-full rounded-lg border border-line px-3 py-2 text-left hover:border-wine disabled:opacity-50"
                  disabled={!room}
                  onClick={() => go(i)}
                >
                  {i}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div ref={end} />
      </div>
      <form
        className="border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault()
          go(text)
        }}
      >
        <label className="block text-sm text-mute" htmlFor="ask">
          {room ? `About ${about}` : 'Add a room first'}
        </label>
        <textarea
          id="ask"
          aria-label="Your request"
          rows={3}
          maxLength={2000}
          disabled={!room}
          placeholder="Make the walls beige"
          className="field mt-1 h-auto resize-none py-2"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              go(text)
            }
          }}
        />
        <button className="btn-main mt-2 w-full" disabled={busy || !room || !text.trim()}>
          Send
        </button>
        {mind === 'simple' && (
          <p className="mt-2 text-sm text-mute">
            Simple mode, without AI: it knows floors, walls, ceilings, light, furniture and a few styles.
          </p>
        )}
      </form>
    </section>
  )
}

function Message({ line }: { line: Line }) {
  if (line.by === 'person')
    return <p className="ml-6 rounded-xl bg-blush px-3 py-2 break-words whitespace-pre-wrap">{line.text}</p>
  return (
    <div className="space-y-2">
      <p
        role={line.failed ? 'alert' : undefined}
        className={`break-words whitespace-pre-wrap ${line.failed ? 'font-medium text-wine' : ''}`}
      >
        {line.text}
      </p>
      {!!line.past?.length && (
        <ul className="rounded-xl border border-line p-3 text-[15px] text-mute" aria-label="Earlier changes">
          {line.past.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
      {line.edit && <Changes id={line.id} edit={line.edit} />}
    </div>
  )
}

function Changes({ id, edit }: { id: number; edit: Edit }) {
  const scene = useEditor((s) => s.scene),
    { decide, toggle, flip } = useChat.getState()
  const { state, texts, skipped, off, commands } = edit,
    here = scene === edit.after && state === 'done',
    back = scene === edit.before && state === 'done',
    several = commands.length - skipped.length > 1
  return (
    <div className="rounded-xl border border-line p-3 text-[15px]">
      {state === 'asking' && <p className="mb-1 font-semibold">Make these changes?</p>}
      <ul className="space-y-0.5" aria-label="Changes">
        {texts.map((t, i) => {
          const gone = skipped.includes(i)
          return (
            <li key={i}>
              {state === 'done' && several && !gone ? (
                <label className={`flex min-h-8 items-start gap-2 py-1 ${here ? 'cursor-pointer' : 'text-mute'}`}>
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-wine"
                    checked={!off.includes(i) && !back}
                    disabled={!here}
                    onChange={() => toggle(id, i)}
                  />
                  {t}
                </label>
              ) : (
                <p className={`py-1 ${gone || state === 'refused' ? 'text-mute' : ''}`}>{t}</p>
              )}
            </li>
          )
        })}
      </ul>
      {state === 'asking' ? (
        <div className="mt-2 flex gap-2">
          <button className="btn-main flex-1 px-2" onClick={() => decide(id, true)}>
            Yes, do it
          </button>
          <button className="btn-line flex-1 px-2" onClick={() => decide(id, false)}>
            No
          </button>
        </div>
      ) : state === 'refused' ? (
        <p className="mt-1 text-mute">Nothing was changed.</p>
      ) : here || back ? (
        <button className="mt-1 min-h-10 text-wine underline" onClick={() => flip(id)}>
          {here ? (several ? 'Undo all of this' : 'Undo this') : 'Do it again'}
        </button>
      ) : null}
    </div>
  )
}
