// Tries the server setup from nothing: builds the containers, starts them empty, goes through the app
// in a browser, saves a backup, loses the data, puts it back, and removes everything again.
// It has a name, a port, passwords and folders of its own, so an app that is already running is safe.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { frontend, root, run } from "./lib.mjs";

const deploy = path.join(root, "deploy"),
  temp = mkdtempSync(path.join(tmpdir(), "space-designer-")),
  site = "http://localhost:8188",
  settings = path.join(temp, "check.env"),
  env = {
    COMPOSE_PROJECT_NAME: "space-designer-check",
    COMPOSE_ENV_FILES: settings,
  };
// its files will belong to root, and can still be removed from a folder of our own
mkdirSync(path.join(temp, "backups"));
writeFileSync(
  settings,
  `SITE_URL=${site}
HTTP_PORT=8188
HTTPS_PORT=8189
POSTGRES_PASSWORD=${randomBytes(24).toString("hex")}
API_KIND=${process.env.API_KIND ?? "api"}
BACKUP_DIR=${path.join(temp, "backups")}
`,
);
const compose = (...args) => run("docker", ["compose", ...args], deploy, env);
const expect = (what, ok) => {
  if (!ok) throw new Error(`Not as expected: ${what}`);
  console.log(`✓ ${what}`);
};
const call = async (method, url, body, cookie = "") => {
  const r = await fetch(site + url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: site,
      Cookie: cookie,
    },
    body: body && JSON.stringify(body),
  });
  return {
    status: r.status,
    headers: r.headers,
    body: await r.json().catch(() => null),
  };
};

const quietly = (args) =>
  spawnSync("docker", ["compose", ...args], {
    cwd: deploy,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
// run() ends the program when a command fails, so tidying up hangs on that
process.on("exit", (code) => {
  if (code) quietly(["logs", "--tail", "40"]);
  quietly(["down", "--volumes", "--timeout", "5"]);
  rmSync(temp, { recursive: true, force: true });
});

compose("build");
compose("up", "-d", "--wait");

const home = await fetch(site);
expect(
  "pages say what they may load",
  home.headers.get("content-security-policy")?.includes("default-src 'self'"),
);
expect(
  "the list of calls is off",
  (await call("GET", "/api/docs")).status === 404,
);
expect(
  "a missing file is not a page",
  (await fetch(`${site}/assets/none.js`)).status === 404,
);

run("npx", ["playwright", "test", "journey", "--reporter=line"], frontend, {
  SITE_URL: site,
});

const person = {
  name: "Ana",
  email: "ana@example.com",
  password: "a long password",
};
const joined = await call("POST", "/api/auth/register", person);
const cookie = joined.headers.get("set-cookie").split(";")[0];
expect("an account", joined.status === 201);

// tries count together, whichever process answers
const tries = [];
for (let i = 0; i < 10; i++)
  tries.push(
    (
      await call("POST", "/api/auth/login", {
        email: "x@example.com",
        password: "not this one",
      })
    ).status,
  );
expect(
  "wrong passwords are limited",
  tries.join() === [...Array(8).fill(401), 429, 429].join(),
);

run("sh", ["backup-now.sh"], deploy, env);
const [file] = readdirSync(path.join(temp, "backups"));
expect("a backup", file?.endsWith(".dump"));
expect(
  "the account is closed",
  (await call("POST", "/api/auth/close", { password: person.password }, cookie))
    .status === 204,
);
expect(
  "and gone",
  (await call("GET", "/api/auth/me", null, cookie)).status === 401,
);
run("sh", ["restore.sh", path.join(temp, "backups", file)], deploy, env);
expect(
  "the backup brings it back",
  (await call("GET", "/api/auth/me", null, cookie)).body?.name === "Ana",
);
expect(
  "what was there before is saved too",
  readdirSync(path.join(temp, "backups")).length === 2,
);
if (process.env.API_KIND === "api-with-renderer")
  expect(
    "Blender is there",
    (await call("GET", "/api/renders/engine", null, cookie)).body?.cycles,
  );
console.log("\nThe server setup works.");
