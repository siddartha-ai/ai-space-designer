import { useEffect, useRef } from 'react'
import type { Surface } from '../engine/scene'
import { drawSurface } from '../engine/surfaces'

/** A real sample of a finish, drawn by the same code that covers the 3D room. */
export function Swatch({ surface, className = '' }: { surface: Surface; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { material, color, tile_cm } = surface
  useEffect(() => {
    const c = ref.current!,
      src = drawSurface({ material, color, tile_cm }).canvas
    c.width = c.height = 512
    c.getContext('2d')!.drawImage(src, 0, 0, 512, 512)
  }, [material, color, tile_cm])
  return <canvas ref={ref} className={className} aria-hidden="true" />
}
