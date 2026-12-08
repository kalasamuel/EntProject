import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runMigrations } from "../src/migrations.js";
import { backends } from "./helpers/databases.js";
import { createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";
import { processedLesson } from "./helpers/lessons.js";
import {
  LESSON_LANGUAGES,
  UI_LOCALES,
  languagesNeedingOwnApproval,
} from "../src/languages.js";
import { SUNBIRD_TARGET_LANGUAGES } from "../src/providers/sunbird-translate.js";

test("the shared language lists hold the website and lesson languages", () => {
  assert.deepEqual(UI_LOCALES, ["en", "lg", "sw", "nyn", "xog", "nyo"]);
  assert.deepEqual(LESSON_LANGUAGES, ["en", "lg", "ach", "teo", "nyn", "xog", "lgg", "sw", "nyo"]);
  assert.equal(SUNBIRD_TARGET_LANGUAGES.sw.sunbirdCode, "swa");
  assert.equal(SUNBIRD_TARGET_LANGUAGES.nyo.sunbirdCode, "nyo");
  assert.equal(SUNBIRD_TARGET_LANGUAGES.lg.sunbirdCode, "lug");
  assert.equal(Object.hasOwn(SUNBIRD_TARGET_LANGUAGES, "cgg"), false);
  assert.deepEqual(languagesNeedingOwnApproval({ en: {}, lg: {}, ach: {}, sw: {}, nyo: {} }), ["sw", "nyo"]);
});

testOnBackends("migration 031 widens language checks and adds per-language approvals", async (_t, { pool }) => {
  const user = await createMember(pool, { role: "learner" });
  for (const locale of UI_LOCALES) {
    await pool.query("UPDATE users SET locale=$2 WHERE id=$1", [user.userId, locale]);
  }
  await assert.rejects(pool.query("UPDATE users SET locale='cgg' WHERE id=$1", [user.userId]));
  await assert.rejects(pool.query("UPDATE users SET locale='fr' WHERE id=$1", [user.userId]));

  await pool.query(
    "INSERT INTO approved_translation_glossary (language,term,approved_translation) VALUES ('sw','Password','Nenosiri')",
  );
  await assert.rejects(pool.query(
    "INSERT INTO approved_translation_glossary (language,term,approved_translation) VALUES ('fr','Password','Mot de passe')",
  ));

  const tables = await pool.query(pool.dialect === "sqlite"
    ? "SELECT name FROM sqlite_master WHERE type='table' AND name='lesson_language_approvals'"
    : "SELECT table_name AS name FROM information_schema.tables WHERE table_schema=$1 AND table_name='lesson_language_approvals'",
  pool.dialect === "sqlite" ? [] : [pool.schema]);
  assert.equal(tables.rows.length, 1);
});

for (const backend of backends) {
  test(`migration 031 keeps existing rows and their links [${backend.name}]`, {
    skip: backend.skip && "TEST_DATABASE_URL is not set",
  }, async (t) => {
    const readdirSync = fs.readdirSync;
    fs.readdirSync = (directory, ...rest) => readdirSync(directory, ...rest)
      .filter((name) => typeof name !== "string" || !name.startsWith("031_"));
    let pool;
    try {
      pool = await backend.create();
    } finally {
      fs.readdirSync = readdirSync;
    }
    t.after(() => pool.end());
    const member = await createMember(pool, { role: "learner" });
    await pool.query("UPDATE users SET locale='lg' WHERE id=$1", [member.userId]);
    await pool.query("INSERT INTO user_profiles (user_id) VALUES ($1)", [member.userId]);

    await runMigrations(pool);

    const user = await pool.query("SELECT locale FROM users WHERE id=$1", [member.userId]);
    assert.equal(user.rows[0].locale, "lg");
    const profiles = await pool.query("SELECT user_id FROM user_profiles WHERE user_id=$1", [member.userId]);
    assert.equal(profiles.rows.length, 1);
    const memberships = await pool.query("SELECT id FROM organisation_memberships WHERE user_id=$1", [member.userId]);
    assert.equal(memberships.rows.length, 1);
    await pool.query("UPDATE users SET locale='nyo' WHERE id=$1", [member.userId]);
    if (pool.dialect === "sqlite") {
      assert.deepEqual((await pool.query("PRAGMA foreign_key_check")).rows, []);
      assert.equal((await pool.query("PRAGMA foreign_keys")).rows[0].foreign_keys, 1);
    }
    // Foreign keys still cascade from the rebuilt users table.
    await pool.query("DELETE FROM users WHERE id=$1", [member.userId]);
    const orphaned = await pool.query("SELECT user_id FROM user_profiles WHERE user_id=$1", [member.userId]);
    assert.equal(orphaned.rows.length, 0);
  });
}

testOnBackends("profiles accept every website language", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend();
  const member = await createMember(pool, { role: "learner" });
  const session = await signIn(baseUrl, member.email);
  const save = async (locale) => (await (await fetch(`${baseUrl}/api/v1/users/me`, {
    method: "PATCH",
    headers: session.json,
    body: JSON.stringify({ name: "Amina", locale }),
  })).json()).locale;
  for (const locale of UI_LOCALES) {
    assert.equal(await save(locale), locale);
  }
  assert.equal(await save("cgg"), "en");
  const stored = await pool.query("SELECT locale FROM users WHERE id=$1", [member.userId]);
  assert.equal(stored.rows[0].locale, "en");
});

