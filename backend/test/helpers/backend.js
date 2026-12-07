import test from "node:test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createBackend } from "../../src/server.js";
import { createDatabase } from "../../src/database.js";
import { createPostgresDatabase } from "../../src/postgres-database.js";
import { backends } from "./databases.js";

export function testConfig(overrides = {}) {
  const dataDir = overrides.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), "edtech-test-"));
  return {
    nodeEnv: "test",
    dataDir,
    uploadsDir: path.join(dataDir, "uploads"),
    databasePath: path.join(dataDir, "edtech.sqlite"),
    frontendOrigin: "http://127.0.0.1:5173",
    maxVideoBytes: 1024 * 1024,
    maxProcessingChars: 100000,
    geminiApiKey: "",
    googleTranslateApiKey: "",
    emailDeliveryMode: "local",
    billingMode: "none",
    ...overrides,
  };
}

export function createTestAzureMediaStorage(config) {
  return {
    provider: "azure",
    isRemote: true,
    stagingDir: config.uploadsDir,
    async checkReady() { return true; },
    async getMetrics() {
      return { status: "available", totalBytes: null, availableBytes: null };
    },
  };
}

// Registers one test per available database. The callback gets a migrated
// pool plus startBackend(config, options) which serves the app on a free port.
export function testOnBackends(name, fn) {
  for (const backend of backends) {
    test(`${name} [${backend.name}]`, { skip: backend.skip && "TEST_DATABASE_URL is not set" }, async (t) => {
      const pool = await backend.create();
      const servers = [];
      t.after(async () => {
        for (const server of servers) {
          server.closeAllConnections();
          await new Promise((resolve) => server.close(resolve));
        }
        await pool.end();
      });

      const startBackend = async (config = testConfig(), options = {}) => {
        const db = backend.name === "sqlite" ? createDatabase(pool) : createPostgresDatabase(pool);
        const parts = await createBackend(config, { db, ...options });
        const server = parts.app.listen(0, "127.0.0.1");
        await once(server, "listening");
        servers.push(server);
        return { ...parts, server, baseUrl: `http://127.0.0.1:${server.address().port}` };
      };

      await fn(t, { pool, startBackend, backend: backend.name });
    });
  }
}

export function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  if (cookies.length) return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
  const cookie = response.headers.get("set-cookie");
  return cookie ? cookie.split(";")[0] : "";
}

export const TEST_PASSWORD = "CorrectHorseBattery!";
let passwordHash;

// Creates an active user with an organisation membership (creating the organisation when needed).
export async function createMember(pool, { role, organisationId, email, name } = {}) {
  const { default: bcrypt } = await import("bcryptjs");
  passwordHash ||= await bcrypt.hash(TEST_PASSWORD, 4);
  const suffix = crypto.randomUUID();
  let orgId = organisationId;
  if (!orgId) {
    const org = await pool.query(`
      INSERT INTO organisations (name, slug, organisation_type, status)
      VALUES ($1, $2, 'school', 'active')
      RETURNING id
    `, [`Test School ${suffix.slice(0, 8)}`, `test-school-${suffix}`]);
    orgId = org.rows[0].id;
  }
  const user = await pool.query(`
    INSERT INTO users (email, password_hash, display_name, status)
    VALUES ($1, $2, $3, 'active')
    RETURNING id
  `, [email || `${role}-${suffix}@example.test`, passwordHash, name || `Test ${role}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id, user_id, role_id, status)
    SELECT $1, $2, id, 'active' FROM roles WHERE name=$3
  `, [orgId, user.rows[0].id, role]);
  const stored = await pool.query("SELECT email FROM users WHERE id=$1", [user.rows[0].id]);
  return { userId: user.rows[0].id, organisationId: orgId, email: stored.rows[0].email };
}

// Signs in and returns headers for authenticated JSON requests.
export async function signIn(baseUrl, email, password = TEST_PASSWORD) {
  const response = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 200) {
    throw new Error(`Sign in failed with ${response.status}: ${await response.text()}`);
  }
  const cookies = cookieHeader(response);
  const csrf = cookies.match(/edtech_csrf=([^;]+)/)?.[1] || "";
  return {
    cookies,
    headers: { Cookie: cookies, "X-CSRF-Token": csrf },
    json: { Cookie: cookies, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
  };
}

export async function createCourseModule(pool, { organisationId = null } = {}) {
  const course = await pool.query(`
    INSERT INTO courses (organisation_id, ownership_type, title)
    VALUES ($1, $2, 'Test course')
    RETURNING id
  `, [organisationId, organisationId ? "organisation" : "platform"]);
  const module = await pool.query(
    "INSERT INTO modules (course_id, title, position) VALUES ($1, 'Test module', 0) RETURNING id",
    [course.rows[0].id],
  );
  return { courseId: course.rows[0].id, moduleId: module.rows[0].id };
}

export async function lessonCourseId(pool, lessonId) {
  const result = await pool.query(
    "SELECT m.course_id FROM lessons l JOIN modules m ON m.id=l.module_id WHERE l.id=$1",
    [lessonId],
  );
  return result.rows[0]?.course_id;
}
