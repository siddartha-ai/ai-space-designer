import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react'
import { ErrorBoundary } from './ErrorBoundary'

const RoomView = lazy(() => import('../engine/RoomView'))

/** The 3D view, loaded only when it is needed. `children` shows while it loads or if 3D is not available. */
export function Room3D({ children, ...props }: ComponentProps<typeof RoomView> & { children: ReactNode }) {
  return (
    <ErrorBoundary fallback={children}>
      <Suspense fallback={children}>
        <RoomView {...props} />
      </Suspense>
    </ErrorBoundary>
  )
}
