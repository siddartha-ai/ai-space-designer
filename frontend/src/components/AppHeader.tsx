import { useState } from 'react'
import { Link } from 'react-router'
import { STATIC } from '../lib/env'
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
          {!STATIC && (
            <Link to="/app/account" className="btn min-w-0 px-3 hover:text-coral" aria-label="Your account">
              <span className="max-w-32 truncate sm:max-w-60">{user?.name}</span>
            </Link>
          )}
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
