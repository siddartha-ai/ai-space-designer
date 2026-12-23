import { backend, frontend, python, together } from "./lib.mjs";

together([
  [
    python,
    [
      "-m",
      "uvicorn",
      "app.main:app",
      "--reload",
      "--reload-dir",
      "app",
      "--port",
      "8000",
    ],
    backend,
  ],
  ["npm", ["run", "dev"], frontend],
]);
console.log(
  "Website: http://localhost:5173   API guide: http://localhost:8000/api/docs",
);
