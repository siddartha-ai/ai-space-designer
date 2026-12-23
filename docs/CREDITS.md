# Credits

Work by other people that is part of the website. The same list is shown to visitors at `/credits`
(`frontend/src/lib/credits.ts`). Keep both up to date: the CC BY 4.0 licence requires the credit.

| File in `frontend/public/models` | Source | Made by | Licence |
| --- | --- | --- | --- |
| `potted-plant.glb` | [DiffuseTransmissionPlant](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionPlant) | Rico Cilliers (original, CC0 1.0), Eric Chadwick (improvements) | CC BY 4.0 |
| `flowers.glb` | [GlassVaseFlowers](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlassVaseFlowers) | Eric Chadwick (vase), Rico Cilliers (flowers) | CC0 1.0 |
| every other model | [free-apartment-props-cc0](https://github.com/Vuena/free-apartment-props-cc0) | Vuena | CC0 1.0 |

Changes: `scripts/models.mjs` reduced the triangles and picture sizes, left out some parts (labels, plant wings) and marked
the parts that take a chosen colour.

## Furniture from Amazon Berkeley Objects

The models in `frontend/public/products` that are not marked `"own": true` in `frontend/src/engine/products.json` come from
[Amazon Berkeley Objects](https://amazon-berkeley-objects.s3.amazonaws.com/index.html), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `products.json` has the item each one was made from.

- Data, including the 3D models: Amazon.com
- Dataset: Matthieu Guillaumin, Thomas Dideriksen, Kenan Deng, Himanshu Arora (Amazon.com), Jasmine Collins and Jitendra
  Malik (UC Berkeley)
- Changes: `scripts/products.mjs` reduced the triangles and picture sizes and marked the cloth that takes a chosen colour.
  The names shown in the app are ours. Amazon does not endorse this website.

## Everything else

The light from the surroundings comes from [@pmndrs/assets](https://github.com/pmndrs/assets) (Poly Haven pictures, CC0 1.0).

Made for this project: the pictures in `frontend/public/materials` (drawn by `scripts/textures.py`), the furniture marked
`"own": true` (built by `scripts/models/make.py`), what is built in `frontend/src/engine/furniture.ts`, and the garden and house
outside the windows of rendered pictures (`backend/render/garden.py`).

Rendered pictures are made with [Blender](https://www.blender.org) (GPL-3.0) as a separate program. It is installed apart
from the app and is not part of this repository. Pictures made with it belong to whoever makes them.
