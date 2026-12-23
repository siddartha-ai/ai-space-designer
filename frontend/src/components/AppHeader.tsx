import { useState } from 'react'
import { Logo } from './Logo'
import { useAuth } from '../stores/auth'

export function AppHeader() {
  const { user, logout } = useAuth(),
    [failed, setFailed] = useState(false)
  return (
    <header className="bg-wine text-white">
      <div className="wrap flex items-center justify-between gap-4 py-3">
        <Logo to="/app" />
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden truncate sm:block">{user?.name}</span>
          <button
            className="btn px-3 whitespace-nowrap hover:text-coral"
            onClick={() => logout().catch(() => setFailed(true))}
          >
            {failed ? 'Try again' : 'Log out'}
          </button>
        </div>
      </div>
    </header>
  )
}
