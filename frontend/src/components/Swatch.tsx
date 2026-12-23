import { useEffect, useRef } from 'react'
import type { Surface } from '../engine/scene'
import { paint } from '../engine/textures'

/** A real sample of a finish, coloured by the same code that covers the 3D room. */
export function Swatch({
  surface,
  size = 512,
  className = '',
}: {
  surface: Surface
  /** Pixels on each side */
  size?: number
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    { material, color, tile_cm } = surface
  useEffect(() => {
    let live = true
    void paint({ material, color, tile_cm }, size, false).then((p) => {
      if (live && p) ref.current!.getContext('2d')!.drawImage(p.color, 0, 0)
    })
    return () => {
      live = false
    }
  }, [material, color, tile_cm, size])
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={className}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  )
}
