import { defineConfig, devices } from "@playwright/test";

const url = `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? "4177"}`;

export default defineConfig({
  testDir: "tests",
  use: { baseURL: url, channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Edge"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node tests/serve-export.mjs",
    url,
  },
});
