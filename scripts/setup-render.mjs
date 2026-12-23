// Installs Blender's renderer apart from the app, and tells the backend where it is. Safe to run again.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { backend, run, win } from "./lib.mjs";

const home = path.join(backend, "render", ".venv"),
  inside = path.join(home, win ? "Scripts/python.exe" : "bin/python");
// bpy 5.3 needs Python 3.13; set PYTHON=/path/to/python3.13 if yours is another version
if (!existsSync(inside))
  run(process.env.PYTHON ?? (win ? "python" : "python3"), ["-m", "venv", home], backend);
run(inside, ["-m", "pip", "install", "-q", "-r", "render/requirements.txt"], backend);
run(inside, ["-c", "import bpy; print('Blender', bpy.app.version_string)"], backend);

const env = path.join(backend, ".env"),
  line = `RENDER_PYTHON=${inside}`,
  old = readFileSync(existsSync(env) ? env : env + ".example", "utf8");
writeFileSync(
  env,
  /^RENDER_PYTHON=.*$/m.test(old)
    ? old.replace(/^RENDER_PYTHON=.*$/m, () => line)
    : `${old.trimEnd()}\n${line}\n`,
);
console.log("\nReady. Start the app again to use the Render button with Blender Cycles.");
