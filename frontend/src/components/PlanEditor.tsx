import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as Down } from 'react'
import {
  area,
  boundsOf,
  dist,
  edges,
  holesIn,
  offsetOutline,
  PARTITION,
  partitionHoles,
  sharedWith,
  stairOutline,
  WALL,
  worldEdge,
  worldPoints,
} from '../engine/geometry'
import * as plan from '../engine/plan'
import {
  formatArea,
  formatLength,
  FURNITURE,
  hangs,
  KINDS,
  OPENINGS,
  PER_UNIT,
  type Kind,
  type OpeningType,
  type Point,
  type Room,
  type Scene,
  type SceneObject,
  type Selection,
  sizeOf,
} from '../engine/scene'
import { useEditor } from '../stores/editor'
import { HoleMark, LINE, ObjectMark, Partitions, RoomHoles, StairsMark, WallBand } from './PlanParts'

export type Tool = 'select' | 'room' | 'hallway' | 'wall' | OpeningType | 'stairs' | 'measure'
const isOpening = (t: Tool): t is OpeningType => Object.hasOwn(OPENINGS, t)
const LAYER = { flat: 0, floor: 1, wall: 1, hang: 2, ceiling: 3 }
const PICK = '#e0532f'
interface View {
  x: number
  y: number
  k: number
} // k: pixels in a metre; x, y: the plan point in the top left corner
interface Drag {
  move: (p: Point, free: boolean) => void
  done?: (p: Point) => void
}

const text = (r: Room): Point => {
  const b = boundsOf(r.points),
    n = r.points.length
  const mean: Point = [r.points.reduce((s, p) => s + p[0], 0) / n, r.points.reduce((s, p) => s + p[1], 0) / n]
  return n === 4 ? [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2] : mean
}

