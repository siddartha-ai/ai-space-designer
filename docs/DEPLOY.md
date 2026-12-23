# Putting it online

Everything runs on one Linux server in containers:

```
Visitors ─► web (Caddy: the website, https) ─► api (FastAPI) ─► db (PostgreSQL)
                                                                 └ backup: a copy every night
```

Only `web` can be reached from outside. All data, pictures included, is in the database.

## What you need

- A server with [Docker](https://docs.docker.com/engine/install/), 2 GB of memory and 20 GB of disk. With Blender: 8 GB of memory and as many processor cores as you can, because they decide how long a picture takes.
- A domain name whose A record points to the server, and ports 80 and 443 open.
- If you want them: a key for the AI, and an account at an email service.

## Start it

```
git clone https://github.com/siddartha-ai/ai-space-designer
cd ai-space-designer/deploy
cp .env.example .env
nano .env                       # SITE_URL and POSTGRES_PASSWORD at least
docker compose up -d --build --wait
```

Open your address. The certificate for https is made by itself, which can take a minute the first time.

To try it on your own computer, use `SITE_URL=http://localhost:8080` and `HTTP_PORT=8080`.

The settings are explained in [`.env.example`](../deploy/.env.example). After changing one, run `docker compose up -d --wait` again. Do not change `POSTGRES_PASSWORD` later: the database keeps the first one.

**Photo-real pictures by Blender:** set `API_KIND=api-with-renderer` and start again with `--build`. Without it, pictures are made in the visitor's browser.

## Look after it

| To do this | Run this in `deploy` |
|---|---|
| See how it is | `docker compose ps`, or open `/api/health` |
| Read the log | `docker compose logs -f api` |
| Install a new version | `sh backup-now.sh`, `git pull`, `docker compose up -d --build --wait` |
| Get security updates of the parts from others | `docker compose build --pull`, `docker compose pull db backup`, `docker compose up -d --wait` |
| Stop it (nothing is lost) | `docker compose down` |

`docker compose down --volumes` **deletes everything**.

The log has one line for each request, with the pattern of the address, the result and the time. It never holds emails, passwords, or the secret part of links. The one exception: without an email service, the link to choose a new password is written there. The logs are limited to 50 MB for each part.

A service such as UptimeRobot can watch `/api/health`. It answers 503 when the database is away.

## Backups

One is made every night at 03:00 UTC in `deploy/backups` and kept for 14 days (`BACKUP_DIR`, `BACKUP_DAYS`). Each is read once after it is written, to be sure that it can be. **Copy that folder to another place as well**: a backup on the same disk is lost with it. The files belong to root, because they hold everything, so copy them with `sudo`.

| To do this | Run this in `deploy` |
|---|---|
| Make one now | `sh backup-now.sh` |
| Put one back | `sh restore.sh backups/spaces-20261223-030000.dump` |

Restoring first reads the whole backup, then saves what is there now as `before-restore-…`, and only then replaces it. Those files are never removed by themselves.

To move to another server, make a backup, set the app up there, copy the file over and restore it.

## Check the setup

`npm run test:deploy` in the main folder builds everything from nothing beside whatever is running, goes through the app in a browser, makes a backup, loses the data, restores it, and cleans up. GitHub does the same for every pull request, with Blender.
