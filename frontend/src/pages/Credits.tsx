import { Link } from 'react-router'
import { CREDITS, LICENCES } from '../lib/credits'

export default function Credits() {
  return (
    <main className="wrap max-w-3xl py-16">
      <Link to="/" className="inline-flex min-h-11 items-center text-wine underline">
        Home
      </Link>
      <h1 className="mt-4 text-4xl">Credits</h1>
      <p className="mt-4 text-mute">
        Some of the furniture here was made by other people, who let everyone use it. We made the models smaller so they
        load faster, and some take the colour you choose.
      </p>
      <ul className="mt-8 border-t border-line">
        {CREDITS.map((c) => (
          <li key={c.what} className="border-b border-line py-4">
            <a href={c.source} className="font-medium text-wine underline" target="_blank" rel="noreferrer">
              {c.what}
            </a>
            <p className="mt-1">
              {c.who},{' '}
              <a href={LICENCES[c.licence]} className="underline" target="_blank" rel="noreferrer">
                {c.licence}
              </a>
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-mute">
        All other furniture, and every floor, wall and fabric finish, was made for this website.
      </p>
    </main>
  )
}
