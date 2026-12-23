import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 30_000 },
  // Traces stay off: the recorder reads blob: images again from the page, which
  // the Content-Security-Policy blocks, and the tests fail on any CSP violation.
  use: { baseURL: 'http://127.0.0.1:8137', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'python3 -m http.server 8137 --bind 127.0.0.1',
    url: 'http://127.0.0.1:8137/',
    reuseExistingServer: false,
    stderr: 'ignore', // http.server logs every request there
  },
});
