import { useState } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { PlanThumb } from '../components/PlanThumb'
import { Room3D } from '../components/Room3D'
import { Swatch } from '../components/Swatch'
import { surface, type Category, type MaterialKey } from '../engine/scene'
import { starterScene } from '../engine/starters'
import { useAuth } from '../stores/auth'

const HERO_FLOORS: [MaterialKey, string][] = [
  ['marble', 'Marble'],
  ['herringbone', 'Herringbone'],
  ['terrazzo', 'Terrazzo'],
  ['checker', 'Checkerboard'],
  ['terracotta', 'Terracotta'],
]
const GALLERY: { img: string; title: string; note: string; start: Category; wide?: boolean }[] = [
  { img: 'cafe', title: 'Marble cafe', note: '8 × 6 m, 12 seats', start: 'cafe', wide: true },
  { img: 'hotel', title: 'Hotel room at night', note: '5.5 × 4.2 m', start: 'hotel' },
  { img: 'home', title: 'Living room', note: '5.5 × 4.5 m, herringbone floor', start: 'home' },
  {
    img: 'restaurant',
    title: 'Panelled restaurant',
    note: '10 × 7 m, checkerboard floor',
    start: 'restaurant',
    wide: true,
  },
  { img: 'office', title: 'Small office', note: '8 × 6 m, concrete floor', start: 'office', wide: true },
  { img: 'room', title: 'Bedroom', note: '4.5 × 4 m, oak floor', start: 'room' },
]
const SAMPLES: [MaterialKey, string, string][] = [
  ['marble', '#f1efec', 'White marble'],
  ['marble', '#2b2829', 'Black marble'],
  ['herringbone', '#ad7a4a', 'Oak herringbone'],
  ['terrazzo', '#ece4da', 'Terrazzo'],
  ['brick', '#a3553f', 'Brick'],
  ['panel', '#8a5a37', 'Wood panelling'],
  ['terracotta', '#bd6746', 'Terracotta'],
  ['subway', '#f3f1ec', 'Subway tile'],
]
const NEXT = [
  ['Start from a photo you like', 'Upload a picture and bring its colours, finishes and furniture into your room.'],
  ['Walk through it', 'Step inside at eye level and move from room to room.'],
  ['Know what to order', 'Tile counts, paint, furniture lists and a budget you can edit.'],
  ['Hand it over', 'Send a link, or save the plans and pictures as files.'],
]
const PLANS = [
  ['Personal', 'For one home, one room at a time.', ['Rooms and homes', 'All finishes', 'Saved designs']],
  [
    'Professional',
    'For designers with several clients.',
    ['Every kind of space', 'Reference pictures', 'Plans and lists to export'],
  ],
  [
    'Studio',
    'For teams working on the same buildings.',
    ['Whole buildings', 'Shared projects', 'Read-only links for clients'],
  ],
] as const

