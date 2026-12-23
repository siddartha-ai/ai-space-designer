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

## Done: phase 2, rooms and buildings

| Prompt | State |
|---|---|
| 05 Project setup | Four steps: kind, name and units, size with rooms and floors, check and create. Live plan beside it. Details can be changed later |
| 06 Real room in 3D | Built from the entered size: floor, walls, ceiling, light, shadows, orbit, zoom, pan, camera reset, view from inside |
| 07 Floor plan editor | Draw rooms, hallways and inside walls; move walls, corners, doors, windows and stairs; typed lengths; snapping to a grid and to other rooms; 2D and 3D show the same design |
| 08 Buildings | Several rooms and floors, stairs, hallways, doors between rooms. Rooms can be added, renamed, duplicated, turned, moved and removed; floors added, copied, renamed and removed |

Also here, ahead of their phases: undo and redo, saving by itself, doors and windows that are real holes in the wall, opening a saved version and going back to it.

## Done: a realistic look

Brought forward because it matters most to the person this is for. Covers most of prompt 13 and part of 14, 15, 16 and 25.

| Part | State |
|---|---|
| Finishes | 23 picture sets with colour, relief and roughness, drawn by `scripts/textures.py`, used for floors, walls and furniture |
| Furniture | 20 real models with checked licences (`docs/CREDITS.md`, shown at `/credits`), the rest built in code with the same finishes |
| Light | Light from real surroundings, sun through the windows only, warm lamps in the evening |
| Picture quality | Fast, Balanced (soft shading in corners) and Best (finer shadows, also from lamps); kept per computer |

## Checked

- 33 server tests, 34 website tests (including about 270 generated buildings), 9 browser tests of the whole app
- Pages looked at on a wide screen and a phone size

## Limits today

- Furniture is placed for you and can be removed, but not moved or added yet (phase 3).
- Walls are straight. Rooms have flat ceilings and there are no roofs.
- Stairs are drawn with simple rules and are not a check against building rules.
- No AI features yet (phases 5 and 6). The website lists them as being built.
- No password reset or profile page (prompt 31).
- Two browser tabs editing one project: the last save wins (prompts 32, 33).
- Lists show up to 100 items; search finds the rest.
- Prices are not decided; the pricing section says so.
- Runs on your own computer only; hosting is phase 10. Not checked for production use.
- 3D speed was checked only with software rendering, not on a real graphics card.

## Next

The editor of phase 3: add, move, turn, resize and copy furniture; more doors and windows; measuring. Then the rest of phase 4.
