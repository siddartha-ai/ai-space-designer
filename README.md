# AI Space Designer

[![Tests](https://github.com/siddartha-ai/ai-space-designer/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/siddartha-ai/ai-space-designer/actions)

**Design your home, cafe, hotel or office in 3D at real size, then see it as a realistic picture.**

Enter the size of a room, choose floors, walls and furniture, or type what you want, such as "I want marble tiles".

![An oak and marble bedroom with a view of the garden, rendered by the app](docs/images/oak-bedroom.webp)

<sub>A room made in the app and rendered with its Render button (Blender Cycles). It is not a photo.</sub>

## What it does

- **Plan at real size:** rooms, floors, walls, doors, windows and stairs, in metres, feet or inches. Work in 2D or 3D, or walk through.
- **Furnish:** 106 pieces of furniture, and finishes such as marble, oak, brick, terrazzo and tiles.
- **Ask in words:** "Make the walls beige and add curtains." Each change can be undone by itself.
- **Use a reference picture:** its colours, and with an AI key its materials and furniture, are tried in your room before you keep them.
- **Get ideas:** tips with reasons, ten styles, three designs side by side, and a check of doors, walking space and daylight.
- **Make realistic pictures:** choose the camera, time of day and quality, up to 3840 pixels wide.
- **Count and download:** quantities and a budget with your own prices; PDF plans and lists, CSV, pictures and a 3D file.
- **Work together:** share a link, invite people, edit at the same time, and go back in the history.

## Pictures

| | |
|---|---|
| ![The editor with the bedroom in 3D](docs/images/editor.webp) | ![The same bedroom as a 2D plan with sizes](docs/images/plan.webp) |
| The editor in 3D | The same room as a plan |
| ![Three designs beside the current one](docs/images/designs.webp) | ![The bedroom in the evening with the lamps on](docs/images/oak-bedroom-evening.webp) |
| Three designs to compare | The bedroom in the evening, rendered |
| ![A restaurant with a checkerboard floor](frontend/public/gallery/restaurant.webp) | ![A cafe with marble tables](frontend/public/gallery/cafe.webp) |
| A restaurant, rendered | A cafe, rendered |

## How far it is

The app works on your own computer, and 148 server tests, 119 website tests and 35 browser tests pass. These parts are **not tried for real yet**:

- the AI with a real key (the tests use a stand-in; without a key a simple mode is used)
- emails from a real email service
- running on a public server with its own domain
- how smoothly the 3D view runs on a real graphics card

The building check gives hints. It is not an approval by an architect or engineer. All details and limits: [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Built with

| Part | With |
|---|---|
| Website (`frontend/`) | React, TypeScript, Vite, Tailwind, Three.js with React Three Fiber, Zustand |
| Server (`backend/`) | Python, FastAPI, SQLAlchemy, PostgreSQL |
| Realistic pictures | Blender Cycles, or light tracing in the browser |
| AI | Claude, through the Anthropic API |
| Tests and hosting | Vitest, Pytest, Playwright, GitHub Actions, Docker, Caddy |

How it all fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it on your computer

Install [Node.js 22+](https://nodejs.org), [Python 3.11+](https://www.python.org/downloads/) and [Docker Desktop](https://www.docker.com/products/docker-desktop/) (start it once). Then, in this folder:

```
npm run setup
npm run dev
```

Open http://localhost:5173. Stop with Ctrl+C. After the first time, start Docker Desktop and run `npm run dev`; the database starts with Docker, or with `docker compose up -d db`.

Already have PostgreSQL? Put its address in `backend/.env` as `DATABASE_URL` before `npm run setup`, and Docker is not needed.

## Photo-real pictures

The Render button works right away: your browser follows the light on your graphics card. For the finest pictures, install Blender's renderer once (about 1 GB, needs [Python 3.13](https://www.python.org/downloads/)) and start the app again:

```
npm run setup:render
```

If your `python3` is another version, put `PYTHON=/path/to/python3.13` in front.

## The AI assistant

The Ask tab beside a design changes it from your own words. Without a key it runs in simple mode, which knows floors, walls, ceilings, light, furniture and a few styles. For full answers, make a key at https://platform.claude.com, put it in `backend/.env` as `ANTHROPIC_API_KEY`, and start the app again. The key stays on the server. Requests are billed to that account. The model (Claude Opus 5.6) needs an account that allows Anthropic to keep requests for 30 days.

The same key lets the Photos tab read pictures and the New project page design from a description. Without it, pictures give only their colours. The Ideas tab (tips, styles, three designs, a check of the building) works without a key; with one, the AI can add tips.

What is sent: the message, the last few messages, and a summary of the open design (sizes, finishes, furniture); for a picture, the picture itself without its hidden data. Your name, email address and the project title are not sent.

## Email

Only "Forgot your password?" sends email. Put the details of your email service in `backend/.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`) and start the app again. Without them the link appears in the window where the server runs.

## Put it online

One server with Docker is enough: [docs/DEPLOY.md](docs/DEPLOY.md) covers starting, updating, backups and restoring.

## Tests

```
cd frontend && npx playwright install chromium   # once
npm run test                                      # from the main folder
```

This runs the server, website and browser tests. They use a separate database, `spaces_test` (made for you by Docker, or set `TEST_DATABASE_URL`), and **clear it** each time.

## Useful commands

| Command | Does |
|---|---|
| `npm run test:deploy` | Tries the server setup from nothing, with a backup and a restore (needs Docker) |
| `npm run gallery` | Takes the website's example pictures again (needs `npm run dev`) |
| `node ../scripts/thumbs.mjs` in `frontend` | Takes the furniture photos again (needs `npm run dev`) |
| `npm run build:static` in `frontend` | Builds a version to click through with no server; work stays in that browser |
| `.venv/bin/alembic revision --autogenerate -m "..."` in `backend` | Records a database change |

## Problems

- **Port already in use:** close the other program using 5173, 8000 or 5432.
- **"The server cannot be reached":** check that Docker Desktop is running, then `docker compose up -d db`.

## Credits

Most furniture models come from [Amazon Berkeley Objects](https://amazon-berkeley-objects.s3.amazonaws.com/index.html) (CC BY 4.0). Every source is listed in [docs/CREDITS.md](docs/CREDITS.md). No licence has been chosen for the code yet.
