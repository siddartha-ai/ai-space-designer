# Architecture

AI Space Designer lets people design rooms, homes, cafes, hotels, restaurants, offices and whole buildings in 3D. The design is always an editable 3D scene. Generated pictures, when they arrive, are only views of that scene.

## Overview

```
Browser                                     Server
React + Zustand ── /api (JSON, cookie) ──►  FastAPI ──► PostgreSQL
  ├ 3D view (React Three Fiber)               ├ auth, projects, designs
  ├ 2D plan (SVG)                             ├ AI service (phase 5) ──► AI provider
  └ both draw the same scene document         └ pictures (in the database)
```

The browser never talks to an AI provider or the database directly. Keys stay on the server.

## The scene document

One JSON document describes a design. The 3D view, plan, quantities, exports and AI commands all read it, so they cannot disagree. It is defined in `backend/app/schemas/scene.py` and mirrored in `frontend/src/engine/scene.ts`.

- `levels[]`: floors, lowest first
- `rooms[]`: id, name, use, level, position, height, finishes, and `points`: the inside corners, clockwise. Wall *i* runs from corner *i* to the next.
- `partitions[]`: walls inside a room
- `openings[]`: doors, windows and passages. Each belongs to one wall and cuts a real hole. When two rooms stand back to back (0.15 m apart), the hole goes through both walls.
- `stairs[]`: shape, place and width. The number of steps follows from the floor height, and the floor above gets a hole.
- `objects[]`: id, kind, room, position in the room, rotation, colour
- `lighting`: time of day, strength of the sun and the sky, and where the sun stands when a person chose it
- `objects[].lamp`: whether a lamp is on, its brightness and colour temperature
- A surface and a piece of furniture can have `rough` and `polish`; a surface also `scale`
- Lengths are always metres and angles degrees. `units` only affects what people see.
- `version` allows old designs to be upgraded when the format changes. Version 1 (one box per room) is upgraded when it is read.

- `rooms[].own_walls`: finishes of single walls. `rooms[].trim`: skirting, beam, hidden ceiling light, small ceiling lights.
- `objects[].scale` and `locked`


**Why one JSONB column and not a table per object?** A scene is loaded and saved whole, and undo, versions and AI previews all need whole copies. Pydantic checks every scene strictly before it is stored. Anything we search by (name, category, dates, owner) is a real column.

## Editing

`engine/geometry.ts` answers questions about a scene (shared walls, holes, stairs, what overlaps). `engine/plan.ts` holds every change as a plain function from one scene to the next, so the 2D plan, the panels and later the AI use the same code, and tests need no browser. `stores/editor.ts` keeps the undo history and saves 0.6 seconds after the last change, one save at a time (see "How people work together"). `engine/starters.ts` divides and furnishes new buildings.

## Database

| Table | Holds |
|---|---|
| `users` | email (unique, lower case), name, Argon2 password hash |
| `sessions` | SHA-256 of the login token, user, expiry |
| `projects` | owner, name, category, scene, dates, `deleted_at` |
| `projects.budget` | prices, own quantities and assumptions that somebody typed in. Quantities are worked out from the scene and never stored |
| `projects.revision`, `projects.link` | goes up with every saved scene; the secret part of the read-only link |
| `members`, `invites` | who may view or edit a project of somebody else; unused invitation links |
| `presence` | when somebody last had a project open |
| `versions` | how a project looked before, kept by itself, the newest 40 |
| `talks` | requests to the assistant and what they changed |
| `attempts` | tries at things that are limited, as hashes, until they no longer count |
| `password_resets` | SHA-256 of the token in the email, user, expiry |
| `designs` | a named copy of a project's scene |
| `renders` | pictures of a project: settings, state, progress and the finished file. Also the queue |

Alembic manages every change.

## API

All under `/api`; live guide at `/api/docs`.

