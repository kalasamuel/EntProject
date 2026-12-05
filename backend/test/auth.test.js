import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  createTestAzureMediaStorage,
  createMember,
  testConfig,
  testOnBackends,
} from "./helpers/backend.js";

function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  if (cookies.length) return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
  const cookie = response.headers.get("set-cookie");
  return cookie ? cookie.split(";")[0] : "";
}

testOnBackends("real authentication registration, login, profile, logout, and recovery", async (t, { pool, startBackend }) => {

  await pool.query("DELETE FROM audit_logs");
  await pool.query("DELETE FROM certificate_verification_events");
  await pool.query("DELETE FROM certificate_revocations");
  await pool.query("DELETE FROM certificate_issuances");
  await pool.query("DELETE FROM assessment_results");
  await pool.query("DELETE FROM assessment_responses");
  await pool.query("DELETE FROM assessment_attempts");
  await pool.query("DELETE FROM question_options");
  await pool.query("DELETE FROM questions");
  await pool.query("DELETE FROM assessment_versions");
  await pool.query("DELETE FROM assessments");
  await pool.query("DELETE FROM lesson_change_reasons");
  await pool.query("DELETE FROM publication_records");
  await pool.query("UPDATE lessons SET published_lesson_version_id=NULL");
  await pool.query("DELETE FROM content_reviews");
  await pool.query("DELETE FROM lesson_translations");
  await pool.query("DELETE FROM lesson_versions");
  await pool.query("DELETE FROM course_versions");
  await pool.query("DELETE FROM password_reset_tokens");
  await pool.query("DELETE FROM user_sessions");
  await pool.query("DELETE FROM organisation_memberships");
  await pool.query("DELETE FROM consent_records");
  await pool.query("DELETE FROM users");

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-auth-test-"));
  const config = {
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
  };
  const { app, db, baseUrl } = await startBackend(config);
  const email = `phase15-${crypto.randomUUID()}@example.test`;

  const register = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Phase Fifteen Learner",
      email,
      password: "CorrectHorseBattery!",
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });

  assert.equal(register.status, 201);

  const login = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "CorrectHorseBattery!" }),
  });
  assert.equal(login.status, 200);
  const cookies = cookieHeader(login);
  assert.match(cookies, /edtech_session=/);
  assert.match(cookies, /edtech_csrf=/);

  const me = await fetch(`${baseUrl}/api/v1/users/me`, {
    headers: { Cookie: cookies },
  });
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.email, email);

  const reset = await fetch(`${baseUrl}/api/v1/auth/password-reset/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  assert.equal(reset.status, 202);
  const resetBody = await reset.json();
  assert.equal(resetBody.delivery.mode, "development");
  assert.ok(resetBody.delivery.token);

  const confirm = await fetch(`${baseUrl}/api/v1/auth/password-reset/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: resetBody.delivery.token,
      password: "AnotherSecurePassword!",
    }),
  });
  assert.equal(confirm.status, 200);

  const oldLogin = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "CorrectHorseBattery!" }),
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "AnotherSecurePassword!" }),
  });
  assert.equal(newLogin.status, 200);

  const csrfToken = cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const logoutCookies = cookieHeader(newLogin);
  const logout = await fetch(`${baseUrl}/api/v1/auth/sessions/current`, {
    method: "DELETE",
    headers: {
      Cookie: logoutCookies,
      "X-CSRF-Token": logoutCookies.match(/edtech_csrf=([^;]+)/)?.[1] || csrfToken || "",
    },
  });
  assert.equal(logout.status, 204);
});

testOnBackends("password reset requests do not reveal account existence when email delivery fails", async (_t, { pool, startBackend }) => {
  const member = await createMember(pool, { role: "learner" });
  const config = testConfig({
    nodeEnv: "production",
    emailDeliveryMode: "smtp",
  });
  const { baseUrl } = await startBackend(config, {
    email: {
      async send() {
        throw Object.assign(new Error("sensitive provider message"), { code: "ECONNREFUSED" });
      },
    },
    mediaStorage: createTestAzureMediaStorage(config),
  });

  async function requestReset(email) {
    return fetch(`${baseUrl}/api/v1/auth/password-reset/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
  }

  const existing = await requestReset(member.email);
  const unknown = await requestReset("missing@example.test");
  assert.equal(existing.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(await existing.json(), await unknown.json());
  assert.equal(Number((await pool.query(
    "SELECT count(*) AS count FROM password_reset_tokens WHERE user_id=$1",
    [member.userId],
  )).rows[0].count), 1);
});

testOnBackends("organisation membership cannot be used cross-tenant", async (t, { pool, startBackend }) => {

  const orgA = await pool.query(
    "INSERT INTO organisations (name, slug) VALUES ('School A', $1) ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name RETURNING id",
    [`school-a-${crypto.randomUUID()}`],
  );
  const orgB = await pool.query(
    "INSERT INTO organisations (name, slug) VALUES ('School B', $1) ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name RETURNING id",
    [`school-b-${crypto.randomUUID()}`],
  );
  const role = await pool.query("SELECT id FROM roles WHERE name='organisation_admin'");
  const email = `cross-tenant-${crypto.randomUUID()}@example.test`;
  const passwordHash = await import("bcryptjs").then(({ default: bcrypt }) =>
    bcrypt.hash("CrossTenantPassword!", 12),
  );
  const user = await pool.query(`
    INSERT INTO users
      (email, password_hash, display_name, status)
    VALUES ($1, $2, 'Cross Tenant Admin', 'active')
    ON CONFLICT (email) DO UPDATE SET display_name=EXCLUDED.display_name
    RETURNING id
  `, [email, passwordHash]);
  await pool.query(`
    INSERT INTO organisation_memberships
      (organisation_id, user_id, role_id, status)
    VALUES ($1, $2, $3, 'active')
  `, [orgA.rows[0].id, user.rows[0].id, role.rows[0].id]);

  assert.notEqual(orgA.rows[0].id, orgB.rows[0].id);
  const membership = await pool.query(
    "SELECT organisation_id, role_id FROM organisation_memberships WHERE user_id=$1",
    [user.rows[0].id],
  );
  assert.equal(membership.rows[0].organisation_id, orgA.rows[0].id);

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-cross-tenant-"));
  const config = {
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
  };
  const { app, db, baseUrl } = await startBackend(config);

  const login = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "CrossTenantPassword!" }),
  });
  assert.equal(login.status, 200);
  const cookies = cookieHeader(login);
  const csrf = cookies.match(/edtech_csrf=([^;]+)/)?.[1];

  const crossTenant = await fetch(`${baseUrl}/api/v1/memberships`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookies,
      "X-CSRF-Token": csrf,
    },
    body: JSON.stringify({
      organisationId: orgB.rows[0].id,
      email: `learner-${crypto.randomUUID()}@example.test`,
      role: "learner",
    }),
  });
  assert.equal(crossTenant.status, 403);
});
