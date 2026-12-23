import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Link, MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { ErrorBoundary } from './components/ErrorBoundary'
import { STATIC } from './lib/env'
import AuthPage from './pages/AuthPage'
import Landing from './pages/Landing'
import { useAuth } from './stores/auth'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const NewProject = lazy(() => import('./pages/NewProject'))
const ProjectPage = lazy(() => import('./pages/ProjectPage'))
const Credits = lazy(() => import('./pages/Credits'))
const Account = lazy(() => import('./pages/Account'))
const Forgot = lazy(() => import('./pages/PasswordPages').then((m) => ({ default: m.Forgot })))
const Reset = lazy(() => import('./pages/PasswordPages').then((m) => ({ default: m.Reset })))
const SharedPage = lazy(() => import('./pages/SharedPages').then((m) => ({ default: m.SharedPage })))
const InvitePage = lazy(() => import('./pages/SharedPages').then((m) => ({ default: m.InvitePage })))
const RenderPage = import.meta.env.DEV ? lazy(() => import('./pages/RenderPage')) : null
const StudioPage = import.meta.env.DEV ? lazy(() => import('./pages/StudioPage')) : null
const Router = STATIC ? MemoryRouter : BrowserRouter
const Message = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="grid min-h-screen place-items-center p-6 text-center">
    <div>
      <h1 className="mb-3 text-3xl">{title}</h1>
      {children}
    </div>
  </main>
)

function Private({ children }: { children: ReactNode }) {
  const { user, status, check } = useAuth(),
    at = useLocation()
  if (status === 'loading') return <p className="py-24 text-center text-mute">Loading…</p>
  if (status === 'offline')
    return (
      <Message title="The server cannot be reached">
        <p className="mb-6 text-mute">Your projects are safe. Try again in a moment.</p>
        <button className="btn-main" onClick={check}>
          Try again
        </button>
      </Message>
    )
  if (!user) return <Navigate to={`/login?from=${encodeURIComponent(at.pathname + at.search)}`} replace />
  return children
}
function Scroll() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0) // newer browsers return a promise here, which an effect must not
  }, [pathname])
  return null
}

export default function App() {
  const check = useAuth((s) => s.check)
  useEffect(() => {
    check()
  }, [check])
  return (
    <ErrorBoundary>
      <Router>
        <Scroll />
        <Suspense fallback={<p className="py-24 text-center text-mute">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<AuthPage key="login" mode="login" />} />
            <Route path="/register" element={<AuthPage key="register" mode="register" />} />
            <Route
              path="/app"
              element={
                <Private>
                  <Dashboard />
                </Private>
              }
            />
            <Route
              path="/app/new"
              element={
                <Private>
                  <NewProject />
                </Private>
              }
            />
            <Route
              path="/app/projects/:id"
              element={
                <Private>
                  <ProjectPage />
                </Private>
              }
            />
            <Route
              path="/app/account"
              element={
                <Private>
                  <Account />
                </Private>
              }
            />
            <Route
              path="/app/invite/:token"
              element={
                <Private>
                  <InvitePage />
                </Private>
              }
            />
            <Route path="/s/:token" element={<SharedPage />} />
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/reset" element={<Reset />} />
            <Route path="/credits" element={<Credits />} />
            {RenderPage && <Route path="/render" element={<RenderPage />} />}
            {StudioPage && <Route path="/studio" element={<StudioPage />} />}
            <Route
              path="*"
              element={
                <Message title="Page not found">
                  <Link to="/" className="btn-main mt-3">
                    Go to the home page
                  </Link>
                </Message>
              }
            />
          </Routes>
        </Suspense>
      </Router>
    </ErrorBoundary>
  )
}
