import { KINDS, MATERIALS, type Scene } from '../engine/scene'

const HIDDEN = new Set(['pendant'])

/** A top-down drawing of the design, made from the scene itself, so it is never out of date. */
export function PlanThumb({ scene, className = '' }: { scene: Scene; className?: string }) {
  const level = scene.rooms[0].level,
    rooms = scene.rooms.filter((r) => r.level === level)
  const x0 = Math.min(...rooms.map((r) => r.x - r.size.length / 2)),
    x1 = Math.max(...rooms.map((r) => r.x + r.size.length / 2))
  const z0 = Math.min(...rooms.map((r) => r.z - r.size.width / 2)),
    z1 = Math.max(...rooms.map((r) => r.z + r.size.width / 2))
  const pad = Math.max(x1 - x0, z1 - z0) * 0.07
  return (
    <svg
      viewBox={`${x0 - pad} ${z0 - pad} ${x1 - x0 + 2 * pad} ${z1 - z0 + 2 * pad}`}
      className={className}
      aria-hidden="true"
    >
      {rooms.map((r) => (
        <g key={r.id} transform={`translate(${r.x} ${r.z})`}>
          <rect
            x={-r.size.length / 2}
            y={-r.size.width / 2}
            width={r.size.length}
            height={r.size.width}
            fill={r.floor.material in MATERIALS ? r.floor.color : '#dddddd'}
            stroke="#2a0d12"
            strokeWidth={0.14}
          />
          {scene.objects
            .filter((o) => o.room_id === r.id && o.kind in KINDS && !HIDDEN.has(o.kind))
            .map((o) => {
              const k = KINDS[o.kind],
                round = o.kind === 'plant' || o.kind === 'lamp' || o.kind === 'stool'
              return (
                <g
                  key={o.id}
                  transform={`translate(${o.x} ${o.z}) rotate(${-o.rotation})`}
                  fill={o.color ?? k.color}
                  stroke="#2a0d12"
                  strokeWidth={0.025}
                >
                  {round ? (
                    <circle r={k.w / 2} />
                  ) : o.kind === 'cafeset' || o.kind === 'dining' ? (
                    <Table w={k.w} d={k.d} four={o.kind === 'dining'} />
                  ) : (
                    <rect x={-k.w / 2} y={-k.d / 2} width={k.w} height={k.d} rx={Math.min(0.08, k.d / 3)} />
                  )}
                </g>
              )
            })}
        </g>
      ))}
    </svg>
  )
}

function Table({ w, d, four }: { w: number; d: number; four: boolean }) {
  const chairs = four
    ? [
        [-0.38, -d / 2 + 0.22],
        [0.38, -d / 2 + 0.22],
        [-0.38, d / 2 - 0.22],
        [0.38, d / 2 - 0.22],
      ]
    : [
        [-w / 2 + 0.25, 0],
        [w / 2 - 0.25, 0],
      ]
  return (
    <>
      {chairs.map(([x, y]) => (
        <rect key={`${x},${y}`} x={x - 0.22} y={y - 0.22} width={0.44} height={0.44} rx={0.08} />
      ))}
      {four ? (
        <rect x={-0.75} y={-0.43} width={1.5} height={0.86} rx={0.04} fill="#f3eee9" />
      ) : (
        <circle r={0.36} fill="#f3eee9" />
      )}
    </>
  )
}
