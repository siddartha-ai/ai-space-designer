// Pieces of a floor plan drawing, in metres. Used by the thumbnails and the plan editor.
import {
  panelsOf,
  PARTITION,
  partitionHoles,
  dist,
  edges,
  holesIn,
  offsetOutline,
  riseOf,
  stairPlan,
  TREAD,
  WALL,
  type Hole,
} from '../engine/geometry'
import {
  KINDS,
  typeOf,
  type Kind,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Stairs,
} from '../engine/scene'

export const LINE = '#2a0d12'
const path = (p: Point[]) => p.map(([x, z]) => `${x} ${z}`).join(' ')

const ROUND = new Set<Kind>([
  'plant',
  'lamp',
  'roundstool',
  'pouf',
  'ottoman',
  'roundcoffee',
  'roundtable',
  'walnutround',
  'sidetable',
  'tablelamp',
  'globelamp',
  'whitepot',
])
export function ObjectMark({ o }: { o: SceneObject }) {
  const k = KINDS[o.kind]
  if (k.place === 'ceiling') return null
  const table = o.kind === 'cafeset' || o.kind === 'dining'
  return (
    <g
      transform={`translate(${o.x} ${o.z}) rotate(${-o.rotation}) scale(${o.scale?.[0] ?? 1} ${o.scale?.[2] ?? 1})`}
      fill={o.color ?? k.color}
      stroke={LINE}
      strokeWidth={0.025}
    >
      {ROUND.has(o.kind) ? (
        <circle r={k.w / 2} />
      ) : table ? (
        <Table kind={o.kind} />
      ) : (
        <rect
          x={-k.w / 2}
          y={k.place === 'hang' ? 0 : -k.d / 2}
          width={k.w}
          height={k.d}
          rx={Math.min(0.08, k.d / 3)}
        />
      )}
    </g>
  )
}
function Table({ kind }: { kind: Kind }) {
  const { w, d } = KINDS[kind],
    four = kind === 'dining'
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

/** The dark band of a room's walls, with gaps for doors and windows. */
export function WallBand({ room, scene, color = LINE }: { room: Room; scene: Scene; color?: string }) {
  const outer = offsetOutline(room.points, WALL),
    n = room.points.length
  return (
    <g fill={color}>
      {edges(room.points).map((e, i) => {
        const along = (p: Point) => (p[0] - e.a[0]) * e.dir[0] + (p[1] - e.a[1]) * e.dir[1]
        const at = (x: number, d: number): Point => [
          e.a[0] + e.dir[0] * x + e.out[0] * d,
          e.a[1] + e.dir[1] * x + e.out[1] * d,
        ]
        const runs = panelsOf(
          e.length,
          1,
          holesIn(scene, room, i).map((h) => ({ ...h, bottom: 0, top: 1 })),
        )
        return runs.map((p) => {
          const first = p.from < 0.001,
            last = p.to > e.length - 0.001
          return (
            <polygon
              key={`${i}/${p.from}`}
              points={path([
                at(p.from, 0),
                at(p.to, 0),
                at(last ? along(outer[(i + 1) % n]) : p.to, WALL),
                at(first ? along(outer[i]) : p.from, WALL),
              ])}
            />
          )
        })
      })}
    </g>
  )
}
/** A door, window or opening, drawn along x with the room on the +y side. Depth is the thickness of the wall. */
export function HoleMark({ hole: h, depth, color = LINE }: { hole: Hole; depth: number; color?: string }) {
  const w = h.to - h.from,
    type = typeOf(h.opening),
    line = { stroke: color, strokeWidth: 0.03, fill: 'none' }
  return (
    <g transform={`translate(${h.from} 0)`}>
      <rect width={w} height={depth} y={-depth} fill="#ffffff" />
      {type === 'sliding' || type === 'slidingwindow' ? (
        <path
          d={`M0 0H${w}M0 ${-depth}H${w}M0 ${-depth * 0.38}H${w * 0.55}M${w * 0.45} ${-depth * 0.62}H${w}`}
          {...line}
        />
      ) : type === 'double' ? (
        <path
          d={`M0 0V${w / 2}A${w / 2} ${w / 2} 0 0 0 ${w / 2} 0M${w} 0V${w / 2}A${w / 2} ${w / 2} 0 0 1 ${w / 2} 0`}
          {...line}
        />
      ) : h.opening.kind === 'window' ? (
        <path d={`M0 0H${w}M0 ${-depth}H${w}M0 ${-depth / 2}H${w}`} {...line} />
      ) : (
        h.opening.kind === 'door' && <path d={`M0 0V${w}A${w} ${w} 0 0 0 ${w} 0`} {...line} />
      )}
      {h.opening.kind === 'opening' && <path d={`M0 0H${w}M0 ${-depth}H${w}`} {...line} strokeDasharray="0.1 0.08" />}
    </g>
  )
}
export function RoomHoles({ room, scene, color }: { room: Room; scene: Scene; color?: string }) {
  return edges(room.points).map((e, i) => (
    <g key={i} transform={`translate(${e.a[0]} ${e.a[1]}) rotate(${(Math.atan2(e.dir[1], e.dir[0]) * 180) / Math.PI})`}>
      {holesIn(scene, room, i)
        .filter((h) => h.own)
        .map((h) => (
          <HoleMark key={h.id} hole={h} depth={WALL} color={color} />
        ))}
    </g>
  ))
}
export function Partitions({ room, scene }: { room: Room; scene: Scene }) {
  return scene.partitions
    .filter((p) => p.room_id === room.id)
    .map((p) => {
      const length = dist(p.a, p.b),
        holes = partitionHoles(scene, p, room.height)
      return (
        <g
          key={p.id}
          fill={LINE}
          transform={`translate(${p.a[0]} ${p.a[1]}) rotate(${(Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) * 180) / Math.PI})`}
        >
          {panelsOf(
            length,
            1,
            holes.map((h) => ({ ...h, bottom: 0, top: 1 })),
          ).map((q) => (
            <rect key={q.from} x={q.from} y={-PARTITION / 2} width={q.to - q.from} height={PARTITION} />
          ))}
          <g transform={`translate(0 ${PARTITION / 2})`}>
            {holes.map((h) => (
              <HoleMark key={h.id} hole={h} depth={PARTITION} />
            ))}
          </g>
        </g>
      )
    })
}
/** Stairs around the middle of their footprint, with an arrow that points up. */
export function StairsMark({
  s,
  room,
  scene,
  arriving = false,
}: {
  s: Stairs
  room: Room
  scene: Scene
  arriving?: boolean
}) {
  const { w, d, first, steps } = stairPlan(s, riseOf(scene, room)),
    u = s.shape === 'u',
    left = -w / 2
  const lines = (from: number, n: number, x: number) =>
    Array.from({ length: n }, (_, i) => `M${x} ${from - i * TREAD}h${s.width}`).join('')
  const count = u ? first : steps + 1,
    a = left + s.width / 2,
    back = -d / 2 + s.width / 2
  return (
    <g transform={`rotate(${-s.rotation})`} stroke={LINE} strokeWidth={0.02} fill="none">
      <rect
        x={-w / 2}
        y={-d / 2}
        width={w}
        height={d}
        fill={arriving ? '#ffffff' : '#ffffffcc'}
        strokeDasharray={arriving ? '0.12 0.08' : undefined}
      />
      <path
        d={lines(d / 2, count, left) + (u ? lines(d / 2, count, left + s.width + 0.1) : '')}
        opacity={arriving ? 0.4 : 1}
      />
      {!arriving && (
        <path
          strokeWidth={0.035}
          d={
            u
              ? `M${a} ${d / 2 - 0.1}V${back}H${-a}V${d / 2 - 0.15}m-0.12 -0.16l0.12 0.16l0.12 -0.16`
              : `M0 ${d / 2 - 0.1}V${-d / 2 + 0.15}m-0.12 0.16l0.12 -0.16l0.12 0.16`
          }
        />
      )}
    </g>
  )
}