/** The floor plan: draw and change rooms, walls, doors, windows and stairs. */
export function PlanEditor({
  tool,
  onDone,
  fit,
  onHint,
  onDrop,
  useGrid = true,
}: {
  tool: Tool
  onDone: () => void
  fit: number
  onHint: (s: string) => void
  /** Furniture dropped at a point on the plan */
  onDrop: (kind: Kind, at: Point) => void
  /** Shows the grid and lines things up with it */
  useGrid?: boolean
}) {
  const scene = useEditor((s) => s.scene)!,
    level = useEditor((s) => s.level),
    selection = useEditor((s) => s.selection)
  const { change, commit, cancel, select } = useEditor.getState()
  const svg = useRef<SVGSVGElement>(null),
    [size, setSize] = useState({ w: 0, h: 0 }),
    [view, setView] = useState<View | null>(null)
  const drag = useRef<Drag | null>(null),
    pointers = useRef(new Map<number, Point>()),
    pinch = useRef<{ d: number; at: Point; view: View } | null>(null)
  const [draft, setDraft] = useState<{ a: Point; b: Point } | null>(null),
    [ghost, setGhost] = useState<Point | null>(null),
    [tapes, setTapes] = useState<[Point, Point][]>([])
  const units = scene.units,
    grid = !useGrid ? 0 : units === 'm' ? 0.1 : units === 'ft' ? 0.5 * PER_UNIT.ft : 6 * PER_UNIT.in
  const rooms = scene.rooms.filter((r) => r.level === level)

  useLayoutEffect(() => {
    const el = svg.current!,
      o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  // fit the floor into the window at the start, on request, and when the floor changes
  const latest = useRef(scene)
  useEffect(() => {
    latest.current = scene
  })
  useLayoutEffect(() => {
    if (!size.w) return
    const s = latest.current,
      own = s.rooms.filter((r) => r.level === level),
      b = boundsOf((own.length ? own : s.rooms).flatMap(worldPoints))
    const pad = Math.min(70, size.w * 0.12),
      k = Math.min(140, (size.w - pad * 2) / (b.x1 - b.x0), (size.h - pad * 2 - 40) / (b.z1 - b.z0))
    setView({ k, x: (b.x0 + b.x1) / 2 - size.w / 2 / k, y: (b.z0 + b.z1) / 2 - (size.h - 20) / 2 / k })
  }, [size.w, size.h, level, fit])
  const [mode, setMode] = useState(tool)
  if (mode !== tool) {
    setMode(tool)
    setDraft(null)
    setGhost(null)
    setTapes([])
  }

  const v = view ?? { x: -5, y: -5, k: 50 }
  const zoom = (at: Point, f: number, from = v): View => {
    const k = Math.min(400, Math.max(6, from.k * f))
    return { k, x: from.x + at[0] / from.k - at[0] / k, y: from.y + at[1] / from.k - at[1] / k }
  }
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect(),
        at: Point = [e.clientX - r.left, e.clientY - r.top]
      setView((q) => q && zoom(at, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), q))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const onPlan = (e: { clientX: number; clientY: number }): Point => {
    const [x, y] = local(e)
    return [v.x + x / v.k, v.y + y / v.k]
  }
  const reach = 9 / v.k,
    lines = useMemo(() => plan.snapLines(scene, level, new Set()), [scene, level])
  const snap = (p: Point, free = false): Point =>
    free ? p : [plan.snapValue(p[0], lines.x, grid, reach), plan.snapValue(p[1], lines.z, grid, reach)]
  /** Keeps a wall drawn by hand straight when it is nearly straight. */
  const straight = (a: Point, b: Point): Point =>
    Math.abs(b[0] - a[0]) < reach * 1.5 ? [a[0], b[1]] : Math.abs(b[1] - a[1]) < reach * 1.5 ? [b[0], a[1]] : b

  const begin = (e: Down, d: Drag) => {
    e.stopPropagation()
    svg.current!.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
    drag.current = d
  }
  const pan = (e: Down) => {
    const from = local(e),
      start = v
    let moved = false
    begin(e, {
      move: () => {},
      done: () => {
        if (!moved && tool === 'select') select(null)
      },
    })
    drag.current!.move = () => {
      const [x, y] = [...pointers.current.values()][0]
      if (Math.hypot(x - from[0], y - from[1]) > 4) moved = true
      if (moved) setView({ ...start, x: start.x - (x - from[0]) / start.k, y: start.y - (y - from[1]) / start.k })
    }
  }
  const place = (type: OpeningType, p: Point) => {
    const spot = plan.nearestWall(scene, level, p, Math.max(0.5, 24 / v.k))
    if (!spot) return onHint(`Click on a wall to place the ${OPENINGS[type].name.toLowerCase()}.`)
    const [next, id] = plan.addOpening(scene, type, spot)
    if (!id) return onHint('There is no room for it on this wall.')
    change(next)
    select({ type: 'opening', id })
    onDone()
  }
  const down = (e: Down<SVGSVGElement>) => {
    if (pointers.current.size) return // the second finger of a pinch
    if (e.button === 1 || (e.button === 0 && tool === 'select')) return pan(e)
    if (e.button !== 0) return
    const p = snap(onPlan(e), e.altKey)
    if (isOpening(tool)) return place(tool, onPlan(e))
    if (tool === 'stairs') {
      const [next, id] = plan.addStairs(scene, level, onPlan(e))
      if (!id) return onHint('Click inside a room that is big enough for stairs.')
      change(next)
      select({ type: 'stairs', id })
      return onDone()
    }
    if (tool === 'measure') {
      const end = (q: Point, free = false) => straight(p, snap(q, free))
      return begin(e, {
        move: (q, free) => setDraft({ a: p, b: end(q, free) }),
        done: (q) => {
          setDraft(null)
          if (dist(p, end(q)) > 0.03) setTapes((t) => [...t, [p, end(q)]])
          else onHint('Drag from one point to the other to measure.')
        },
      })
    }
    begin(e, {
      move: (q, free) => setDraft({ a: p, b: tool === 'wall' ? straight(p, snap(q, free)) : snap(q, free) }),
      done: (q) => {
        setDraft(null)
        const b = tool === 'wall' ? straight(p, snap(q)) : snap(q)
        if (tool === 'wall') {
          const [next, id] = plan.addPartition(scene, level, p, b)
          if (!id) return onHint('Draw the wall inside one room, from one side to the other.')
          change(next)
          select({ type: 'partition', id })
          return onDone()
        }
        const box = {
          x0: Math.min(p[0], b[0]),
          x1: Math.max(p[0], b[0]),
          z0: Math.min(p[1], b[1]),
          z1: Math.max(p[1], b[1]),
        }
        if (box.x1 - box.x0 < 0.8 || box.z1 - box.z0 < 0.8) return onHint('Drag from one corner to the opposite one.')
        const [next, id] = plan.addRoom(scene, box, level, tool === 'hallway' ? 'hallway' : 'room')
        change(next)
        select({ type: 'room', id })
        onDone()
      },
    })
  }
  const move = (e: Down) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, local(e))
    const two = [...pointers.current.values()]
    if (two.length >= 2) {
      const d = dist(two[0], two[1]),
        at: Point = [(two[0][0] + two[1][0]) / 2, (two[0][1] + two[1][1]) / 2]
      if (!pinch.current) {
        pinch.current = { d, at, view: v }
        drag.current = null
        setDraft(null)
        cancel()
      }
      const p = pinch.current,
        z = zoom(p.at, d / p.d, p.view)
      return setView({ ...z, x: z.x - (at[0] - p.at[0]) / z.k, y: z.y - (at[1] - p.at[1]) / z.k })
    }
    if (drag.current) drag.current.move(onPlan(e), e.altKey)
    else if (tool !== 'select' && e.pointerType === 'mouse') setGhost(onPlan(e))
  }
  const up = (e: Down) => {
    if (!pointers.current.delete(e.pointerId)) return
    if (pointers.current.size === 0) pinch.current = null
    const d = drag.current
    drag.current = null
    if (e.type === 'pointercancel') {
      setDraft(null)
      cancel()
    } else {
      d?.done?.(onPlan(e))
      commit()
    }
  }

  /** Starts moving something. `at` gives the changed design for the distance dragged since the start. */
  const grab = (e: Down, sel: Selection, at: (start: Scene, d: Point, p: Point, free: boolean) => Scene) => {
    if (tool !== 'select' || e.button !== 0 || pointers.current.size) return
    const from = onPlan(e),
      start = scene
    let moved = false
    begin(e, {
      move: (p, free) => {
        const d: Point = [p[0] - from[0], p[1] - from[1]]
        if (!moved && Math.hypot(...d) * v.k < 4) return
        moved = true
        change(at(start, d, p, free), true)
      },
    })
    select(sel)
  }
  const grabWall = (e: Down, room: Room, i: number) => {
    const edge = worldEdge(room, i),
      side = Math.abs(edge.out[0]) > 0.999 ? 0 : Math.abs(edge.out[1]) > 0.999 ? 1 : null
    const linked = plan.linkedWalls(scene, room.id, i),
      still = side === null ? null : plan.snapLines(scene, level, new Set(linked.map(([id]) => id)))
    grab(e, { type: 'wall', id: room.id, wall: i }, (s, d, _p, free) => {
      let by = d[0] * edge.out[0] + d[1] * edge.out[1]
      if (side !== null && still && !free)
        by =
          (plan.snapValue(edge.a[side] + by * edge.out[side], side ? still.z : still.x, grid, reach) - edge.a[side]) *
          edge.out[side]
      return plan.moveWall(s, room.id, i, by)
    })
  }
  const picked = (type: Selection['type'], id: string) => selection?.type === type && selection.id === id
  const px = (n: number) => n / v.k
  const chosen =
    selection && (selection.type === 'room' || selection.type === 'wall')
      ? rooms.find((r) => r.id === selection.id)
      : undefined
  const major = units === 'm' ? 1 : units === 'ft' ? PER_UNIT.ft * 5 : PER_UNIT.ft * 5,
    minor = major / 5
  const preview = isOpening(tool) ? ghost && plan.nearestWall(scene, level, ghost, Math.max(0.5, 24 / v.k)) : null

  const label = (p: Point, s: string, o: { angle?: number; bold?: boolean; color?: string; size?: number } = {}) => (
    <text
      x={p[0]}
      y={p[1]}
      fontSize={px(o.size ?? 13)}
      textAnchor="middle"
      dominantBaseline="central"
      transform={o.angle ? `rotate(${o.angle} ${p[0]} ${p[1]})` : undefined}
      fontWeight={o.bold ? 600 : 400}
      fill={o.color ?? LINE}
      stroke="#fff"
      strokeWidth={px(4)}
      paintOrder="stroke"
      pointerEvents="none"
    >
      {s}
    </text>
  )
  /** The length of a wall, written outside the room. */
  const measure = (r: Room, i: number, strong: boolean) => {
    const e = worldEdge(r, i),
      off = WALL + px(16),
      open = sharedWith(scene.rooms, r, i).length === 0
    if (!strong && (!open || e.length * v.k < 55)) return null
    let angle = (Math.atan2(e.dir[1], e.dir[0]) * 180) / Math.PI
    if (angle > 90 || angle <= -90) angle += 180
    return (
      <g key={`${r.id}/${i}`}>
        {label(
          [(e.a[0] + e.b[0]) / 2 + e.out[0] * off, (e.a[1] + e.b[1]) / 2 + e.out[1] * off],
          formatLength(e.length, units),
          { angle, bold: strong, color: strong ? PICK : '#6b4b50' },
        )}
      </g>
    )
  }
  const tape = (a: Point, b: Point, key: string | number, color = PICK) => {
    let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
    if (angle > 90 || angle <= -90) angle += 180
    return (
      <g key={key} pointerEvents="none">
        <path
          d={`M${a}L${b}`}
          stroke={color}
          strokeWidth={px(2)}
          strokeDasharray={color === PICK ? undefined : `${px(4)} ${px(3)}`}
        />
        <circle cx={a[0]} cy={a[1]} r={px(3)} fill={color} />
        <circle cx={b[0]} cy={b[1]} r={px(3)} fill={color} />
        {label([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], formatLength(dist(a, b), units), { bold: true, color, angle })}
      </g>
    )
  }
  const object = selection?.type === 'object' ? scene.objects.find((o) => o.id === selection.id) : undefined,
    objectRoom = object && rooms.find((r) => r.id === object.room_id)
  return (
    <svg
      ref={svg}
      role="application"
      aria-label="Floor plan"
      className="absolute inset-0 size-full touch-none bg-white select-none"
      style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}
      viewBox={size.w ? `${v.x} ${v.y} ${size.w / v.k} ${size.h / v.k}` : undefined}
      onPointerDown={(e) => {
        if (pointers.current.size) pointers.current.set(e.pointerId, local(e))
        down(e)
      }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setGhost(null)}
      onDragOver={(e) => e.dataTransfer.types.includes(FURNITURE) && e.preventDefault()}
      onDrop={(e) => {
        const kind = e.dataTransfer.getData(FURNITURE)
        if (!Object.hasOwn(KINDS, kind)) return
        e.preventDefault()
        onDrop(kind as Kind, onPlan(e))
      }}
    >
      <defs>
        <pattern id="minor" width={minor} height={minor} patternUnits="userSpaceOnUse">
          <path d={`M${minor} 0H0V${minor}`} fill="none" stroke="#f3e8e5" strokeWidth={px(1)} />
        </pattern>
        <pattern id="major" width={major} height={major} patternUnits="userSpaceOnUse">
          <path d={`M${major} 0H0V${major}`} fill="none" stroke="#e4d0cb" strokeWidth={px(1)} />
        </pattern>
      </defs>
      {(useGrid ? [...(minor * v.k > 7 ? ['minor'] : []), 'major'] : []).map((id) => (
        <rect key={id} x={v.x} y={v.y} width={size.w / v.k} height={size.h / v.k} fill={`url(#${id})`} />
      ))}
      {/* the floor below, to line rooms up with */}
      {scene.rooms
        .filter((r) => r.level === level - 1)
        .map((r) => (
          <polygon
            key={r.id}
            points={worldPoints(r).join(' ')}
            fill="none"
            stroke="#c7a9a4"
            strokeWidth={px(1.5)}
            strokeDasharray={`${px(5)} ${px(4)}`}
          />
        ))}

      {rooms.map((r) => (
        <g key={r.id} transform={`translate(${r.x} ${r.z})`}>
          <polygon
            data-room={r.name}
            points={r.points.join(' ')}
            fill={r.floor.color}
            fillOpacity={0.55}
            stroke={picked('room', r.id) ? PICK : 'none'}
            strokeWidth={px(6)}
            style={{ cursor: tool === 'select' ? 'move' : undefined }}
            onPointerDown={(e) =>
              grab(e, { type: 'room', id: r.id }, (s, d, _p, free) => {
                const q = s.rooms.find((x) => x.id === r.id)!
                return plan.moveRoom(s, r.id, q.x + d[0], q.z + d[1], free ? 0 : grid, free ? 0 : reach)
              })
            }
          />
          <WallBand room={r} scene={scene} />
        </g>
      ))}
      {rooms.map((r) => (
        <g key={r.id} transform={`translate(${r.x} ${r.z})`} pointerEvents="none">
          <RoomHoles room={r} scene={scene} />
          <Partitions room={r} scene={scene} />
        </g>
      ))}
      {rooms.map((r) => (
        <g
          key={r.id}
          transform={`translate(${r.x} ${r.z})`}
          opacity={0.85}
          pointerEvents={tool === 'select' ? undefined : 'none'}
        >
          {scene.objects
            .filter((o) => o.room_id === r.id)
            // rugs lie under the rest, lamps hang over it
            .sort((a, b) => LAYER[KINDS[a.kind].place] - LAYER[KINDS[b.kind].place])
            .map((o) => (
              <g
                key={o.id}
                data-object={o.kind}
                style={{ cursor: o.locked ? 'default' : 'move' }}
                onPointerDown={(e) => {
                  if (o.locked) {
                    if (tool !== 'select' || pointers.current.size) return
                    e.stopPropagation()
                    return select({ type: 'object', id: o.id })
                  }
                  grab(e, { type: 'object', id: o.id }, (s, d, _p, free) =>
                    plan.moveObject(s, o.id, r.x + o.x + d[0], r.z + o.z + d[1], free),
                  )
                }}
              >
                <ObjectMark o={o} />
              </g>
            ))}
        </g>
      ))}
      {scene.stairs.map((s) => {
        const r = scene.rooms.find((x) => x.id === s.room_id)!,
          here = r.level === level
        if (!here && r.level !== level - 1) return null
        return (
          <g
            key={s.id}
            transform={`translate(${r.x + s.x} ${r.z + s.z})`}
            pointerEvents={here ? undefined : 'none'}
            style={{ cursor: 'move' }}
            onPointerDown={(e) =>
              grab(e, { type: 'stairs', id: s.id }, (q, d) => {
                const o = q.stairs.find((x) => x.id === s.id)!
                return plan.editStairs(q, s.id, { x: o.x + d[0], z: o.z + d[1] })
              })
            }
          >
            <StairsMark s={s} room={r} scene={scene} arriving={!here} />
          </g>
        )
      })}
      {object && objectRoom && (
        <g transform={`translate(${objectRoom.x} ${objectRoom.z})`}>
          {!hangs(object.kind) && plan.clearances(objectRoom, object).map(([a, b], i) => tape(a, b, i, '#6b4b50'))}
          <polygon
            points={plan.footprint(object).join(' ')}
            fill="none"
            stroke={PICK}
            strokeWidth={px(3)}
            pointerEvents="none"
          />
          {!object.locked && !hangs(object.kind) && turnKnob(object, objectRoom)}
        </g>
      )}
      {selection?.type === 'stairs' &&
        scene.stairs
          .filter((s) => s.id === selection.id)
          .map((s) => (
            <polygon
              key={s.id}
              points={stairOutline(scene, s).join(' ')}
              fill="none"
              stroke={PICK}
              strokeWidth={px(3)}
              pointerEvents="none"
            />
          ))}

      {/* walls and what is in them can be picked up along their whole thickness */}
      {tool === 'select' &&
        rooms.map((r) =>
          edges(worldPoints(r)).map((e, i) => {
            const deg = (Math.atan2(e.dir[1], e.dir[0]) * 180) / Math.PI,
              thick = Math.max(WALL, px(14))
            return (
              <g key={`${r.id}/${i}`} transform={`translate(${e.a[0]} ${e.a[1]}) rotate(${deg})`}>
                <rect
                  data-wall={`${r.name} ${i}`}
                  width={e.length}
                  y={-WALL / 2 - thick / 2}
                  height={thick}
                  fill={
                    selection?.type === 'wall' && picked('wall', r.id) && selection.wall === i ? PICK : 'transparent'
                  }
                  fillOpacity={0.55}
                  style={{
                    cursor: Math.abs(e.dir[0]) > 0.9 ? 'ns-resize' : Math.abs(e.dir[1]) > 0.9 ? 'ew-resize' : 'move',
                  }}
                  onPointerDown={(ev) => grabWall(ev, r, i)}
                />
                {holesIn(scene, r, i)
                  .filter((h) => h.own)
                  .map((h) => (
                    <Grip
                      key={h.id}
                      from={h.from}
                      to={h.to}
                      depth={WALL}
                      thick={thick}
                      on={picked('opening', h.id)}
                      name={h.opening.kind}
                      px={px}
                      onDown={(ev) => grabOpening(ev, h.id)}
                    />
                  ))}
              </g>
            )
          }),
        )}
      {tool === 'select' &&
        scene.partitions.map((p) => {
          const r = rooms.find((x) => x.id === p.room_id)
          if (!r) return null
          const thick = Math.max(PARTITION, px(14))
          return (
            <g
              key={p.id}
              transform={`translate(${p.a[0] + r.x} ${p.a[1] + r.z}) rotate(${(Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]) * 180) / Math.PI})`}
            >
              <rect
                width={dist(p.a, p.b)}
                y={-thick / 2}
                height={thick}
                fill={picked('partition', p.id) ? PICK : 'transparent'}
                fillOpacity={0.55}
                style={{ cursor: 'move' }}
                onPointerDown={(e) =>
                  grab(e, { type: 'partition', id: p.id }, (s, d, _p, free) => {
                    const q = s.partitions.find((x) => x.id === p.id)!,
                      g = free || !grid ? 0.001 : grid,
                      dx = Math.round(d[0] / g) * g,
                      dz = Math.round(d[1] / g) * g
                    return plan.movePartition(s, p.id, { a: [q.a[0] + dx, q.a[1] + dz], b: [q.b[0] + dx, q.b[1] + dz] })
                  })
                }
              />
              <g transform={`translate(0 ${PARTITION / 2})`}>
                {partitionHoles(scene, p, r.height).map((h) => (
                  <Grip
                    key={h.id}
                    from={h.from}
                    to={h.to}
                    depth={PARTITION}
                    thick={thick}
                    on={picked('opening', h.id)}
                    name={h.opening.kind}
                    px={px}
                    onDown={(ev) => grabOpening(ev, h.id)}
                  />
                ))}
              </g>
            </g>
          )
        })}
      {picked('partition', selection?.id ?? '') &&
        scene.partitions
          .filter((p) => p.id === selection!.id)
          .map((p) => {
            const r = rooms.find((x) => x.id === p.room_id)
            return (
              r &&
              (['a', 'b'] as const).map((k) => (
                <Handle
                  key={k}
                  at={[p[k][0] + r.x, p[k][1] + r.z]}
                  px={px}
                  name={`end ${k}`}
                  onDown={(e) =>
                    grab(e, { type: 'partition', id: p.id }, (s, _d, q, free) => {
                      const other = p[k === 'a' ? 'b' : 'a'],
                        t = snap(q, free)
                      const to = free ? t : straight([other[0] + r.x, other[1] + r.z], t)
                      return plan.movePartition(s, p.id, { [k]: [to[0] - r.x, to[1] - r.z] })
                    })
                  }
                />
              ))
            )
          })}

      {rooms.map((r) => {
        const [x, z] = text(r),
          b = boundsOf(r.points),
          wide = (b.x1 - b.x0) * v.k,
          tall = (b.z1 - b.z0) * v.k
        if (wide < 50 || tall < 28) return null
        const turn = wide < 90 && tall > wide * 1.6 ? -90 : 0,
          c: Point = [x + r.x, z + r.z]
        return (
          <g key={r.id} pointerEvents="none" transform={turn ? `rotate(${turn} ${c[0]} ${c[1]})` : undefined}>
            {label([c[0], c[1] - (tall > 60 || turn ? px(8) : 0)], r.name, { bold: true, size: 14 })}
            {(tall > 60 || turn !== 0) && label([c[0], c[1] + px(9)], formatArea(area(r.points), units), { size: 12 })}
          </g>
        )
      })}
      <g pointerEvents="none">
        {rooms.filter((r) => r !== chosen).flatMap((r) => r.points.map((_, i) => measure(r, i, false)))}
        {chosen?.points.map((_, i) => measure(chosen, i, true))}
      </g>
      {chosen &&
        tool === 'select' &&
        worldPoints(chosen).map((p, i) => (
          <Handle
            key={i}
            at={p}
            px={px}
            name={`corner ${i + 1}`}
            onDown={(e) => {
              const box = chosen.points.length === 4 && boxed(chosen.points)
              grab(e, { type: 'room', id: chosen.id }, (s, _d, q, free) => {
                const t = snap(q, free)
                // corners of a rectangle keep it square; press Alt to pull one corner on its own
                if (!box || free) return plan.moveCorner(s, chosen.id, i, t)
                const before = edges(worldPoints(chosen)),
                  prev = (i + 3) % 4
                let out = plan.moveWall(
                  s,
                  chosen.id,
                  i,
                  (t[0] - p[0]) * before[i].out[0] + (t[1] - p[1]) * before[i].out[1],
                )
                out = plan.moveWall(
                  out,
                  chosen.id,
                  prev,
                  (t[0] - p[0]) * before[prev].out[0] + (t[1] - p[1]) * before[prev].out[1],
                )
                return out
              })
            }}
          />
        ))}
      {preview && ghost && <Ghost scene={scene} spot={preview} type={tool as OpeningType} />}
      {tapes.map(([a, b], i) => tape(a, b, i))}
      {draft && tool === 'measure' && tape(draft.a, draft.b, 'now')}
      {draft &&
        tool !== 'measure' &&
        (tool === 'wall' ? (
          <g pointerEvents="none">
            <path d={`M${draft.a}L${draft.b}`} stroke={PICK} strokeWidth={PARTITION} />
            {label(
              [(draft.a[0] + draft.b[0]) / 2, (draft.a[1] + draft.b[1]) / 2 - px(16)],
              formatLength(dist(draft.a, draft.b), units),
              { bold: true, color: PICK },
            )}
          </g>
        ) : (
          <g pointerEvents="none">
            <rect
              x={Math.min(draft.a[0], draft.b[0])}
              y={Math.min(draft.a[1], draft.b[1])}
              width={Math.abs(draft.b[0] - draft.a[0])}
              height={Math.abs(draft.b[1] - draft.a[1])}
              fill={PICK}
              fillOpacity={0.12}
              stroke={PICK}
              strokeWidth={px(2)}
            />
            {label(
              [(draft.a[0] + draft.b[0]) / 2, (draft.a[1] + draft.b[1]) / 2],
              `${formatLength(Math.abs(draft.b[0] - draft.a[0]), units)} × ${formatLength(Math.abs(draft.b[1] - draft.a[1]), units)}`,
              { bold: true, color: PICK },
            )}
          </g>
        ))}
    </svg>
  )

  /** The handle that turns an object, in front of it. */
  function turnKnob(o: SceneObject, room: Room) {
    const r = (o.rotation * Math.PI) / 180,
      far = sizeOf(o).d / 2 + px(26),
      at: Point = [o.x + Math.sin(r) * far, o.z + Math.cos(r) * far]
    return (
      <>
        <path d={`M${o.x} ${o.z}L${at}`} stroke={PICK} strokeWidth={px(1.5)} pointerEvents="none" />
        <Handle
          at={at}
          px={px}
          name="turn"
          onDown={(e) =>
            grab(e, { type: 'object', id: o.id }, (s, _d, p, free) => {
              const a = (Math.atan2(p[0] - room.x - o.x, p[1] - room.z - o.z) * 180) / Math.PI
              return plan.editObject(s, o.id, { rotation: free ? a : Math.round(a / 15) * 15 })
            })
          }
        />
      </>
    )
  }
  function grabOpening(e: Down, id: string) {
    grab(e, { type: 'opening', id }, (s, _d, p) => {
      const o = s.openings.find((x) => x.id === id)!,
        spot = plan.nearestWall({ ...s, openings: [] }, level, p, 1.2)
      if (!spot) return scene
      const at = plan.placeOpening(s, spot, o, id)
      return at && at.width >= o.width - 0.001
        ? { ...s, openings: s.openings.map((x) => (x.id === id ? { ...x, ...at } : x)) }
        : useEditor.getState().scene!
    })
  }
}
const boxed = (p: Point[]) =>
  offsetOutline(p, 0).length === 4 && edges(p).every((e) => Math.abs(e.dir[0]) > 0.999 || Math.abs(e.dir[1]) > 0.999)

