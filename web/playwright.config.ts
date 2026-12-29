import { defineConfig, devices } from "@playwright/test";

// Runs against the built app with a database from DATABASE_URL. Run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  use: {
    baseURL: "http://localhost:3000",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm start",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: !process.env.CI,
    env: { SITE_URL: "http://localhost:3000", PORT: "3000" },
  },
});
