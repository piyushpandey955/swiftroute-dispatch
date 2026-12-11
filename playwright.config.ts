import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  use: {
    baseURL: "http://127.0.0.1:4377",
    channel: process.env.SWIFTROUTE_CHROME ? "chrome" : undefined,
  },
  webServer: {
    command: "python3 -m http.server 4377 --bind 127.0.0.1 --directory out",
    url: "http://127.0.0.1:4377",
    reuseExistingServer: false,
  },
});
