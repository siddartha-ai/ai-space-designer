import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const backend = path.join(root, "backend"),
  frontend = path.join(root, "frontend");
export const win = process.platform === "win32";
export const python = path.join(
  backend,
  ".venv",
  win ? "Scripts/python.exe" : "bin/python",
);

/** Runs a command and stops the script if it fails. npm needs a shell on Windows. */
export function run(cmd, args, cwd, env = {}) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: win && cmd !== python,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) {
    console.error(`\n"${cmd} ${args.join(" ")}" failed.`);
    process.exit(r.status ?? 1);
  }
}
/** Starts long-running commands together; when one stops, all stop. */
export function together(list) {
  const kids = list.map(([cmd, args, cwd, env = {}]) =>
    spawn(cmd, args, {
      cwd,
      stdio: "inherit",
      shell: win && cmd !== python,
      env: { ...process.env, ...env },
    }),
  );
  const stop = (code) => {
    kids.forEach((k) => k.kill());
    process.exitCode = code;
  };
  kids.forEach((k) => k.on("exit", (c) => stop(c ?? 0)));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop(0));
  return stop;
}
export async function waitFor(url, seconds = 30) {
  for (let i = 0; i < seconds * 5; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${url} did not answer in ${seconds} seconds`);
}