export default function Landing() {
  const [floor, setFloor] = useState<MaterialKey>('marble')
  const [scene] = useState(() => starterScene('cafe'))
  const user = useAuth((s) => s.user)
  const shown = { ...scene, rooms: [{ ...scene.rooms[0], floor: surface(floor) }] }
  const start = user ? '/app' : '/register'
  return (
    <>
      <div className="bg-wine text-white">
        <header className="wrap flex items-center justify-between gap-4 py-4">
          <Logo />
          <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
            <a href="#features" className="hover:text-coral">
              Features
            </a>
            <a href="#gallery" className="hover:text-coral">
              Examples
            </a>
            <a href="#how" className="hover:text-coral">
              How it works
            </a>
            <a href="#pricing" className="hover:text-coral">
              Pricing
            </a>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link to="/app" className="btn-coral">
                My projects
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn px-3 hover:text-coral">
                  Log in
                </Link>
                <Link to="/register" className="btn-coral hidden sm:inline-flex">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </header>
        <section className="mx-auto grid max-w-[1600px] items-center gap-2 pb-10 lg:min-h-[calc(100svh-76px)] lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:pb-0">
          <div className="px-5 pt-8 sm:px-8 lg:py-16 lg:pl-[max(2rem,calc((100vw-1280px)/2+2rem))]">
            <h1 className="text-[clamp(2.6rem,5vw,4.4rem)] leading-[1.02]">See your space before you build it</h1>
            <p className="mt-6 max-w-md text-lg text-white/85">
              Plan a room, home, cafe or hotel in 3D, at its real size. Choose the finishes and see them in place.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={start} className="btn-coral px-7 text-lg">
                Start a design
              </Link>
              <a href="#gallery" className="btn border border-white/40 px-6 hover:bg-white/10">
                See examples
              </a>
            </div>
          </div>
          <div>
            <div className="relative h-[min(66vw,72svh)] min-h-80">
              <Room3D scene={shown} zoom={false} label="A cafe in 3D. Drag to turn it.">
                <div className="absolute inset-0 grid place-items-center">
                  <PlanThumb scene={shown} className="h-3/5 opacity-40" />
                </div>
              </Room3D>
            </div>
            <div
              className="flex flex-wrap items-center justify-center gap-2 px-5"
              role="group"
              aria-label="Change the floor"
            >
              <span className="mr-1 text-white/80">Try a floor</span>
              {HERO_FLOORS.map(([m, n]) => (
                <button
                  key={m}
                  onClick={() => setFloor(m)}
                  aria-pressed={floor === m}
                  title={n}
                  aria-label={n}
                  className="size-12 overflow-hidden rounded-lg border-2 border-white/30 aria-pressed:border-coral"
                >
                  <Swatch surface={surface(m)} className="size-full scale-150" />
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      <main>
        <section id="features" className="scroll-mt-6 py-20 sm:py-28">
          <div className="wrap grid gap-12 lg:grid-cols-2 lg:gap-20">
            <div>
              <h2 className="text-4xl leading-tight sm:text-5xl">Finishes at their true scale</h2>
              <p className="mt-5 max-w-lg text-lg text-mute">
                A 60 cm tile is 60 cm in the room, so you see how many there are and where the joints fall. Every finish
                can take the colour you want.
              </p>
              <dl className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
                {[
                  ['Real measurements', 'Rooms and walls are built from real dimensions, never by eye.'],
                  ['Furniture that fits', 'Beds, tables and counters have real sizes, so a tight corner looks tight.'],
                  ['Day and evening', 'See the same room in daylight and by lamplight.'],
                  ['Seven kinds of space', 'Rooms, homes, hotels, cafes, restaurants, offices and custom buildings.'],
                ].map(([t, d]) => (
                  <div key={t}>
                    <dt className="text-lg font-semibold">{t}</dt>
                    <dd className="mt-1 text-mute">{d}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {SAMPLES.map(([m, c, n]) => (
                <li key={n}>
                  <div className="aspect-[3/4] overflow-hidden rounded-lg">
                    <Swatch surface={surface(m, c)} className="size-full object-cover" />
                  </div>
                  <p className="mt-2">{n}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="gallery" className="scroll-mt-6 bg-blush py-20 sm:py-28">
          <div className="wrap">
            <h2 className="text-4xl sm:text-5xl">Spaces to start from</h2>
            <p className="mt-4 max-w-xl text-lg text-mute">
              Each picture was rendered in the designer. Open one as a new project and make it yours.
            </p>
            <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {GALLERY.map((g) => (
                <li key={g.img} className={g.wide ? 'lg:col-span-2' : ''}>
                  <Link to={user ? `/app/new?kind=${g.start}` : `/register?new=${g.start}`} className="group block">
                    <div className="h-72 overflow-hidden rounded-xl sm:h-96">
                      <img
                        src={`${import.meta.env.BASE_URL}gallery/${g.img}.webp`}
                        alt={`${g.title}, seen from inside`}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    </div>
                    <p className="mt-3 flex flex-wrap justify-between gap-x-4">
                      <span className="text-lg font-semibold group-hover:underline">{g.title}</span>
                      <span className="text-mute">{g.note}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="how" className="scroll-mt-6 py-20 sm:py-28">
          <div className="wrap">
            <h2 className="text-4xl sm:text-5xl">From an empty plan to a finished room</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-6">
              {[
                [
                  'Choose the space',
                  'Pick what you are designing. You get a room at a sensible size with a first layout.',
                  <PlanThumb key="a" scene={{ ...scene, objects: [] }} className="h-full" />,
                ],
                [
                  'Pick the finishes, or just ask',
                  'Choose from real samples, or write “white marble floor and warm lights” and the room changes.',
                  <div key="b" className="grid size-full grid-cols-3">
                    {SAMPLES.slice(0, 6).map(([m, c, n]) => (
                      <Swatch key={n} surface={surface(m, c)} className="size-full object-cover" />
                    ))}
                  </div>,
                ],
                [
                  'Save each version',
                  'Keep a copy of every idea, then come back and compare them.',
                  <PlanThumb key="c" scene={scene} className="h-full" />,
                ],
              ].map(([t, d, pic]) => (
                <li key={t as string}>
                  <div className="grid h-64 place-items-center overflow-hidden rounded-xl bg-blush">{pic}</div>
                  <h3 className="mt-5 text-2xl">{t}</h3>
                  <p className="mt-2 text-mute">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="bg-wine py-20 text-white sm:py-28">
          <div className="wrap grid gap-10 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 className="text-4xl sm:text-5xl">Being built now</h2>
              <p className="mt-4 text-lg text-white/80">These are not in the app yet.</p>
            </div>
            <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {NEXT.map(([t, d]) => (
                <li key={t} className="border-t border-white/30 pt-4">
                  <h3 className="text-xl">{t}</h3>
                  <p className="mt-2 text-white/80">{d}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="pricing" className="scroll-mt-6 py-20 sm:py-28">
          <div className="wrap">
            <h2 className="text-4xl sm:text-5xl">Pricing</h2>
            <p className="mt-4 text-lg text-mute">Prices are not set yet. These are the plans we have in mind.</p>
            <ul className="mt-10 grid divide-y divide-line border-y border-line md:grid-cols-3 md:divide-x md:divide-y-0">
              {PLANS.map(([n, d, list]) => (
                <li key={n} className="py-8 md:px-8 md:first:pl-0 md:last:pr-0">
                  <h3 className="text-2xl">{n}</h3>
                  <p className="mt-1 text-mute">{d}</p>
                  <p className="mt-6 text-xl font-semibold text-wine">Price to be announced</p>
                  <ul className="mt-5 space-y-2">
                    {list.map((x) => (
                      <li key={x} className="flex gap-3">
                        <span aria-hidden="true" className="mt-[.55em] size-2 shrink-0 bg-coral" />
                        {x}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="bg-ink py-14 text-white">
        <div className="wrap flex flex-wrap items-start justify-between gap-10">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-white/70">
              Designs here are for planning. Ask a qualified professional before structural, electrical or plumbing
              work.
            </p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-16">
            <a href="#features" className="py-2 hover:text-coral">
              Features
            </a>
            <Link to="/login" className="py-2 hover:text-coral">
              Log in
            </Link>
            <a href="#gallery" className="py-2 hover:text-coral">
              Examples
            </a>
            <Link to="/register" className="py-2 hover:text-coral">
              Sign up
            </Link>
            <a href="#pricing" className="py-2 hover:text-coral">
              Pricing
            </a>
            <Link to="/credits" className="py-2 hover:text-coral">
              Credits
            </Link>
          </nav>
        </div>
      </footer>
    </>
  )
}
