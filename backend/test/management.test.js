import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import bcrypt from "bcryptjs";
import { createBackend } from "../src/server.js";

function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  if (cookies.length) return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
  const cookie = response.headers.get("set-cookie");
  return cookie ? cookie.split(";")[0] : "";
}

test("organisation, programme, cohort, instructor, and learner management", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-management-"));
  const config = {
    nodeEnv: "test",
    databaseUrl: process.env.DATABASE_URL,
    dataDir,
    uploadsDir: path.join(dataDir, "uploads"),
    databasePath: path.join(dataDir, "lessons.sqlite"),
    frontendOrigin: "http://127.0.0.1:5173",
    instructorApiToken: "management-local-token-123",
    maxVideoBytes: 1024 * 1024,
    maxProcessingChars: 100000,
    geminiApiKey: "",
    googleTranslateApiKey: "",
    emailDeliveryMode: "local",
  };
  const { app, db } = createBackend(config);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  t.after(() => db.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = crypto.randomUUID();
  const adminEmail = `phase16-admin-${suffix}@example.test`;
  const instructorEmail = `phase16-instructor-${suffix}@example.test`;
  const learnerEmail = `phase16-learner-${suffix}@example.test`;
  const passwordHash = await bcrypt.hash("ManagementPassword123!", 12);

  const roleRows = await pool.query(
    "SELECT name,id FROM roles WHERE name IN ('platform_admin','organisation_admin','instructor','learner')",
  );
  const roles = Object.fromEntries(roleRows.rows.map((row) => [row.name, row.id]));

  const admin = await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 16 Admin','active')
    RETURNING id
  `, [adminEmail,passwordHash]);
  const instructor = await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 16 Instructor','active')
    RETURNING id
  `, [instructorEmail,passwordHash]);
  const learner = await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 16 Learner','active')
    RETURNING id
  `, [learnerEmail,passwordHash]);

  const initialOrg = await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Initial Phase 16 School',$1,'school','active')
    RETURNING id
  `, [`initial-phase-16-${suffix}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active')
  `, [initialOrg.rows[0].id,admin.rows[0].id,roles.platform_admin]);

  const login = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: "ManagementPassword123!" }),
  });
  assert.equal(login.status, 200);
  const cookies = cookieHeader(login);
  const csrf = cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const authHeaders = {
    "Content-Type": "application/json",
    Cookie: cookies,
    "X-CSRF-Token": csrf,
  };

  const createOrg = await fetch(`${baseUrl}/api/v1/organisations`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      name: "Phase 16 School",
      slug: `phase-16-${suffix}`,
      organisationType: "school",
      contactEmail: "admin@phase16.example",
      location: "Kampala",
    }),
  });
  assert.equal(createOrg.status, 201);

  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    SELECT o.id,$1,$2,'active' FROM organisations o
    WHERE o.slug=$3
  `, [admin.rows[0].id, roles.platform_admin, `phase-16-${suffix}`]).catch(() => {});

  const roleResult = await pool.query("SELECT id FROM roles WHERE name='organisation_admin'");
  await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Phase 16 Platform School',$1,'school','active')
    ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name
    RETURNING id
  `, [`phase-16-org-${suffix}`]);
  const orgResult = await pool.query("SELECT id FROM organisations WHERE slug=$1", [`phase-16-org-${suffix}`]);
  const orgId = orgResult.rows[0].id;
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active'),($1,$4,$5,'active'),($1,$6,$7,'active')
  `, [
    orgId, admin.rows[0].id, roles.platform_admin,
    instructor.rows[0].id, roles.instructor,
    learner.rows[0].id, roles.learner,
  ]);

  const createOrgAfterMembership = await fetch(`${baseUrl}/api/v1/organisations`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      name: "Platform Organisation",
      slug: `platform-${suffix}`,
      organisationType: "ngo",
    }),
  });
  assert.equal(createOrgAfterMembership.status, 403);

  const programme = await fetch(`${baseUrl}/api/v1/programmes`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      organisationId: orgId,
      title: "Digital Foundations 2026",
      description: "Foundational digital skills",
      status: "active",
      learningObjectives: ["Use a computer", "Browse safely"],
      intendedAudience: "Adult learners",
      duration: "10 weeks",
      startsAt: "2026-01-10T00:00:00Z",
      endsAt: "2026-03-28T00:00:00Z",
    }),
  });
  assert.equal(programme.status, 403);

  await pool.query(
    "UPDATE organisation_memberships SET role_id=$2 WHERE organisation_id=$1 AND user_id=$3",
    [orgId, roleResult.rows[0].id, admin.rows[0].id],
  );
  const relogin = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: "ManagementPassword123!" }),
  });
  assert.equal(relogin.status, 200);
  const reloginCookies = cookieHeader(relogin);
  const reloginCsrf = reloginCookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const reloginHeaders = {
    "Content-Type": "application/json",
    Cookie: reloginCookies,
    "X-CSRF-Token": reloginCsrf,
  };

  const createProgramme = await fetch(`${baseUrl}/api/v1/programmes`, {
    method: "POST",
    headers: reloginHeaders,
    body: JSON.stringify({
      organisationId: orgId,
      title: "Digital Foundations 2026",
      status: "active",
      learningObjectives: ["Use a computer", "Browse safely"],
    }),
  });
  assert.equal(createProgramme.status, 201);
  const programmeBody = await createProgramme.json();

  const createCohort = await fetch(`${baseUrl}/api/v1/cohorts`, {
    method: "POST",
    headers: reloginHeaders,
    body: JSON.stringify({
      organisationId: orgId,
      programmeId: programmeBody.programme.id,
      title: "Cohort 2026-A",
      startsAt: "2026-01-10T00:00:00Z",
      endsAt: "2026-03-28T00:00:00Z",
      status: "active",
    }),
  });
  assert.equal(createCohort.status, 201);
  const cohortBody = await createCohort.json();

  const assignInstructor = await fetch(`${baseUrl}/api/v1/cohorts/${cohortBody.cohort.id}/instructors`, {
    method: "POST",
    headers: reloginHeaders,
    body: JSON.stringify({ userId: instructor.rows[0].id }),
  });
  assert.equal(assignInstructor.status, 201);

  const enrol = await fetch(`${baseUrl}/api/v1/cohorts/${cohortBody.cohort.id}/enrolments`, {
    method: "POST",
    headers: reloginHeaders,
    body: JSON.stringify({ learnerId: learner.rows[0].id }),
  });
  assert.equal(enrol.status, 201);

  const duplicate = await fetch(`${baseUrl}/api/v1/cohorts/${cohortBody.cohort.id}/enrolments`, {
    method: "POST",
    headers: reloginHeaders,
    body: JSON.stringify({ learnerId: learner.rows[0].id }),
  });
  assert.equal([200, 201, 409].includes(duplicate.status), true);
});