| Path | Methods |
|---|---|
| `/health` | GET |
| `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me` | POST, POST, POST, GET |
| `/auth/forgot`, `/auth/reset`, `/auth/password`, `/auth/close` | POST: ask for a link, use it, change the password, remove the account |
| `/auth/me` | also PATCH: the name |
| `/projects` | GET (search, own or shared, category, sort, pages), POST |
| `/projects/{id}` | GET, PATCH, DELETE |
| `/projects/{id}/restore`, `/projects/{id}/designs` | POST |
| `/projects/{id}/budget` | GET, PUT |
| `/projects/{id}/sync` | GET: who else is here, and the project if it is newer than `revision` |
| `/projects/{id}/copy`, `/projects/{id}/versions`, `/projects/{id}/talks` | POST; GET (and `/{version}`); GET, POST |
| `/projects/{id}/sharing`, `.../sharing/link`, `.../invites`, `.../members/{user}` | GET; PUT, DELETE; POST, DELETE; PATCH, DELETE |
| `/shared/{link}`, `/shared/{link}/copy` | GET without an account; POST |
| `/invites/{key}` | GET, POST: accept |
| `/renders/engine` | GET: whether the server can render |
| `/projects/{id}/renders` | GET, POST |
| `/renders/{id}` | GET, DELETE |
| `/renders/{id}/model`, `/renders/{id}/picture`, `/renders/{id}/cancel` | PUT; GET and PUT; POST |
| `/assistant` | GET: whether the AI is set up |
| `/projects/{id}/assistant` | POST: a request in words, answered with commands |
| `/projects/{id}/assistant/tips` | POST: tips for one room, each with commands |
| `/assistant/plan` | POST: a whole design from a description |
| `/projects/{id}/references` | GET, POST (the picture is the body) |
| `/references/{id}`, `/references/{id}/picture`, `/references/{id}/reading` | DELETE; GET; POST: read it |
| `/designs` | GET |
| `/designs/{id}` | GET, DELETE |

Errors are always `{"detail": "...", "fields": {...}}` with a message fit to show.

## Materials and assets

Finishes are pictures drawn by `scripts/textures.py` at real scale, so a 60 cm tile covers 60 cm. Furniture comes from Amazon Berkeley Objects (`scripts/products.mjs`), from our own Blender scripts (`scripts/models/make.py`) and from code (`engine/furniture.ts`). `docs/CREDITS.md` records every source.

## AI (phases 5 and 6)

1. The browser sends the request, the last few messages, the scene and what is selected.
2. The server gives the AI (`app/services/assistant.py`) a scene summary, the catalogue of finishes and furniture, and nine commands: `finish`, `add`, `move`, `change`, `replace`, `remove`, `light`, `trim`, `resize`. Instructions are in `app/assistant/instructions.md`; `catalog.json` is generated from the website's own lists by `npx vitest run -u src/engine/commands.test.ts`, and that test fails when it is out of date.
3. The answer must match strict Pydantic schemas. Unknown commands, ids or materials are rejected. Nothing the AI writes is run as code or sent to the database. When an answer is wrong the AI is told why, at most twice.
4. The browser checks the commands again (`engine/commands.ts`) and carries them out through the same functions as manual changes. Removing, replacing or resizing waits for a yes.
5. One message is one step in undo. The chat also keeps the design from before it and the list of commands, so a single change can be taken back: the others are carried out again without it. That is offered only while nothing else has changed since.

Without a key, or when the AI cannot be reached, `engine/reader.ts` reads simple requests in the browser and produces the same commands. The website-only preview asks Claude through the page it is shown on.

Text in a request or a picture is treated as data and cannot widen the list of commands.

Reference pictures: `services/pictures.py` decodes the file (JPEG, PNG or WebP, whatever its name says), limits its size, and draws it again without metadata; only that copy is stored. `look.md` asks the AI for a `Reading`: finishes and furniture from our catalogue, each with `sure`, `likely` or `guess`. `engine/reading.ts` checks it again and turns the chosen parts into the same commands as the chat, then `engine/arrange.ts` places the furniture for the size, doors and windows of the real room. The editor shows the result as a change in progress, which is saved only when it is kept.

