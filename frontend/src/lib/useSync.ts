import { useEffect } from 'react'
import { useEditor } from '../stores/editor'
import { STATIC } from './env'

const ALONE = 10_000,
  TOGETHER = 3_000

/** Looks for changes of other people while a project is open, more often when somebody else is there. */
export function useSync(id: string) {
  useEffect(() => {
    const e = useEditor.getState
    const away = () => {
      // the browser may close a hidden page without another word
      if (document.visibilityState === 'hidden') {
        e().keep()
        void e().flush()
      } else if (!STATIC) void tick()
    }
    const back = () => {
      if (e().save === 'failed') void e().flush()
    }
    let timer: ReturnType<typeof setTimeout>,
      stopped = false
    const tick = async () => {
      clearTimeout(timer)
      if (document.visibilityState === 'visible') await e().sync()
      if (!stopped && !e().lost) {
        clearTimeout(timer)
        timer = setTimeout(tick, e().others.length ? TOGETHER : ALONE)
      }
    }
    if (!STATIC) void tick()
    document.addEventListener('visibilitychange', away)
    window.addEventListener('pagehide', e().keep)
    window.addEventListener('online', back)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('pagehide', e().keep)
      window.removeEventListener('online', back)
    }
  }, [id])
}
