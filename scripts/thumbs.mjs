// Photographs every piece of furniture for the library, with the development server running:
//   cd frontend && node ../scripts/thumbs.mjs
// makes public/furniture.webp, one picture with all photos in the order of src/engine/thumbs.json.
//   OUT=/tmp/look node ../scripts/thumbs.mjs [kind ...]
// writes separate photos instead, to look at. SIZE, COLOR and TURN change how large, in which colour and from which side.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(
  new URL("../frontend/package.json", import.meta.url),
)("@playwright/test");
const out = process.env.OUT ?? "public/thumbs",
  size = Number(process.env.SIZE ?? 240);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: size, height: size } });
page.on("pageerror", (e) => console.log("error", e.message.slice(0, 300)));
page.on(
  "console",
  (m) => m.type() === "error" && console.log(m.text().slice(0, 300)),
);
await page.goto(`${process.env.URL ?? "http://localhost:5173"}/studio`);
await page.waitForFunction(
  () => window.shoot && document.querySelector("canvas"),
);
const sets = [
  "cafeset",
  "dining",
  "desk",
  "counter",
  "tv",
  "shelf",
  "plant",
  "basket",
  "art",
];
const products = Object.keys(
  JSON.parse(readFileSync("src/engine/products.json", "utf8")),
);
const kinds =
  process.argv.length > 2 ? process.argv.slice(2) : [...products, ...sets];
let first = true;
for (const kind of kinds) {
  await page.evaluate((s) => window.shoot(s), {
    kind,
    color: process.env.COLOR,
    turn: process.env.TURN && Number(process.env.TURN),
  });
  await page.waitForTimeout(first ? 4000 : 150);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(sets.includes(kind) || first ? 1200 : 500);
  first = false;
  await page.screenshot({
    path: `${out}/${kind}.jpg`,
    type: "jpeg",
    quality: 82,
  });
}
if (!out) {
  const sheet = await page.evaluate(
    async ([photos, size]) => {
      const c = document.createElement("canvas");
      c.width = size * 10;
      c.height = size * Math.ceil(photos.length / 10);
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      for (const [i, p] of photos.entries()) {
        const im = new Image();
        im.src = `data:image/png;base64,${p}`;
        await im.decode();
        g.drawImage(im, (i % 10) * size, Math.floor(i / 10) * size);
      }
      return c.toDataURL("image/webp", 0.8);
    },
    [photos, size],
  );
  writeFileSync(
    "public/furniture.webp",
    Buffer.from(sheet.split(",")[1], "base64"),
  );
  writeFileSync(
    "src/engine/thumbs.json",
    JSON.stringify(kinds, null, 2) + "\n",
  );
}
await browser.close();
