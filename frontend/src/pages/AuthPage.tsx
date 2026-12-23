import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { Logo } from '../components/Logo'
import { isCategory } from '../engine/scene'
import { api, ApiError, messageOf } from '../lib/api'
import { STATIC } from '../lib/env'
import { useAuth } from '../stores/auth'

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const signUp = mode === 'register',
    { user, setUser } = useAuth()
  const [params] = useSearchParams(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const kind = params.get('new'),
    from = params.get('from')
  // Only paths inside the app, never another site
  const next = isCategory(kind) ? `/app?new=${kind}` : from?.startsWith('/app') ? from : '/app'
  if (user) return <Navigate to={next} replace />

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget),
      get = (k: string) => String(f.get(k) ?? '')
    setBusy(true)
    setError('')
    try {
      setUser(
        signUp
          ? await api.register({ name: get('name'), email: get('email'), password: get('password') })
          : await api.login({ email: get('email'), password: get('password') }),
      )
    } catch (x) {
      setError(
        x instanceof ApiError && x.fields.email ? 'Enter a full email address, such as ana@example.com.' : messageOf(x),
      )
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-5 py-4 sm:px-8">
        <Logo />
        <main className="m-auto w-full max-w-sm py-10">
          <h1 className="text-4xl">{signUp ? 'Create your account' : 'Log in'}</h1>
          {STATIC && (
            <p className="mt-5 rounded-lg bg-blush p-4">
              This preview shows the website only. Accounts and projects need the full app running.
            </p>
          )}
          <form onSubmit={submit} className="mt-8 space-y-5">
            {signUp && (
              <label className="block font-medium">
                Your name
                <input name="name" required maxLength={80} autoComplete="name" className="field mt-1.5" />
              </label>
            )}
            <label className="block font-medium">
              Email
              <input name="email" type="email" required maxLength={254} autoComplete="email" className="field mt-1.5" />
            </label>
            <label className="block font-medium">
              Password
              <input
                name="password"
                type="password"
                required
                minLength={signUp ? 10 : 1}
                maxLength={200}
                autoComplete={signUp ? 'new-password' : 'current-password'}
                className="field mt-1.5"
                aria-describedby={signUp ? 'pw' : undefined}
              />
            </label>
            {signUp && (
              <p id="pw" className="-mt-3 text-mute">
                At least 10 characters.
              </p>
            )}
            <p role="alert" className="font-medium text-wine empty:hidden">
              {error}
            </p>
            <button className="btn-main w-full" disabled={busy || STATIC}>
              {busy ? 'One moment…' : signUp ? 'Create account' : 'Log in'}
            </button>
          </form>
          <p className="mt-6 text-mute">
            {signUp ? 'Already have an account?' : 'New here?'}{' '}
            <Link
              to={(signUp ? '/login' : '/register') + (params.size ? `?${params}` : '')}
              className="font-medium text-wine underline"
            >
              {signUp ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </main>
      </div>
      <img
        src={`${import.meta.env.BASE_URL}gallery/${signUp ? 'restaurant' : 'home'}.webp`}
        alt=""
        className="hidden h-full min-h-screen w-full object-cover lg:block"
      />
    </div>
  )
}
