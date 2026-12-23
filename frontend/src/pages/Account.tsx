import { useState, type FormEvent, type ReactNode } from 'react'
import { AppHeader } from '../components/AppHeader'
import { api, messageOf } from '../lib/api'
import { forgetUnsaved } from '../lib/unsaved'
import { useAuth } from '../stores/auth'

/** A small form of its own, which tells how it went. `send` gives the text for when it worked. */
function Part({
  title,
  about,
  button,
  send,
  children,
}: {
  title: string
  about?: string
  button: string
  send: (f: FormData) => Promise<string>
  children: ReactNode
}) {
  const [note, setNote] = useState({ text: '', bad: false }),
    [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    setNote({ text: '', bad: false })
    try {
      const text = await send(new FormData(form))
      setNote({ text, bad: false })
      form.querySelectorAll<HTMLInputElement>('[type=password]').forEach((i) => (i.value = ''))
    } catch (x) {
      setNote({ text: messageOf(x), bad: true })
    }
    setBusy(false)
  }
  return (
    <section aria-label={title} className="border-t border-line py-8 sm:grid sm:grid-cols-[1fr_1.4fr] sm:gap-10">
      <div>
        <h2 className="text-2xl">{title}</h2>
        {about && <p className="mt-2 text-mute">{about}</p>}
      </div>
      <form onSubmit={submit} className="mt-5 space-y-4 sm:mt-0">
        {children}
        <p
          role={note.bad ? 'alert' : 'status'}
          className={`empty:hidden ${note.bad ? 'font-medium text-wine' : 'text-mute'}`}
        >
          {note.text}
        </p>
        <button className="btn-line" disabled={busy}>
          {button}
        </button>
      </form>
    </section>
  )
}
const Password = ({ name, label, fresh = false }: { name: string; label: string; fresh?: boolean }) => (
  <label className="block font-medium">
    {label}
    <input
      name={name}
      type="password"
      required
      minLength={fresh ? 10 : 1}
      maxLength={200}
      autoComplete={fresh ? 'new-password' : 'current-password'}
      className="field mt-1.5"
    />
  </label>
)

export default function Account() {
  const { user, setUser } = useAuth()
  const get = (f: FormData, k: string) => String(f.get(k) ?? '')
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="wrap max-w-4xl py-8 sm:py-12">
        <h1 className="mb-8 text-4xl">Your account</h1>
        <Part
          title="Name"
          about="People you share a project with see this name."
          button="Save the name"
          send={async (f) => {
            setUser(await api.changeName(get(f, 'name').trim() || user!.name))
            return 'Saved.'
          }}
        >
          <label className="block font-medium">
            Your name
            <input
              name="name"
              required
              maxLength={80}
              autoComplete="name"
              defaultValue={user!.name}
              className="field mt-1.5"
            />
          </label>
          <p className="text-mute">Your email is {user!.email}.</p>
        </Part>
        <Part
          title="Password"
          about="At least 10 characters. You will be logged out on all your other devices."
          button="Change the password"
          send={async (f) => {
            await api.changePassword(get(f, 'current'), get(f, 'password'))
            return 'Your password was changed.'
          }}
        >
          <Password name="current" label="Your password now" />
          <Password name="password" label="New password" fresh />
        </Part>
        <Part
          title="Close your account"
          about="This removes your account with all your projects, designs and pictures, also for the people you shared them with. It cannot be undone."
          button="Close my account"
          send={async (f) => {
            if (!confirm('Remove your account and all your projects? This cannot be undone.')) return ''
            await api.closeAccount(get(f, 'close'))
            forgetUnsaved(user!.id)
            setUser(null)
            return ''
          }}
        >
          <Password name="close" label="Your password" />
        </Part>
      </main>
    </div>
  )
}
