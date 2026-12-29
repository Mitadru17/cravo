import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 20000 },
  use: {
    baseURL: "http://127.0.0.1:3011",
    trace: "retain-on-failure",
    channel: process.env.CRAVO_PLAYWRIGHT_CHANNEL || undefined,
    launchOptions: process.env.CRAVO_BROWSER_EXECUTABLE ? {executablePath: process.env.CRAVO_BROWSER_EXECUTABLE, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]} : undefined,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "../../scripts/test-api-server.sh", url: "http://127.0.0.1:8011/health", timeout: 60000 },
    { command: process.env.CRAVO_PLAYWRIGHT_PRODUCTION ? "npm run start -- --hostname 127.0.0.1 --port 3011" : "npm run dev -- --hostname 127.0.0.1 --port 3011", url: "http://127.0.0.1:3011", timeout: 60000,
      env: { CRAVO_API_URL: "http://127.0.0.1:8011", CRAVO_NEXT_DIST_DIR: process.env.CRAVO_NEXT_DIST_DIR || (process.env.CRAVO_PLAYWRIGHT_PRODUCTION ? ".next-visual" : ".next-playwright"), NEXT_TELEMETRY_DISABLED: "1" } },
  ],
});
