import { boundsOf, worldPoints } from '../engine/geometry'
import type { Scene } from '../engine/scene'
import { ObjectMark, Partitions, RoomHoles, StairsMark, WallBand } from './PlanParts'

/** A top-down drawing of one floor, made from the design itself, so it is never out of date. */
export function PlanThumb({
  scene,
  level = 0,
  room,
  className = '',
}: {
  scene: Scene
  level?: number
  /** Only this room */
  room?: string
  className?: string
}) {
  const rooms = scene.rooms.filter((r) => (room ? r.id === room : r.level === level))
  const { x0, x1, z0, z1 } = boundsOf((rooms.length ? rooms : scene.rooms).flatMap(worldPoints)),
    pad = Math.max(x1 - x0, z1 - z0) * 0.04 + 0.2
  return (
    <svg
      viewBox={`${x0 - pad} ${z0 - pad} ${x1 - x0 + 2 * pad} ${z1 - z0 + 2 * pad}`}
      className={className}
      aria-hidden="true"
    >
      {rooms.map((r) => (
        <g key={r.id} transform={`translate(${r.x} ${r.z})`}>
          <polygon points={r.points.join(' ')} fill={r.floor.color} />
          <WallBand room={r} scene={scene} />
        </g>
      ))}
      {rooms.map((r) => (
        <g key={r.id} transform={`translate(${r.x} ${r.z})`}>
          <RoomHoles room={r} scene={scene} />
          <Partitions room={r} scene={scene} />
          {scene.stairs
            .filter((s) => s.room_id === r.id)
            .map((s) => (
              <g key={s.id} transform={`translate(${s.x} ${s.z})`}>
                <StairsMark s={s} room={r} scene={scene} />
              </g>
            ))}
          {scene.objects
            .filter((o) => o.room_id === r.id)
            .map((o) => (
              <ObjectMark key={o.id} o={o} />
            ))}
        </g>
      ))}
    </svg>
  )
}