Whole designs: `design.md` asks for a `Plan` (size, rooms, finishes, windows, furniture as a wish list, and what was assumed). The AI gives no coordinates; `engine/brief.ts` builds the rooms and `engine/arrange.ts` places everything, so nothing can overlap or block a door. Without a key `readBrief` makes the plan from known words, and `readColours` reads a picture's colours only.

## Design help (the Ideas tab)

- `engine/advice.ts` makes tips for a room. Each holds the same commands as the chat. `advice.md` asks the AI for more; the server and the browser check each tip by itself, so one bad tip does not lose the others.
- `engine/styles.ts` holds the ten styles and `restyle`, which swaps a piece only for one with the same role (`engine/use.ts`) that fits.
- `engine/proposals.ts` makes three designs from different styles, light and arrangements.
- `engine/building.ts` checks connections, ways through, doors, windows, light and air. It is not a check against building rules, and says so.
- `components/Trial.tsx` shows any of them as a try-out: open changes are saved first, and the try-out is saved only when it is kept.

## Security

- Argon2 passwords; random session tokens in `HttpOnly`, `SameSite=Lax` cookies, stored only as hashes, so logging out ends them.
- Requests that change data are refused when they come from another site's `Origin`.
- Every route that touches a project goes through `reach` in `api/access.py`, which knows three needs: view, edit and own. A project that is not shared with somebody answers 404, a shared one 403 for what they may not do. A test tries every kind of person on every kind of route.
- The read-only link gives the name, the scene and the owner's name, never prices, pictures or addresses.
- Asking for a new password always gets the same answer, so nobody learns who has an account. The token stands after the `#`, so browsers do not send it to servers or other sites.
- Strict input schemas with size limits; database access only through SQLAlchemy.
- Tries are counted in the `attempts` table, so all server processes count together: logging in, new accounts, password links, and requests to the AI (per person in ten minutes and a day, and for everybody in a day, because each costs money). Only hashes of the email and address are stored.
- A file is read only after the login was checked. Passwords are hashed four at a time in each process, because each takes 64 MB for a moment.
- One person keeps at most 300 projects and 2 GB of pictures. Queries stop after 30 seconds.
- `deploy/Caddyfile` sends a Content-Security-Policy that allows no scripts from elsewhere, and no page of another site may frame the app. The browser tests run against it.
- The login cookie is https-only as soon as the site's address is https.
- The log holds patterns of addresses, never the secret part of links, searches or emails.
- The containers run without root rights where the image allows it, with a read-only file system, and the database cannot be reached from outside.

What the AI could be talked into: text in a request, a design's names or a picture may contain instructions. The worst that can come of it is a wrong list of the nine commands, checked twice, shown to the person, and undone with one press. The AI has no tools, no secrets in its instructions and no way to other projects. It can still be talked into odd replies, which are shown as plain text.

What remains: see "Limits of running it" in `PROJECT_STATUS.md`.

## Main decisions

- **Cookies rather than tokens in browser storage:** scripts on the page cannot read them.
- **React Three Fiber drawing on demand:** a still room uses almost no power.
- **3D code loads separately,** so forms and lists open without it. `engine/paint.ts` colours finishes without three.js for that reason, and a browser test watches the size.
- **Deleting hides a project** so it can be undone. After 30 days it is really gone (`services/tidy.py`, which runs when somebody logs in). Closing the account removes everything for good.

## Phases

The order follows the 40-prompt plan; see `PROJECT_STATUS.md` for progress.

## Running on a server

See `docs/DEPLOY.md`. `backend/Dockerfile` makes the API with or without Blender, `frontend/Dockerfile` the website inside Caddy, and `deploy/compose.yml` puts them together with PostgreSQL and a nightly backup. `backend/requirements.lock` fixes the exact version of every Python package, with its checksum; make it again with the command in its first lines after changing `pyproject.toml`. The API runs as several processes that share the database and the render queue; a database lock makes sure that only one picture is rendered at a time.

