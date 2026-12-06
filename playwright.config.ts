// Browser tests (npm run test:e2e): the real app in Microsoft Edge, which every Windows PC has,
// so no browser download is needed. Runs against the dev server (started if it isn't running).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000, // the dev server's first page load can be slow
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'msedge',
    locale: 'en-US',
    timezoneId: 'UTC', // the app picks Thai in Thailand's time zone
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
