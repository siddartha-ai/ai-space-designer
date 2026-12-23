// Makes the models from make.py small and puts them in frontend/public/products.
// Usage: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//        node scripts/models/pack.mjs <folder with the GLB files> [name ...]
// Their names, groups and places are in frontend/src/engine/products.json with "own": true. This fills in the sizes.
import path from "node:path";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  flatten,
  join,
  meshopt,
  prune,
  simplify,
  weld,
} from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const [from, ...only] = process.argv.slice(2),
  web = path.join(import.meta.dirname, "..", "..", "frontend"),
  list = path.join(web, "src", "engine", "products.json");
const TRIANGLES = 70_000;
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const products = JSON.parse(readFileSync(list, "utf8"));
for (const [name, p] of Object.entries(products)) {
  const source = path.join(from, `${name}.glb`);
  if (!p.own || (only.length && !only.includes(name)) || !existsSync(source))
    continue;
  const doc = await io.read(source),
    root = doc.getRoot();
  const { min, max } = getBounds(root.listScenes()[0]),
    [w, h, d] = max.map((v, i) => +(v - min[i]).toFixed(3));
  Object.assign(p, { w, h, d });
  const count = () =>
    root
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .reduce((n, q) => n + q.getIndices().getCount() / 3, 0);
  const all = count();
  await doc.transform(
    dedup(),
    flatten(),
    join(),
    weld(),
    ...(all > TRIANGLES
      ? [
          simplify({
            simplifier: MeshoptSimplifier,
            ratio: TRIANGLES / all,
            error: 0.0004,
          }),
        ]
      : []),
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = path.join(web, "public", "products", `${name}.glb`);
  await io.write(file, doc);
  console.log(
    name,
    `${Math.round(statSync(file).size / 1024)} KB`,
    all,
    "to",
    count(),
    `${w} x ${h} x ${d}`,
  );
}
writeFileSync(list, `${JSON.stringify(products, null, 2)}\n`);
