import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      this.props.fallback ?? (
        <main className="grid min-h-screen place-items-center p-6 text-center">
          <div>
            <h1 className="mb-3 text-3xl">This page stopped working</h1>
            <p className="mb-6 text-mute">Your saved projects are safe.</p>
            <button className="btn-main" onClick={() => location.reload()}>
              Reload the page
            </button>
          </div>
        </main>
      )
    )
  }
}