function Grip({
  from,
  to,
  depth,
  thick,
  on,
  name,
  px,
  onDown,
}: {
  from: number
  to: number
  depth: number
  thick: number
  on: boolean
  name: string
  px: (n: number) => number
  onDown: (e: Down) => void
}) {
  return (
    <rect
      data-opening={name}
      x={from}
      y={-depth / 2 - thick / 2 - px(2)}
      width={to - from}
      height={thick + px(4)}
      rx={px(3)}
      fill={on ? PICK : 'transparent'}
      fillOpacity={on ? 0.35 : 0}
      stroke={on ? PICK : 'none'}
      strokeWidth={px(2)}
      style={{ cursor: 'grab' }}
      onPointerDown={onDown}
    />
  )
}
function Handle({
  at,
  px,
  name,
  onDown,
}: {
  at: Point
  px: (n: number) => number
  name: string
  onDown: (e: Down) => void
}) {
  return (
    <g onPointerDown={onDown} style={{ cursor: 'move' }} data-handle={name}>
      <circle cx={at[0]} cy={at[1]} r={px(14)} fill="transparent" />
      <circle cx={at[0]} cy={at[1]} r={px(6)} fill="#fff" stroke={PICK} strokeWidth={px(2.5)} />
    </g>
  )
}
function Ghost({ scene, spot, type }: { scene: Scene; spot: plan.WallSpot; type: OpeningType }) {
  const at = plan.placeOpening(scene, spot, OPENINGS[type])
  if (!at) return null
  const h = plan.hostOf(scene, at),
    inner = h.partition !== null,
    depth = inner ? PARTITION : WALL
  return (
    <g
      pointerEvents="none"
      transform={`translate(${h.a[0]} ${h.a[1]}) rotate(${(Math.atan2(h.b[1] - h.a[1], h.b[0] - h.a[0]) * 180) / Math.PI}) translate(0 ${inner ? depth / 2 : 0})`}
    >
      <HoleMark
        depth={depth}
        color={PICK}
        hole={{
          id: '',
          from: at.offset - at.width / 2,
          to: at.offset + at.width / 2,
          bottom: at.sill,
          top: at.sill + at.height,
          own: true,
          opening: { id: '', kind: OPENINGS[type].kind, style: OPENINGS[type].style, ...at },
        }}
      />
    </g>
  )
}
