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

## Done: phase 3, the editor

| Prompt | State |
|---|---|
| 09 Editor layout | Rooms and furniture on the left, the design in the middle, properties on the right; undo, redo, saving by itself |
| 10 Editing objects | Add from a library with photos, search, drag in 2D or 3D, turn, resize, recolour, copy, lock, remove; keyboard shortcuts; snapping to walls |
| 11 Doors and windows | Single, double, sliding and glass doors; standard, sliding and floor-to-ceiling windows; size, place, frame colour, a bar across the glass |
| 12 Measuring | Tape in 2D and 3D, distances from the picked piece to the walls, metres, feet or inches |

## Done: photo-real pictures

Two ways of showing a room, kept apart on purpose:

| | Editor | Render button |
|---|---|---|
| Made by | three.js in the browser, many times a second | Blender Cycles on the server, or light tracing in the browser when the server has no Blender |
| Light | Real-time lights and shadows, a picture of surroundings, soft shading in corners. **An approximation** | Every ray is followed and bounces between surfaces: real indirect light, soft shadows, reflections, light through curtains and shades |
| For | Designing | The picture you show to others |

What was added:

| Part | State |
|---|---|
| Render panel | Preview, High and Ultra; four sizes up to 3840; four shapes; progress, stop, download; pictures are saved with the project |
| Cameras | As on screen, eye level, wide, straight on, close-up, isometric, from above, other corners, or turned by hand; lens, camera height, soft background |
| Light | Morning sun, golden hour, soft daylight, evening with lamps; warmer or cooler picture, colour of the lamps in kelvin, brightness, contrast |
| Furniture | 106 pieces. Most are models of real products (Amazon Berkeley Objects); beds with draped covers, pillows and throws, curtains and lamps are our own |
| Finishes | Oak panels, veined marble, linen, wool, wood grain, all with relief and roughness at real size; a finish of its own for each wall |
| Details | Skirting of any height and colour, beams, a hidden light around the ceiling, small ceiling lights, rounded edges, frames and bars |
| Outside the window | Trees, bushes, a lawn and a brick house as real 3D shapes in Cycles pictures |
| When something is missing | No Blender: the browser makes the picture. No 3D support or too little memory: a clear message. A texture that does not arrive: its plain colour. A model that does not arrive: a plain block of its size |
| Finished rooms | An oak and marble bedroom and a blue bedroom to start from |

## Done: phase 4, materials and lighting

| Prompt | State |
|---|---|
| 13 Material library | 69 named finishes in seven kinds (stone, tile, wood, paint and plaster, paper and cloth, brick and concrete, metal), shown as real samples, with search |
| 14 Applying materials | To floors, each wall or all walls, and ceilings: colour, roughness, reflection, tile or pattern size. Furniture that can be dyed: colour, roughness, reflection. Kept with the project |
| 15 Furniture library | 106 pieces with search and kinds (built in phase 3) |
| 16 Lighting | Lamps are placed like furniture: ceiling spot, track with spots, round light, light panel, LED strip, pendants, chandelier, wall, table and floor lamps. Each has on, off or automatic, brightness and colour temperature. Five times of day; strength and direction of the sun; light all around |

The pictures also got better: oak with richer grain, a marble slab with angular cracks, creased bedding, and a fuller garden.

### Limits of materials and lighting

- The covering of furniture cannot be swapped, for example cloth for leather. Only its colour and shine change.
- The live view shows at most 8 lamps at once (12 with Best quality), strongest first. Pictures from the Render button use up to 250.
- LED strips and panels are approximated by a point or a wide spot in the live view.
- Added reflection in the live view mirrors the general surroundings and lamps, not the room itself. The Render button mirrors the real room.

### Limits of the pictures

- Cycles without a graphics card takes minutes for a High picture, and much longer for Ultra. With a card that Blender supports it uses that; this was not tested here, because there was none.
- Pictures made by the browser are less fine than Cycles: a simpler garden behind the glass, less light through cloth, softer detail. Tested only with software rendering at a small size.
- The garden is the same everywhere. Real views need better free pictures than we could reach.
- Cloth is modelled beforehand; it does not fall differently when a bed is resized.
- Blender 5.3 as a Python module needs Python 3.13 and is not available for Intel Macs.
- Pictures wait in one line per server.

## Done: phase 5, designing in words

| Prompt | State |
|---|---|
| 17 AI service | Claude answers only with nine checked commands (finish, add, move, change, replace, remove, light, trim, resize). Unknown names, ids, sizes and extra fields are refused and sent back for correction |
| 18 Chat panel | The Ask tab: conversation, suggestions, what is selected, waiting and stop, clear errors, ideas for what to do next |
| 19 Words to changes | Several changes from one message, shown as a list. Removing, replacing and resizing ask first. Unclear requests get a question back |
| 20 Undo | One message is one undo step; each change in it can also be switched off and on again |

### Limits of the assistant

- **Never tried with the real AI**, because there is no key here. Tests use a stand-in that answers like Claude, so the quality of real answers is unknown.
- Without a key it runs in simple mode: a fixed set of words in English, no real understanding.
- A single change can be switched off only until the design is changed in another way. Normal undo always works.
- The last 30 requests of a conversation are shown again on the next visit. Taking back single changes of an old answer is not possible then; the history is.
- It cannot add rooms, doors or windows to a design that exists.

