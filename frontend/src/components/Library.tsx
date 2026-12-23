import { useMemo, useState } from 'react'
import { formatLength, FURNITURE, GROUPS, KIND_KEYS, KINDS, type Kind, type Units } from '../engine/scene'
import THUMBS from '../engine/thumbs.json'

const COLUMNS = 10,
  ROWS = Math.ceil(THUMBS.length / COLUMNS)
/** A photo of a piece of furniture. All photos are in one picture. */
export function Thumb({ kind, className = '' }: { kind: Kind; className?: string }) {
  const i = THUMBS.indexOf(kind)
  return (
    <span
      aria-hidden
      className={`block aspect-square bg-white ${className}`}
      style={{
        backgroundImage: `url(${import.meta.env.BASE_URL}furniture.webp)`,
        backgroundSize: `${COLUMNS * 100}% ${ROWS * 100}%`,
        backgroundPosition: `${((i % COLUMNS) * 100) / (COLUMNS - 1)}% ${(Math.floor(i / COLUMNS) * 100) / (ROWS - 1)}%`,
      }}
    />
  )
}

/** What people can put in a room. Click to add it at a good place, or drag it to where it should stand. */
export function Library({ units, room, onAdd }: { units: Units; room?: string; onAdd: (kind: Kind) => void }) {
  const [find, setFind] = useState(''),
    [group, setGroup] = useState('')
  const found = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean)
    return KIND_KEYS.filter((k) => {
      const { name, words: more, group: g } = KINDS[k],
        all = `${name} ${more} ${g}`.toLowerCase()
      return (!group || g === group) && words.every((w) => all.includes(w))
    })
  }, [find, group])
  return (
    <div className="space-y-3">
      <input
        type="search"
        aria-label="Search furniture"
        placeholder="Search furniture"
        className="field h-11"
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      <select
        aria-label="Kind of furniture"
        className="field h-11"
        value={group}
        onChange={(e) => setGroup(e.target.value)}
      >
        <option value="">Everything</option>
        {GROUPS.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </select>
      <p className="text-sm text-mute">
        {room ? `Click to add to ${room}, or drag it into place.` : 'Add a room first, then furniture.'}
      </p>
      {found.length ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2" aria-label="Furniture">
          {found.map((k) => (
            <li key={k}>
              <button
                draggable={!!room}
                disabled={!room}
                onDragStart={(e) => {
                  e.dataTransfer.setData(FURNITURE, k)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                onClick={() => onAdd(k)}
                className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-line bg-white text-left hover:border-wine disabled:opacity-50"
              >
                <Thumb kind={k} className="w-full" />
                <span className="px-2 pt-1 text-sm leading-tight font-medium">{KINDS[k].name}</span>
                <span className="px-2 pt-0.5 pb-2 text-xs text-mute">
                  {formatLength(KINDS[k].w, units)} × {formatLength(KINDS[k].d, units)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing found. Try a shorter word, such as “table”.</p>
      )}
    </div>
  )
}
