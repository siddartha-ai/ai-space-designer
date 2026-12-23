// Photographs the starter rooms for the website. Needs `npm run dev` running.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { frontend } from "./lib.mjs";

const { chromium } = createRequire(path.join(frontend, "package.json"))(
  "@playwright/test",
);
const out = path.join(frontend, "public", "gallery"),
  only = process.argv[2];
mkdirSync(out, { recursive: true });
const SHOTS = [
  ["cafe"],
  ["hotel", "evening"],
  ["home"],
  ["restaurant", "evening"],
  ["office"],
  ["room"],
];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
for (const [scene, light = "day"] of SHOTS.filter(
  ([s]) => !only || s === only,
)) {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1000 },
  });
  await page.goto(
    `${process.env.SITE ?? "http://localhost:5173"}/render?scene=${scene}&light=${light}&quality=high`,
  );
  await page.waitForSelector("canvas", { timeout: 10_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(4000);
  const png = (await page.screenshot()).toString("base64");
  const webp = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/webp", 0.86).split(",")[1];
  }, png);
  await (
    await import("node:fs/promises")
  ).writeFile(path.join(out, scene + ".webp"), Buffer.from(webp, "base64"));
  await page.close();
  console.log(scene);
}
await browser.close();
