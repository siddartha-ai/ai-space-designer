// Prepares models of real products from Amazon Berkeley Objects (CC BY 4.0, docs/CREDITS.md) for the website:
// fewer triangles, smaller pictures, and a mark on the cloth so that it can take another colour.
// Usage: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//        node scripts/products.mjs <folder with the downloads> [name ...]
// The list of products is frontend/src/engine/products.json. This script fills in their sizes.
import path from "node:path";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  flatten,
  join,
  meshopt,
  prune,
  simplify,
  unpartition,
  weld,
} from "@gltf-transform/functions";
import {
  MeshoptDecoder,
  MeshoptEncoder,
  MeshoptSimplifier,
} from "meshoptimizer";
import sharp from "sharp";

const [from, ...only] = process.argv.slice(2),
  web = path.join(import.meta.dirname, "..", "frontend");
const out = path.join(web, "public", "products"),
  list = path.join(web, "src", "engine", "products.json");
mkdirSync(out, { recursive: true });
const TRIANGLES = 14_000;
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

/** The colour picture with a mark in its alpha channel: 255 where the main material is, 128 everywhere else. */
async function mark(image, size, tint) {
  const { data, info } = await sharp(image)
    .resize(size, size, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = info.width * info.height,
    bins = new Map();
  // compare tones by hue and saturation, so that folds and shadows count as the same cloth
  const tone = (i) => {
    const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]],
      l = r + g + b + 24;
    return [r / l, g / l, (r + g + b) / 765];
  };
  for (let i = 0; i < n; i++) {
    const [a, b, l] = tone(i);
    if (
      l < 0.04 ||
      (data[i * 3] === data[i * 3 + 1] &&
        data[i * 3 + 1] === data[i * 3 + 2] &&
        l > 0.995)
    )
      continue;
    const k = `${Math.round(a * 80)},${Math.round(b * 80)},${Math.round(l * 6)}`,
      e = bins.get(k) ?? [0, 0, 0, 0];
    e[0]++;
    e[1] += a;
    e[2] += b;
    e[3] += l;
    bins.set(k, e);
  }
  const [c, a, b, l] = [...bins.values()].sort((p, q) => q[0] - p[0])[0],
    main = [a / c, b / c, l / c],
    rgba = Buffer.alloc(n * 4);
  let light = 0,
    count = 0;
  for (let i = 0; i < n; i++) {
    const t = tone(i),
      away = Math.hypot(
        (t[0] - main[0]) * 22,
        (t[1] - main[1]) * 22,
        (t[2] - main[2]) * 1.6,
      ),
      m = Math.max(0, Math.min(1, (tint - away) / 0.18));
    if (m > 0.8) {
      light += t[2];
      count++;
    }
    rgba[i * 4] = data[i * 3];
    rgba[i * 4 + 1] = data[i * 3 + 1];
    rgba[i * 4 + 2] = data[i * 3 + 2];
    rgba[i * 4 + 3] = 128 + Math.round(127 * m);
  }
  return {
    picture: await sharp(rgba, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .webp({ quality: 84, alphaQuality: 70 })
      .toBuffer(),
    light: +(light / count).toFixed(3),
  };
}

/** The usual colour of a product, for the floor plan */
async function average(image) {
  const { data } = await sharp(image)
      .resize(64, 64, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true }),
    all = [];
  for (let i = 0; i < data.length; i += 3)
    all.push([
      data[i] + data[i + 1] + data[i + 2],
      data[i],
      data[i + 1],
      data[i + 2],
    ]);
  all.sort((a, b) => a[0] - b[0]);
  const mid = all.slice(all.length * 0.4, all.length * 0.7);
  return (
    "#" +
    [1, 2, 3]
      .map((k) =>
        Math.round(mid.reduce((t, v) => t + v[k], 0) / mid.length)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

const products = JSON.parse(readFileSync(list, "utf8"));
const jobs = Object.entries(products).filter(
  ([k, p]) => !p.own && (!only.length || only.includes(k)),
);
async function make([name, p]) {
  const doc = await io.read(path.join(from, p.source + ".glb")),
    root = doc.getRoot();
  root.listAnimations().forEach((a) => a.dispose());
  const triangles = root
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce(
      (t, q) =>
        t +
        (q.getIndices()?.getCount() ?? q.getAttribute("POSITION").getCount()) /
          3,
      0,
    );
  const b = getBounds(root.listScenes()[0]),
    [w, h, d] = b.max.map((v, i) => +(v - b.min[i]).toFixed(3));
  Object.assign(p, { w, h, d });
  const looks = root
    .listMaterials()
    .map((m) => m.getBaseColorTexture())
    .filter(Boolean);
  if (looks[0]) p.color = await average(looks[0].getImage());
  for (const m of root.listMaterials()) {
    const colour = m.getBaseColorTexture(),
      rough = m.getMetallicRoughnessTexture(),
      shade = m.getOcclusionTexture(),
      relief = m.getNormalTexture(),
      glow = m.getEmissiveTexture();
    if (m.getAlphaMode() === "MASK") m.setAlphaMode("OPAQUE");
    if (colour) {
      if (p.tint && m.getAlphaMode() === "OPAQUE") {
        const r = await mark(colour.getImage(), 1024, p.tint);
        colour.setImage(new Uint8Array(r.picture));
        p.light = r.light;
        m.setName("tint");
      } else
        colour.setImage(
          new Uint8Array(
            await sharp(colour.getImage())
              .resize(1024, 1024, { fit: "inside" })
              .webp({ quality: 84 })
              .toBuffer(),
          ),
        );
      colour.setMimeType("image/webp").setURI("");
    }
    for (const [t, s, q] of [
      [relief, 1024, 82],
      [rough, 512, 78],
      [shade, 512, 78],
      [glow, 512, 78],
    ]) {
      if (!t || t.getMimeType() === "image/webp") continue;
      t.setImage(
        new Uint8Array(
          await sharp(t.getImage())
            .resize(s, s, { fit: "inside" })
            .webp({ quality: q })
            .toBuffer(),
        ),
      )
        .setMimeType("image/webp")
        .setURI("");
    }
  }
  doc
    .createExtension(
      ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === "EXT_texture_webp"),
    )
    .setRequired(true);
  await doc.transform(
    dedup(),
    flatten(),
    join(),
    weld(),
    ...(triangles > TRIANGLES
      ? [
          simplify({
            simplifier: MeshoptSimplifier,
            ratio: TRIANGLES / triangles,
            error: 0.0015,
          }),
        ]
      : []),
    prune(),
    unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = path.join(out, name + ".glb");
  await io.write(file, doc);
  console.log(
    name,
    Math.round(statSync(file).size / 1024) + " KB",
    Math.round(triangles),
    `${w} x ${h} x ${d}`,
    root
      .listMaterials()
      .map((m) => m.getAlphaMode())
      .join(),
    p.light ?? "",
  );
}
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let j; (j = jobs.shift());)
      await make(j).catch((e) => console.log(j[0], "FAILED", e.message));
  }),
);
writeFileSync(list, JSON.stringify(products, null, 2) + "\n");
