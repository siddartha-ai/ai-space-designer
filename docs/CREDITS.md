# Credits

Work by other people that is part of the website. The same list is shown to visitors at `/credits`
(`frontend/src/lib/credits.ts`). Keep both up to date: the CC BY 4.0 licence requires the credit.

| File in `frontend/public/models` | Source | Made by | Licence |
| --- | --- | --- | --- |
| `velvet-sofa.glb` | [GlamVelvetSofa](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlamVelvetSofa) | Eric Chadwick | CC BY 4.0 |
| `leather-sofa.glb` | [SheenWoodLeatherSofa](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenWoodLeatherSofa) | Fran Calvente (original, CC0 1.0), Eric Chadwick (improvements) | CC BY 4.0 |
| `pouf.glb` | [SpecularSilkPouf](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SpecularSilkPouf) | Eric Chadwick | CC BY 4.0 |
| `potted-plant.glb` | [DiffuseTransmissionPlant](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionPlant) | Rico Cilliers (original, CC0 1.0), Eric Chadwick (improvements) | CC BY 4.0 |
| `lounge-chair.glb` | [SheenChair](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenChair) | Eric Chadwick | CC0 1.0 |
| `flowers.glb` | [GlassVaseFlowers](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlassVaseFlowers) | Eric Chadwick (vase), Rico Cilliers (flowers) | CC0 1.0 |
| every other model | [free-apartment-props-cc0](https://github.com/Vuena/free-apartment-props-cc0) | Vuena | CC0 1.0 |

Changes: `scripts/models.mjs` reduced the triangles and picture sizes, left out some parts (labels, plant wings) and marked
the parts that take a chosen colour.

The light from the surroundings comes from [@pmndrs/assets](https://github.com/pmndrs/assets) (Poly Haven pictures, CC0 1.0).

Made for this project: the pictures in `frontend/public/materials` (drawn by `scripts/textures.py`) and all furniture built
in `frontend/src/engine/furniture.ts`.
