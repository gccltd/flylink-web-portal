// Playwright config for FlyLink Web Portal load-test Phase 2 (track B).
// Local build only: http://127.0.0.1:4173 served by ./serve.mjs (../../dist-portal-web).
// No real accounts, no login as Yi, no payments. Logged-out / public flows only,
// plus network-mocked scenarios (page.route) and a synthetic mocked-session probe.
import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

export const CHROMIUM_EXE = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
export const PORT = Number(process.env.PW_PORT || 4173);
export const BASE_URL = process.env.PW_BASE_URL || `http://127.0.0.1:${PORT}`;

// The pinned binary only exists on the audit VM. On CI (or any other machine)
// the path is absent, so fall back to Playwright's own installed Chromium
// (`npx playwright install chromium` in the CI job) instead of failing to
// launch. Local behaviour is unchanged: when the pinned binary exists it
// is still used.
const LAUNCH_EXECUTABLE_PATH = existsSync(CHROMIUM_EXE) ? CHROMIUM_EXE : undefined;

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results.json' }]],
  // Install-time addition (not in the audited work copy): start the static
  // server automatically so `npm run test:playwright` works after a build.
  // Reuses an already-running server on :4173 when present.
  webServer: {
    command: `PW_PORT=${PORT} node serve.mjs`,
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 30_000,
  },
  use: {
    baseURL: BASE_URL,
    launchOptions: {
      ...(LAUNCH_EXECUTABLE_PATH ? { executablePath: LAUNCH_EXECUTABLE_PATH } : {}),
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
});
