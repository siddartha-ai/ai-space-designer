// Every check: server, website, then both together in a real browser.
import { backend, frontend, python, run } from "./lib.mjs";

run(python, ["-m", "ruff", "check", "."], backend);
run(python, ["-m", "pytest", "-q"], backend);
run("npm", ["run", "lint"], frontend);
run("npm", ["run", "build"], frontend);
run("npm", ["test"], frontend);
run("npm", ["run", "e2e"], frontend);
