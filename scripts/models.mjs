// Prepares downloaded furniture models for the website: small textures, fewer triangles, packed files.
// Usage: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//        node scripts/models.mjs <folder with the downloads>
// Where each model comes from and its licence: docs/CREDITS.md
import path from "node:path";
import { mkdirSync, statSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  flatten,
  join,
  meshopt,
  prune,
  simplify,
  textureCompress,
  unpartition,
  weld,
} from "@gltf-transform/functions";
import {
  MeshoptDecoder,
  MeshoptEncoder,
  MeshoptSimplifier,
} from "meshoptimizer";
import sharp from "sharp";

const from = process.argv[2],
  to = path.join(import.meta.dirname, "..", "frontend", "public", "models");
mkdirSync(to, { recursive: true });
// name here: [file, share of triangles to keep, texture size, materials that take the chosen colour, materials to leave out]
const MODELS = {
  "velvet-sofa": ["GlamVelvetSofa", 1, 512, /fabric/, null],
  "leather-sofa": ["SheenWoodLeatherSofa", 0.4, 1024, null, null],
  "lounge-chair": ["SheenChair", 0.35, 512, /fabric/, /label/],
  "potted-plant": ["DiffuseTransmissionPlant", 0.3, 1024, null, /wings/],
  flowers: ["GlassVaseFlowers", 0.6, 512, null, null],
  pouf: ["SpecularSilkPouf", 0.15, 512, /silk/, null],
  chair: ["ap_dining_chair", 1, 512, /Fabric/, null],
  "coffee-table": ["ap_coffee_table", 1, 512, /Wood/, null],
  nightstand: ["ap_nightstand", 1, 512, /Wood/, null],
  "side-table": ["ap_side_table", 1, 512, null, null],
  "floor-lamp": ["ap_floor_lamp", 1, 256, null, null],
  "table-lamp": ["ap_table_lamp", 1, 256, /Ceramic/, null],
  pillow: ["ap_pillow_square", 1, 256, /Fabric/, null],
  basket: ["ap_basket", 1, 512, null, null],
  books: ["ap_book_stack", 1, 512, null, null],
  mug: ["ap_mug", 1, 256, /Ceramic/, null],
  vase: ["ap_vase", 1, 256, /Ceramic/, null],
  cactus: ["ap_plant_cactus", 1, 256, null, null],
  "small-plant": ["ap_plant_small", 1, 256, null, null],
  kettle: ["ap_kettle", 1, 256, null, null],
};
await Promise.all([
  MeshoptDecoder.ready,
  MeshoptEncoder.ready,
  MeshoptSimplifier.ready,
]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.decoder": MeshoptDecoder,
    "meshopt.encoder": MeshoptEncoder,
  });
for (const [name, [file, keep, size, tint, drop]] of Object.entries(MODELS)) {
  const doc = await io.read(path.join(from, file + ".glb")),
    root = doc.getRoot();
  root.listAnimations().forEach((a) => a.dispose());
  root
    .listExtensionsUsed()
    .filter((e) =>
      /variants|lights|xmp|diffuse_transmission|transmission|volume$/.test(
        e.extensionName,
      ),
    )
    .forEach((e) => e.dispose());
  for (const mesh of root.listMeshes())
    for (const p of mesh.listPrimitives())
      if (drop?.test(p.getMaterial()?.getName() ?? "")) p.dispose();
  for (const m of root.listMaterials())
    if (tint?.test(m.getName())) m.setName("tint");
  await doc.transform(
    dedup(),
    flatten(),
    join(),
    weld(),
    ...(keep < 1
      ? [simplify({ simplifier: MeshoptSimplifier, ratio: keep, error: 0.002 })]
      : []),
    prune(),
    unpartition(),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [size, size],
      quality: 82,
    }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const out = path.join(to, name + ".glb");
  await io.write(out, doc);
  console.log(
    name,
    Math.round(statSync(out).size / 1024) + " KB",
    root
      .listMaterials()
      .map((m) => m.getName())
      .join(", "),
  );
}
