# Project status

Updated 23 December 2026. Follows the 40-prompt plan, one phase at a time.

## Done: phase 1, foundation

| Prompt | State |
|---|---|
| 01 Architecture | `docs/ARCHITECTURE.md` |
| 02 Setup | Both services, database, migrations, health check, scripts, tests |
| 03 Website | Landing page with a live 3D room, examples, how it works, pricing placeholder, log in, sign up |
| 04 Dashboard | Create, search, filter, sort, rename, delete with undo, saved designs, dates, empty state; all stored in PostgreSQL |

Brought forward from later phases because the dashboard needs them: real accounts (register, log in, log out) from prompt 31, and a simple project page that shows one furnished room in 3D where the floor, walls and light can be changed.

## Checked

- 21 server tests, 16 website tests, 5 browser tests of the whole app
- Pages looked at on a wide screen and a phone size

## Limits today

- Room size, furniture and layout cannot be edited yet (phases 2 and 3). New projects start from a fixed layout.
- Windows and doors are drawn on the wall, not cut into it (prompt 11).
- No AI features yet (phases 5 and 6). The website lists them as being built.
- No password reset or profile page (prompt 31).
- Two browser tabs editing one project: the last save wins (prompts 32, 33).
- Lists show up to 100 items; search finds the rest.
- Prices are not decided; the pricing section says so.
- Runs on your own computer only; hosting is phase 10. Not checked for production use.
- 3D speed was checked only with software rendering, not on a real graphics card.

## Next: phase 2

Prompts 05 to 08: project wizard, rooms at any size, 2D floor plan, several rooms and floors.