## How people work together

A scene can only be saved with the `revision` it was made from. If the server has a newer one it answers 409, and `stores/editor.ts` fetches it and calls `takeOver` in `engine/merge.ts`: a three-way merge by id and field between what both started from, my scene and theirs. Fields that belong together, such as x and z, are taken as one. Things nobody else touched can be removed; something the other person worked on stays. The same merge goes into every undo step, so Undo takes back only one's own work. When floors were removed on one side and rooms changed on the other, there is no safe answer and the person chooses. Prices have a revision and a merge of their own.

Open projects ask `/sync` every 10 seconds, or 3 when somebody else is there. This needs no extra service; websockets would only be worth it for showing each movement live.

`lib/unsaved.ts` keeps changes in the browser when a save fails or the page closes, together with the scene they were made from, so they go through the same merge on the next visit. Logging out removes them.

## How the 3D picture is made

- `engine/textures.ts` turns a finish into a material from the pictures in `public/materials`. Materials are shared, and the view redraws when a picture arrives.
- `engine/models.ts` loads furniture models from `public/models`; `engine/furniture.ts` builds the other pieces.
- `engine/library.ts` lists the named finishes. `engine/lamps.ts` knows where the bulbs of every lamp are; the live view, Cycles and the browser's light tracer all read it.
- `engine/Look.tsx` holds the light and the soft shading. three.js has no ready-made pass that works with this version, so the shading is a small one of our own.
- `engine/quality.ts` picks the quality. Computers without a graphics card start on Fast.

## How walking works

`engine/walk.ts` turns the design into lines that stop a person (walls with their doors cut out, inside walls, furniture outlines) and grounds with a height (floors with their stair holes, stairs). It has no 3D code, so tests can walk through whole buildings; one checks that every room of a generated home, hotel and office can be reached. `engine/Walker.tsx` reads the keys and moves the camera.

## How quantities and downloads work

- `engine/quantities.ts` measures the scene: areas without doors, windows and stair holes, then tiles, litres, rolls and pieces with wastage. Each line has a key made of its finish or its kind and size, so a price finds its line again after a change. Prices are kept per metric unit.
- `lib/pdf.tsx` draws PDFs in the browser with pdf-lib. The plan uses the same React shapes as the plan on screen (`PlanParts.tsx`), walked and written as lines, so both always agree. Letters that PDF fonts do not have, such as ₹ or Hindi, are drawn as small pictures.
- `components/ExportPanel.tsx` has a 3D view of its own. For the 3D file it shows every floor with all walls, waits until all models and pictures have arrived (`settled` in `textures.ts`), and writes a GLB.

## How a rendered picture is made

```
Render panel ─► shoot.ts: camera, sun, lamps, windows ─┬─► POST /projects/{id}/renders   settings
                exportScene.ts: the view as one GLB   ─┼─► PUT /renders/{id}/model        3D file
                                                       │      └ queue ─► render/picture.py (Blender Cycles) ─► picture
                                                       └─► trace.ts + clean.ts in the browser ─► PUT /renders/{id}/picture
```

- The editor's own 3D view is exported, so a picture always shows the design as it is.
- `engine/shoot.ts` is the only place that decides on light and cameras. Both renderers read the same setup.
- `backend/render/picture.py` runs as a separate program with its own Python environment (`npm run setup:render`). Blender is GPL-3.0: the app does not import it, link to it or ship it. The two sides only share a JSON file, a GLB file and a picture.
- `services/renders.py` keeps the queue in PostgreSQL, one picture at a time, with a time limit and a heartbeat. A GLB with links in it is refused, because Blender would open them on the server.
- `engine/trace.ts` follows light on the visitor's graphics card with three-gpu-pathtracer 0.0.28, the last version for WebGL. `engine/clean.ts` removes the grain: it smooths light along surfaces, guided by their exact colour and direction.
- Exposure is measured from the picture itself, like a camera does, and the white balance belongs to the chosen light.
