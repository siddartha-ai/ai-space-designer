// Installs everything and prepares the database. Safe to run again.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { backend, frontend, python, root, run, win } from "./lib.mjs";

if (!existsSync(python))
  run(win ? "python" : "python3", ["-m", "venv", ".venv"], backend);
run(python, ["-m", "pip", "install", "-q", "-e", ".[dev]"], backend);
run("npm", ["ci"], frontend);
const env = path.join(backend, ".env");
if (!existsSync(env)) copyFileSync(env + ".example", env);

const migrate = () =>
  spawnSync(python, ["-m", "alembic", "upgrade", "head"], {
    cwd: backend,
    encoding: "utf8",
  });
let r = migrate();
if (r.status !== 0) {
  console.log("\nNo database answered, so starting PostgreSQL with Docker.");
  run("docker", ["compose", "up", "-d", "--wait", "db"], root);
  r = migrate();
}
if (r.status !== 0) {
  console.error(r.stderr);
  process.exit(1);
}
console.log("\nReady. Start the app with: npm run dev");