testOnBackends("translation drafts accept the new lesson languages", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const admin = await createMember(pool, { role: "organisation_admin" });
  const lessonId = await processedLesson({ db, pool, config, organisationId: admin.organisationId });
  const session = await signIn(baseUrl, admin.email);
  const send = (method, path, body) => fetch(`${baseUrl}/api/v1/lessons/${lessonId}/translations${path}`, {
    method,
    headers: session.json,
    body: JSON.stringify(body),
  });

  const created = await send("POST", "", { language: "sw", content: { title: "Kuvinjari salama" } });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).translation.language, "sw");
  const updated = await send("PATCH", "/sw", { status: "approved" });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).translation.status, "approved");

  for (const language of ["cgg", "fr", ""]) {
    const rejected = await send("POST", "", { language, content: {} });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /sw/);
  }
  assert.equal((await send("PATCH", "/cgg", { status: "approved" })).status, 400);
});

testOnBackends("each new lesson language is approved on its own before publishing", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  const admin = await createMember(pool, { role: "organisation_admin", organisationId: orgId });
  const outsider = await createMember(pool, { role: "organisation_admin" });
  const lessonId = await processedLesson({
    db,
    pool,
    config,
    organisationId: orgId,
    createdBy: instructor.userId,
    targetLanguages: ["lg", "sw", "nyo"],
  });
  const teacher = await signIn(baseUrl, instructor.email);
  const reviewer = await signIn(baseUrl, admin.email);
  const stranger = await signIn(baseUrl, outsider.email);
  const post = (session, path, body = {}) => fetch(`${baseUrl}/api/v1/lessons/${lessonId}${path}`, {
    method: "POST",
    headers: session.json,
    body: JSON.stringify(body),
  });
  const waiting = async () => (await (await fetch(`${baseUrl}/api/v1/organisations/${orgId}/lessons/review`, {
    headers: reviewer.headers,
  })).json()).waiting[0];

  assert.equal((await post(teacher, "/languages/sw/approval")).status, 403);
  assert.equal((await post(stranger, "/languages/sw/approval")).status, 403);

  const submitted = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}/submit`, {
    method: "POST",
    headers: teacher.json,
  });
  assert.equal(submitted.status, 200);
  assert.deepEqual((await waiting()).review.languageApprovals, { sw: false, nyo: false });

  assert.equal((await post(reviewer, "/reviews", { reviewType: "educational", decision: "approved" })).status, 201);
  assert.equal((await post(reviewer, "/reviews", { reviewType: "language", decision: "approved" })).status, 201);
  const blocked = await post(reviewer, "/publish");
  assert.equal(blocked.status, 409);
  assert.deepEqual((await blocked.json()).missingLanguages, ["sw", "nyo"]);

  for (const language of ["en", "lg", "cgg"]) {
    assert.equal((await post(reviewer, `/languages/${language}/approval`)).status, 400);
  }
  assert.equal((await post(reviewer, "/languages/ach/approval")).status, 409);

  const approved = await post(reviewer, "/languages/sw/approval", { comments: "Checked by a Swahili speaker." });
  assert.equal(approved.status, 201);
  assert.equal((await approved.json()).approval.language, "sw");
  assert.deepEqual((await waiting()).review.languageApprovals, { sw: true, nyo: false });
  const stillBlocked = await post(reviewer, "/publish");
  assert.equal(stillBlocked.status, 409);
  assert.deepEqual((await stillBlocked.json()).missingLanguages, ["nyo"]);

  assert.equal((await post(reviewer, "/languages/nyo/approval")).status, 201);
  assert.equal((await post(reviewer, "/languages/nyo/approval")).status, 201);
  assert.equal((await post(reviewer, "/publish")).status, 200);
  assert.ok(await db.getPublishedLesson(lessonId));

  const record = await pool.query(`
    SELECT pr.approval_snapshot FROM publication_records pr
    JOIN lesson_versions lv ON lv.id=pr.lesson_version_id
    WHERE lv.lesson_id=$1
  `, [lessonId]);
  const snapshot = typeof record.rows[0].approval_snapshot === "string"
    ? JSON.parse(record.rows[0].approval_snapshot)
    : record.rows[0].approval_snapshot;
  assert.deepEqual(Object.keys(snapshot.languageApprovedAt).sort(), ["nyo", "sw"]);
  assert.ok(snapshot.lugandaApprovedAt);
});

testOnBackends("Luganda-only lessons publish without per-language approvals", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const admin = await createMember(pool, { role: "organisation_admin" });
  const lessonId = await processedLesson({ db, pool, config, organisationId: admin.organisationId });
  const reviewer = await signIn(baseUrl, admin.email);
  const post = (path, body = {}) => fetch(`${baseUrl}/api/v1/lessons/${lessonId}${path}`, {
    method: "POST",
    headers: reviewer.json,
    body: JSON.stringify(body),
  });
  assert.deepEqual((await db.getLesson(lessonId)).review.languageApprovals, {});
  assert.equal((await post("/reviews", { reviewType: "educational", decision: "approved" })).status, 201);
  assert.equal((await post("/publish")).status, 409);
  assert.equal((await post("/reviews", { reviewType: "language", decision: "approved" })).status, 201);
  assert.equal((await post("/publish")).status, 200);
  const version = await pool.query(
    "SELECT luganda_approved_at FROM lesson_versions WHERE lesson_id=$1",
    [lessonId],
  );
  assert.ok(version.rows[0].luganda_approved_at);
  const approvals = await pool.query("SELECT count(*) AS count FROM lesson_language_approvals");
  assert.equal(Number(approvals.rows[0].count), 0);
});
