import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Logo } from '../components/Logo'
import { Viewer } from '../components/Viewer'
import { api, ApiError, messageOf, type SharedProject } from '../lib/api'
import { useAuth } from '../stores/auth'

const Centre = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="wrap py-24 text-center">
    <h1 className="text-3xl">{title}</h1>
    {children}
  </main>
)

/** What a client sees who got the read-only link. Needs no account. */
export function SharedPage() {
  const { token = '' } = useParams(),
    { user } = useAuth(),
    navigate = useNavigate()
  const [data, setData] = useState<SharedProject | null>(null),
    [error, setError] = useState<ApiError | null>(null),
    [problem, setProblem] = useState('')
  useEffect(() => {
    const c = new AbortController()
    api.shared(token, c.signal).then(
      (d) => !c.signal.aborted && setData(d),
      (e) => !c.signal.aborted && setError(e),
    )
    return () => c.abort()
  }, [token])
  if (error)
    return (
      <div className="px-5 py-4 sm:px-8">
        <Logo />
        <Centre title={error.status === 404 ? 'This link does not work any more' : 'The design could not be opened'}>
          <p className="mt-3 text-mute">
            {error.status === 404 ? 'Ask the person who sent it for a new one.' : error.message}
          </p>
        </Centre>
      </div>
    )
  if (!data) return <p className="py-24 text-center text-mute">Loading…</p>
  const copy = async () => {
    if (!user) return navigate(`/register?from=${encodeURIComponent(`/s/${token}`)}`)
    try {
      const p = await api.copyShared(token)
      void navigate(`/app/projects/${p.id}`)
    } catch (e) {
      setProblem(messageOf(e))
    }
  }
  return (
    <Viewer
      scene={data.scene}
      name={data.name}
      about={problem ? <span role="alert">{problem}</span> : `A design by ${data.owner}`}
    >
      <button className="btn-line" onClick={() => void copy()}>
        Make my own copy
      </button>
    </Viewer>
  )
}

export function InvitePage() {
  const { token = '' } = useParams(),
    navigate = useNavigate()
  const [about, setAbout] = useState<Awaited<ReturnType<typeof api.seeInvite>> | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    api.seeInvite(token).then(setAbout, (e) => setError(messageOf(e)))
  }, [token])
  const join = async () => {
    setBusy(true)
    try {
      const p = await api.acceptInvite(token)
      void navigate(`/app/projects/${p.id}`, { replace: true })
    } catch (e) {
      setError(messageOf(e))
    }
  }
  return (
    <>
      <AppHeader />
      {error ? (
        <Centre title="This invitation cannot be used">
          <p className="mt-3 text-mute">{error}</p>
          <Link to="/app" className="btn-line mt-8">
            Go to your work
          </Link>
        </Centre>
      ) : !about ? (
        <p className="py-24 text-center text-mute">Loading…</p>
      ) : (
        <Centre title={`${about.owner} invites you to “${about.project}”`}>
          <p className="mt-3 text-mute">
            {about.role === 'edit'
              ? 'You can look at the design and change it together. They will see your name and email.'
              : 'You can look at the design and walk through it. They will see your name and email.'}
          </p>
          <button className="btn-main mt-8" disabled={busy} onClick={() => void join()}>
            Open the project
          </button>
        </Centre>
      )}
    </>
  )
}
