import { create } from 'zustand'
import { api, ApiError, setLoggedOutHandler, type User } from '../lib/api'
import { STATIC } from '../lib/env'

interface Auth {
  user: User | null
  status: 'loading' | 'ready' | 'offline'
  check: () => Promise<void>
  setUser: (user: User | null) => void
  logout: () => Promise<void>
}

export const useAuth = create<Auth>((set) => ({
  user: null,
  status: 'loading',
  check: async () => {
    if (STATIC) return set({ status: 'ready' })
    set({ status: 'loading' })
    try {
      set({ user: await api.me(), status: 'ready' })
    } catch (e) {
      set({ user: null, status: e instanceof ApiError && e.status === 401 ? 'ready' : 'offline' })
    }
  },
  setUser: (user) => set({ user, status: 'ready' }),
  logout: async () => {
    await api.logout()
    set({ user: null })
  },
}))
setLoggedOutHandler(() => useAuth.setState({ user: null, status: 'ready' }))
