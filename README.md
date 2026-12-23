# AI Space Designer

Design rooms, homes, cafes and hotels in 3D at real size.

React, TypeScript, Vite, Tailwind and React Three Fiber in `frontend/`. FastAPI, SQLAlchemy and PostgreSQL in `backend/`.
What works today: [PROJECT_STATUS.md](PROJECT_STATUS.md). How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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
