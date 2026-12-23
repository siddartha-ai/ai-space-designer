import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { api, messageOf } from '../lib/api'
import { useAuth } from '../stores/auth'

const Frame = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex min-h-screen flex-col px-5 py-4 sm:px-8">
    <Logo />
    <main className="m-auto w-full max-w-sm py-10">
      <h1 className="text-4xl">{title}</h1>
      {children}
    </main>
  </div>
)

export function Forgot() {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState<{ email: string; mail: boolean } | null>(null)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const email = String(new FormData(e.currentTarget).get('email'))
    setBusy(true)
    setError('')
    try {
      setSent({ email, ...(await api.forgot(email)) })
    } catch (x) {
      setError(messageOf(x))
    }
    setBusy(false)
  }
  if (sent)
    return (
      <Frame title={sent.mail ? 'Look in your email' : 'No email can be sent yet'}>
        <p className="mt-6">
          {sent.mail
            ? `If ${sent.email} has an account, a link to choose a new password is on its way. It works for one hour.`
            : 'This website is not set up to send email. Ask the person who runs it for your link: it is in the log of the server.'}
        </p>
        <Link to="/login" className="btn-line mt-8">
          Back to log in
        </Link>
      </Frame>
    )
  return (
    <Frame title="Forgot your password?">
      <p className="mt-4 text-mute">Enter your email, and we send you a link to choose a new one.</p>
      <form onSubmit={submit} className="mt-6 space-y-5">
        <label className="block font-medium">
          Email
          <input name="email" type="email" required maxLength={254} autoComplete="email" className="field mt-1.5" />
        </label>
        <p role="alert" className="font-medium text-wine empty:hidden">
          {error}
        </p>
        <button className="btn-main w-full" disabled={busy}>
          {busy ? 'One moment…' : 'Send the link'}
        </button>
      </form>
      <Link to="/login" className="mt-6 inline-block font-medium text-wine underline">
        Back to log in
      </Link>
    </Frame>
  )
}

/** Opened from the email. The secret part stands after the #, which browsers never send to a server. */
export function Reset() {
  const [token] = useState(() => location.hash.slice(1)),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const setUser = useAuth((s) => s.setUser),
    navigate = useNavigate()
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setUser(await api.reset(token, String(new FormData(e.currentTarget).get('password'))))
      void navigate('/app', { replace: true })
    } catch (x) {
      setError(messageOf(x))
      setBusy(false)
    }
  }
  if (token.length < 20)
    return (
      <Frame title="This link is not complete">
        <p className="mt-4 text-mute">Open it from the email again, or ask for a new one.</p>
        <Link to="/forgot" className="btn-main mt-8">
          Ask for a new link
        </Link>
      </Frame>
    )
  return (
    <Frame title="Choose a new password">
      <form onSubmit={submit} className="mt-6 space-y-5">
        <label className="block font-medium">
          New password
          <input
            name="password"
            type="password"
            required
            minLength={10}
            maxLength={200}
            autoComplete="new-password"
            aria-describedby="pw"
            className="field mt-1.5"
          />
        </label>
        <p id="pw" className="-mt-3 text-mute">
          At least 10 characters. You will be logged out on all your other devices.
        </p>
        <p role="alert" className="font-medium text-wine empty:hidden">
          {error}
        </p>
        <button className="btn-main w-full" disabled={busy}>
          {busy ? 'One moment…' : 'Save and log in'}
        </button>
      </form>
      {error && (
        <Link to="/forgot" className="mt-6 inline-block font-medium text-wine underline">
          Ask for a new link
        </Link>
      )}
    </Frame>
  )
}
