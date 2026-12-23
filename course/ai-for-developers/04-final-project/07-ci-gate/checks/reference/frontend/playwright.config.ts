import { defineConfig } from '@playwright/test'

// The scenarios use only the request fixture, so no browser is installed or launched. Run them in the workspace
// against `make serve-web` and `bin/server`; docs/e2e-run.md is what
// `cd frontend && npx playwright test --reporter=list 2>&1 | tee ../docs/e2e-run.md` writes.
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: process.env.WEB_URL ?? 'http://127.0.0.1:3000' },
})
