import path from 'node:path'
import { defineConfig } from '@playwright/test'

// Runs its own copy of the app on other ports, against the test database.
// With SITE_URL it visits a server that is already there; scripts/check-deploy.mjs does that.
const there = process.env.SITE_URL
const site = there ?? 'http://localhost:5174'
const python = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'
// a small program that takes the place of Blender; on Windows the browser makes the picture itself
const RENDER_PYTHON = process.platform === 'win32' ? '' : path.resolve(import.meta.dirname, 'e2e/fake-render.mjs')
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql+psycopg://spaces:spaces@localhost:5432/spaces_test'

export default defineConfig({
  testDir: 'e2e',
  // 3D is drawn without a graphics card on test machines, which keeps the page busy for seconds at a time
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: site,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: there
    ? undefined
    : [
        {
          command: `${python} -m alembic upgrade head && ${python} -m uvicorn app.main:app --port 8001`,
          cwd: '../backend',
          url: 'http://127.0.0.1:8001/api/health',
          env: {
            DATABASE_URL,
            RENDER_PYTHON,
            ALLOWED_ORIGINS: site,
            // phase9.spec.ts catches the email itself
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: '1025',
            MAIL_FROM: 'hello@example.com',
            MOST_SIGN_UPS: '1000',
          },
        },
        {
          command: 'npx vite build && npx vite preview --port 5174 --strictPort',
          url: site,
          env: { API_URL: 'http://127.0.0.1:8001' },
        },
      ],
})