## Done: phase 6, reference pictures and whole designs

| Prompt | State |
|---|---|
| 21 Pictures | The Photos tab: add or drop JPEG, PNG or WebP up to 15 MB, progress, stop, a gallery for each project, remove. The server checks what is really in the file, draws it again without hidden data (such as the place it was taken) and shows it only to people in the project |
| 22 Reading a picture | Style, colours, floor, walls, ceiling, light and furniture as checked data. Each finding is marked Clear, Likely or Guess, with a list of what cannot be seen |
| 23 Using it | Choose floor, walls, ceiling, light or furniture, piece by piece. It is tried out in the real room at its real size, with before and after and other layouts, and saved only after "Keep it". The picture itself is never pasted in. One step in undo |
| 24 A design from a description | "Describe it" on the New project page: size, finishes, windows, light and furniture from one sentence, shown in 3D before the project is made. What was not said and had to be chosen is listed. Everything stays editable |

### Limits

- **Reading pictures and designing with the real AI were never tried**, because there is no key here. Tests use a stand-in.
- Without a key a picture gives only its colours, and all findings are marked as guesses. Descriptions are read with a fixed list of English words.
- The nearest finish and piece of furniture from our library is used, never an exact copy. Pieces we have nothing like are named and left out.
- Several rooms are made by dividing the floor evenly. Walls can be moved afterwards.
- Furniture is placed by rules (clear doors, nothing overlapping, walking space). These are not building or fire rules.
- Pictures are kept in the database, at most 1600 px on the long side and 40 for each project.

## Done: phase 7, pictures and walking through

| Prompt | State |
|---|---|
| 25 Rendering | Most of it was done with the photo-real pictures. New here: Draft, Balanced and High quality set size and quality with one press |
| 26 Visualisation | Done with the photo-real pictures: the picture is made from the design itself, so layout, furniture and camera are exactly the same. Each picture says that it is not a drawing to build from |
| 27 Walk | A Walk view at eye level: W A S D or arrow keys, Shift to go faster, drag or a captured mouse to look, arrows on the screen for phones. Walls, inside walls and furniture stop you; open doors and stairs let you through. Pick any room to start there. "Back to editing" opens the room you are in |

### Limits

- Doors to the outside stay shut, and there is nothing to visit outside.
- A person is a circle 44 cm wide. This does not check whether a space is wide enough for a wheelchair or meets a rule.
- Curtains give way. Low things such as rugs are walked over.
- Walking was tried only with software drawing, which is slow. How smooth it is on a real graphics card is not known.

## Done: phase 8, quantities, budget and downloads

| Prompt | State |
|---|---|
| 28 Quantities | The Budget window: floor, wall and ceiling areas, tiles, paint, wallpaper, skirting, doors and windows. Wastage, coats, coverage and roll size can be changed; every quantity can be typed over |
| 29 Budget | Furniture and lighting with sizes and counts, own prices, extra costs, totals by category, a limit. **No prices are made up: they all start empty**, and the total says how many are missing |
| 30 Downloads | Floor plan to scale on A4 with sizes, project summary, material list and furniture list as PDF; the budget as CSV; the view as PNG up to 4K; finished renders as JPG; the whole building as GLB; the design as JSON |

### Limits

- Quantities are approximate. Grout, glue, fittings, pattern matching and how tiles are cut in corners are not counted.
- Currency is only a label. Nothing is converted and no shop is connected.
- In PDFs, letters outside Western European alphabets are small pictures, so they cannot be searched or copied.
- A design file (JSON) cannot be opened in the app again yet.
- In the preview inside Claude the 3D file comes in a zip file, because Claude does not save GLB files directly.

## Done: phase 9, accounts, saving and sharing

| Prompt | State |
|---|---|
| 31 Accounts | On top of register, log in and log out: a link by email to choose a new password (once, for one hour), an account page to change name and password or close the account. A new password logs out every other device. Every route checks what a person may do in a project |
| 32 Saving | Saves by itself as before. New: changes that cannot reach the server are kept in the browser and come back on the next visit; a history that keeps the design about every 10 minutes of work (the newest 40) and before every "Use this version"; requests to the assistant are kept |
| 33 Sharing | A read-only link that needs no account, with walking and "Make my own copy"; invitations to look or to edit, for one person each; changing roles, removing people, leaving; "Shared with you" on the dashboard; copying a project |
| 33 At the same time | People see who else is there and get each other's changes within seconds. Every save says which version it was made from, so nobody writes over changes they have not seen: the two are put together piece by piece. If both changed the same thing, the one who saves last keeps theirs and is told. If two buildings cannot be put together, that person chooses, and the other version stays in the history |

### Limits

