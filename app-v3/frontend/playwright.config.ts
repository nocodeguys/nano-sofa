import { defineConfig } from "@playwright/test";

// The tests drive the real app (database, worker, fake AI) started by
// ../scripts/browser-test.sh, which sets BASE_URL.
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  timeout: 45_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 3,
  reporter: "list",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:8010",
    viewport: { width: 1440, height: 1000 },
    locale: "pl-PL",
    screenshot: "only-on-failure",
    launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  },
});
