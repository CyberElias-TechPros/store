import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const OCR_TEST_PREVIEW_URL = process.env.OCR_TEST_PREVIEW_URL;

/**
 * Browser journey tests (plan M3).
 *
 * Not run by `npm test` (that is vitest). Run with `npm run test:e2e`.
 * The AC is about a mid-range Android phone, so the default project emulates
 * one; add `--project=desktop` for a wider viewport.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "npm run dev",
      url: `${BASE_URL}/login`,
      reuseExistingServer: true,
      timeout: 180_000,
    },
    ...(OCR_TEST_PREVIEW_URL
      ? [
          {
            command: "npx vite preview --port 5199 --strictPort",
            url: `${OCR_TEST_PREVIEW_URL}/login`,
            reuseExistingServer: true,
            timeout: 180_000,
          },
        ]
      : []),
  ],
});
