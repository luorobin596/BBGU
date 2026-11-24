import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  forbidOnly: Boolean(process.env.CI),
  use: {
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
