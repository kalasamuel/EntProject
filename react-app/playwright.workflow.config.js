import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// Runs the role workflows against the real backend on a new SQLite database
// with the platform course content seeded. The AI services are stand-ins
// (backend/test/support/workflow-server.js). Workers inherit these values.
process.env.WORKFLOW_DATA_DIR ||= mkdtempSync(join(tmpdir(), "edtech-workflow-"));
process.env.WORKFLOW_BOOTSTRAP_TOKEN ||= "workflow-bootstrap-token-for-local-test-runs";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.workflow.js",
  timeout: 180_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    browserName: "chromium",
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } }
      : {}),
  },
  webServer: [
    {
      command: "node scripts/seed-content.js && node test/support/workflow-server.js",
      cwd: "../backend",
      url: "http://127.0.0.1:3001/api/health",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATA_DIR: process.env.WORKFLOW_DATA_DIR,
        PORT: "3001",
        HOST: "127.0.0.1",
        DATABASE_URL: "",
        FRONTEND_ORIGIN: "http://127.0.0.1:5173",
        EMAIL_DELIVERY_MODE: "local",
        BILLING_MODE: "manual",
        PLATFORM_BOOTSTRAP_TOKEN: process.env.WORKFLOW_BOOTSTRAP_TOKEN,
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
