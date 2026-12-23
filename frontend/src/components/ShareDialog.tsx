import { useEffect, useState } from 'react'
import { api, messageOf, type MemberRole, type Project, type Sharing } from '../lib/api'
import { STATIC } from '../lib/env'
import { Dialog } from './Dialog'

const ROLES: [MemberRole, string][] = [
  ['view', 'Can look'],
  ['edit', 'Can edit'],
]
const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })

/** An address with a button that copies it */
function Address({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <div className="flex gap-2">
      <input
        aria-label={label}
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
        className="field h-11 min-w-0 flex-1 text-[15px]"
      />
      <button
        className="btn-line shrink-0"
        onClick={() =>
          navigator.clipboard?.writeText(url).then(
            () => setCopied(true),
            () => {}, // the address can still be selected and copied by hand
          )
        }
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  )
}

/** Who may see or change a project. Only for its owner. */
export function ShareDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [data, setData] = useState<Sharing | null>(null),
    [error, setError] = useState(''),
    [role, setRole] = useState<MemberRole>('edit'),
    [busy, setBusy] = useState(false)
  const { id } = project
  useEffect(() => {
    if (!STATIC) api.sharing(id).then(setData, (e) => setError(messageOf(e)))
  }, [id])
  const act = async (f: () => Promise<Sharing>) => {
    setBusy(true)
    setError('')
    try {
      setData(await f())
    } catch (e) {
      setError(messageOf(e))
    }
    setBusy(false)
  }
  if (STATIC)
    return (
      <Dialog title="Share" onClose={onClose}>
        <p>
          In the full website you can send a client a link to look at this design and walk through it, and invite people
          to work on it with you.
        </p>
        <p className="mt-3 text-mute">
          This preview keeps your work in this browser only, so there is nothing to send.
        </p>
        <button className="btn-main mt-6" onClick={onClose}>
          Close
        </button>
      </Dialog>
    )
  return (
    <Dialog title={`Share “${project.name}”`} onClose={onClose}>
      <p role="alert" className="mb-4 font-medium text-wine empty:hidden">
        {error}
      </p>
      {!data ? (
        !error && <p className="py-8 text-center text-mute">Loading…</p>
      ) : (
        <>
          <section aria-label="Link to look">
            <h3 className="text-lg font-semibold">Link to look</h3>
            <p className="mt-1 text-mute">
              Anyone with this link can look at the design and walk through it. They need no account, cannot change
              anything, and do not see prices or your example photos.
            </p>
            {data.link ? (
              <div className="mt-3">
                <Address label="Link to look" url={`${location.origin}/s/${data.link}`} />
                <button
                  className="mt-1 min-h-11 text-wine underline"
                  disabled={busy}
                  onClick={() => act(() => api.setLink(id, false))}
                >
                  Turn off this link
                </button>
              </div>
            ) : (
              <button className="btn-line mt-3" disabled={busy} onClick={() => act(() => api.setLink(id, true))}>
                Create a link
              </button>
            )}
          </section>
          <section aria-label="People" className="mt-6 border-t border-line pt-5">
            <h3 className="text-lg font-semibold">People</h3>
            {data.members.length > 0 && (
              <ul className="mt-2">
                {data.members.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2">
                    <div className="mr-auto min-w-0">
                      <p className="truncate font-medium">{m.name}</p>
                      <p className="truncate text-[15px] text-mute">{m.email}</p>
                    </div>
                    <select
                      aria-label={`What ${m.name} may do`}
                      className="field h-11 w-auto py-0"
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => act(() => api.setRole(id, m.id, e.target.value as MemberRole))}
                    >
                      {ROLES.map(([r, n]) => (
                        <option key={r} value={r}>
                          {n}
                        </option>
                      ))}
                    </select>
                    <button
                      className="min-h-11 px-1 text-wine underline"
                      aria-label={`Remove ${m.name}`}
                      disabled={busy}
                      onClick={() => act(() => api.removeMember(id, m.id).then(() => api.sharing(id)))}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-mute">
              Send somebody an invitation link. It works for one person, who needs an account. People who can edit also
              see the budget and the photos.
            </p>
            {data.invites.map((i) => (
              <div key={i.id} className="mt-3">
                <Address
                  label={i.role === 'edit' ? 'Invitation to edit' : 'Invitation to look'}
                  url={`${location.origin}/app/invite/${i.token}`}
                />
                <p className="text-[15px] text-mute">
                  {i.role === 'edit' ? 'To edit' : 'To look'}, until {until(i.expires_at)}
                  <button
                    className="ml-2 min-h-11 text-wine underline"
                    disabled={busy}
                    onClick={() => act(() => api.removeInvite(id, i.id))}
                  >
                    Take back
                  </button>
                </p>
              </div>
            ))}
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                aria-label="The new person"
                className="field h-11 w-auto py-0"
                value={role}
                onChange={(e) => setRole(e.target.value as MemberRole)}
              >
                {ROLES.map(([r, n]) => (
                  <option key={r} value={r}>
                    {n}
                  </option>
                ))}
              </select>
              <button className="btn-line" disabled={busy} onClick={() => act(() => api.invite(id, role))}>
                Create an invitation
              </button>
            </div>
          </section>
          <div className="mt-6 text-right">
            <button className="btn-main" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
