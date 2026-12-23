import { Link } from 'react-router'

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="flex min-h-11 items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <path d="M4 10 16 4v13L4 24z" fill="#d9a99f" />
        <path d="m16 4 12 6v14l-12-7z" fill="currentColor" opacity=".9" />
        <path d="m4 24 12-7 12 7-12 6z" fill="#ff8a6b" />
      </svg>
      AI Space Designer
    </Link>
  )
}
