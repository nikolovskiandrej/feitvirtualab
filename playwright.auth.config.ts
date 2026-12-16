// Browser tests of the private site's sign-in (tests/e2e-auth/): the production build behind the same gateway as on
// Vercel (scripts/serve-auth.mjs → middleware and /api/auth/* functions), with a throw-away test account made here.
// The real account is never used by tests: it exists only in the deployment's environment variables.
import { defineConfig, devices } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { hashPassword } from './server/auth/password.js';
import { localChromium } from './playwright.config';

const PORT = Number(process.env.E2E_AUTH_PORT ?? 4180);
process.env.VL_TEST_USER ??= 'tester';
process.env.VL_TEST_PASSWORD ??= randomBytes(12).toString('base64url');
process.env.VL_TEST_SECRET ??= randomBytes(48).toString('base64url');
const users = JSON.stringify([{ u: process.env.VL_TEST_USER, h: await hashPassword(process.env.VL_TEST_PASSWORD), role: 'owner' }]);

export default defineConfig({
  testDir: 'tests/e2e-auth',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-auth-results.json' }]],
  outputDir: 'test-results/artifacts-auth',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: 'mk-MK',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 }, launchOptions: { executablePath: localChromium(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
    },
  ],
  webServer: {
    command: `${process.env.E2E_SKIP_BUILD ? '' : 'npx vite build && '}node scripts/serve-auth.mjs ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { AUTH_SECRET: process.env.VL_TEST_SECRET, AUTH_USERS: users },
  },
});
