// Browser acceptance tests (master prompt §14.3) against the production build served by `vite preview`.
// Browser: Playwright's bundled Chromium when it is installed for this Playwright version; otherwise the newest
// locally installed Playwright Chromium headless shell, or the system Chrome. PW_EXECUTABLE overrides the choice.
import { defineConfig, devices } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function localChromium(): string | undefined {
  if (process.env.PW_EXECUTABLE) return process.env.PW_EXECUTABLE;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
  try {
    // prefer the browser this Playwright release expects; fall back to an older local build
    const dirs = readdirSync(cache)
      .filter((d: string) => d.startsWith('chromium_headless_shell-') || d.startsWith('chromium-'))
      .sort((a: string, b: string) => Number(b.split('-').pop()) - Number(a.split('-').pop()));
    for (const d of dirs) {
      const exe = d.startsWith('chromium_headless_shell-') ? join(cache, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell') : join(cache, d, 'chrome-linux64', 'chrome');
      if (existsSync(exe)) return exe;
    }
  } catch {
    /* no cache */
  }
  return existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
}

const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  outputDir: 'test-results/artifacts',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: 'mk-MK',
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath: localChromium(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
    },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false, // a server already on this port could be showing another build: refuse instead of testing it
    timeout: 180_000,
  },
});
