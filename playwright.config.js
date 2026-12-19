import { defineConfig, devices } from '@playwright/test';

// Two local servers reproduce production: the "pages" one plays GitHub Pages (images and
// manifest), the "ovh" one plays the personal site. Different ports mean different
// origins, so CORS and the Content-Security-Policy are exercised for real.
export const PAGES_URL = 'http://127.0.0.1:4173/';
export const OVH_URL = 'http://127.0.0.1:4174/fotografia/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'off',
    // PW_CHROMIUM_PATH lets a machine with its own Chromium skip the browser download.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    { command: 'node scripts/serve.js dist-demo/site-pages 4173', url: PAGES_URL, reuseExistingServer: !process.env.CI },
    { command: 'node scripts/serve.js dist-demo/site-ovh 4174', url: OVH_URL, reuseExistingServer: !process.env.CI },
  ],
});