- **Email was tried only with a stand-in for a mail server.** It needs an account at an email service (`SMTP_...` in `backend/.env`). Without one, the reset link is written to the server's log.
- Email addresses are not checked when somebody registers, and cannot be changed yet.
- Invitations are links that you send yourself. Whoever opens one first can use it.
- Changes of other people arrive every 3 seconds or so, not with every movement of the mouse.
- The history belongs to the design. Prices and pictures are not in it.
- The preview inside Claude has no server, so sharing and accounts are explained there but do not work.

## Done: phase 10, testing, security and hosting

| Prompt | State |
|---|---|
| 34 Testing | One browser test goes the whole way: sign up, a room of a given size, furniture, floor, own picture, a change in words, log out and in again, plan and 3D file. It runs against the development app and against the server containers |
| 35 Speed | Pages without a 3D view load half as much program code as before (340 KB instead of 729 KB, 112 KB over the wire). Lists ask the database a fixed number of questions, however long they are |
| 35 Security | Found and fixed: a stranger could make the server read an 80 MB file before being turned away; limits on logins were counted separately in each server process; nothing limited new accounts, how much one person keeps, or what the AI may cost in a day; deleted projects were never really removed. New: strict rules on what pages may load, logs without secrets, https-only cookies as soon as the site is on https. No known faults in the packages used (npm audit and pip-audit, 23 December 2026) and no secrets in the history |
| 36 Hosting | Containers for the website, API and database, with or without Blender; https by itself; a backup every night, and restoring; health check; instructions in `docs/DEPLOY.md`. `npm run test:deploy` tries all of it from nothing |

### Limits of running it

- **It has never run on a real server with a real domain name.** The certificate was tried only with Caddy's own for `localhost`.
- A test with 40 people at once, each saving a design with 300 pieces, had no errors and a typical answer in under 0.2 seconds, on 4 processor cores. Larger crowds were not tried. One server only.
- Nobody from outside has looked at the security. Before many people use it, that is worth paying for.
- Email addresses are not confirmed, so somebody can sign up with an address that is not theirs.
- Blender opens files that people send. It runs without root rights and without the database's address, but in the same container as the API.
- Backups stay on the same server until somebody copies them elsewhere, and are not encrypted.
- Most component behaviour is tested through the browser and not with separate component tests.

## Done: advanced design help

The Ideas tab in the editor, prompts 37 to 40.

| Prompt | State |
|---|---|
| 37 Recommendations | Tips on furniture placement, light, colours, materials, use of space, walking space and style, each with its reason. Every tip can be seen in the room first, accepted, or turned down by itself, and turned-down tips can be brought back. The tips come from rules in the browser; with an AI key the AI can add more |
| 38 Styles | Minimalist, modern luxury, Scandinavian, industrial, contemporary, traditional Indian, Japandi, Mediterranean, rustic and Art Deco. Sizes, walls, doors and windows stay. Furniture is swapped only where the new piece fits, and locked pieces are left alone. The style is shown as a try-out and saved only when kept |
| 39 Alternatives | Three designs beside the one of today, each with its own arrangement, materials, light, explanation and cost. The cost uses only prices the person filled in. Nothing is changed until one is kept, and the old design stays in the history |
| 40 Building check | How rooms connect, ways through, doors and windows, space around furniture, daylight, fresh air and use of space. Problems are explained, some with a button that adds a door or window. The page says that these are hints and not an approval, and where to ask a professional |

### Limits of the design help

- **The AI tips have never been tried with the real AI,** because there is no key yet. Tests use a stand-in.
- Tips, styles, designs and the check follow fixed rules of thumb. They do not know local building rules, structure, wiring or plumbing.
- Styles use the finishes and furniture in our catalogue, so not every style has its own pieces.
- Turned-down tips are remembered in one browser, not in the account.

## Checked

- 148 server tests, 119 website tests and 35 browser tests pass; one browser test is skipped, because it needs the server containers (the browser tests cover all phases). Type check, lint and formatting pass.
- Downloads were opened again: PDFs with pdf-lib and looked at as pictures, also with a Hindi name and ₹; the GLB of a two-floor house in Blender, at its right size.
- The browser test of the Render panel uses a stand-in for Blender. Real Cycles pictures were made separately, through the app's own server: the oak room at 1920x1080 High (about 9 minutes on 4 processor cores), the blue room at 1920x1080 High (about 6 minutes) and at 1500x1500 High (under 2 minutes).
- The six pictures on the front page are Cycles renders of rooms made with this app.
- Compared with the oak and marble target picture, ours still falls short: the garden and house look computer-made, the bedding has less detail than real linen, the flowers are small, and the room has fewer small things in it.
- Pages looked at on a wide screen and a phone size

## Limits today

- Walls are straight. Rooms have flat ceilings and there are no roofs.
- Stairs are drawn with simple rules and are not a check against building rules.
- Lists show up to 100 items; search finds the rest.
- Prices are not decided; the pricing section says so.
- Ready to be put on a server, but not on one yet.
- Designs with more than 30 pieces of furniture in view are drawn with simpler shapes from outside, to stay smooth. Pictures keep full detail.
- 3D speed was checked only with software rendering, not on a real graphics card.

## Next

All 40 prompts have been built. What is left needs an account or a decision from the owner: an API key for the AI, a server with a domain name, and an email service. After that, the AI and the hosting must be tried for real.
