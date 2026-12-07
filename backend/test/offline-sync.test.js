import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createMember, signIn, testConfig, testOnBackends, lessonCourseId } from "./helpers/backend.js";
import { processedLesson, publishThroughReview } from "./helpers/lessons.js";

function call(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

testOnBackends("offline sync enforces CSRF, versions, revisions, entitlements, and provisional quizzes", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const learner = await createMember(pool, {
    role: "learner",
    organisationId: instructor.organisationId,
  });
  const instructorSession = await signIn(baseUrl, instructor.email);
  const lessonId = await processedLesson({
    db,
    pool,
    config,
    organisationId: instructor.organisationId,
  });
  const imagePath = path.join(config.uploadsDir, "offline-resource.png");
  fs.writeFileSync(imagePath, Buffer.from("offline-image"));
  const approvedMedia = await pool.query(`
    INSERT INTO lesson_media
      (lesson_id,media_type,storage_key,original_path,content_type,size_bytes,
       role,language,approved_at)
    VALUES ($1,'image','offline-resource.png',$2,'image/png',13,'image','en',now())
    RETURNING id
  `, [lessonId, imagePath]);
  await pool.query(`
    INSERT INTO lesson_media
      (lesson_id,media_type,storage_key,original_path,content_type,size_bytes,
       role,language)
    VALUES ($1,'download','unapproved.pdf','unapproved.pdf','application/pdf',20,'download','en')
  `, [lessonId]);
  const classResponse = await call(
    baseUrl,
    "POST",
    "/api/v1/classes",
    instructorSession.headers,
    { title: "Offline group", courseId: await lessonCourseId(pool, lessonId) },
  );
  assert.equal(classResponse.status, 201);
  const classId = (await classResponse.json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, instructorSession.headers, {
    email: learner.email,
  });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, instructorSession.headers);
  await publishThroughReview({
    pool,
    baseUrl,
    organisationId: instructor.organisationId,
    instructorHeaders: instructorSession.headers,
    lessonId,
  });
  const learnerSession = await signIn(baseUrl, learner.email);
  const download = await call(baseUrl, "POST", "/api/v1/offline-content/download", learnerSession.headers, { lessonId });
  assert.equal(download.status, 201);
  const { package: lessonPackage } = await download.json();
  assert.equal(lessonPackage.contentVersion, "1");
  assert.equal(lessonPackage.lesson.content.en.quiz[0].correctAnswerIndex, undefined);
  assert.equal(lessonPackage.lesson.contentVersion, "1");
  assert.deepEqual(lessonPackage.assets.map((asset) => asset.id), [approvedMedia.rows[0].id]);
  const resource = await call(
    baseUrl,
    "GET",
    lessonPackage.assets[0].url,
    learnerSession.headers,
  );
  assert.equal(resource.status, 200);
  assert.equal(await resource.text(), "offline-image");

  const endpoint = "/api/v1/offline-sync/changes";
  const deviceId = "device-test-37";
  const change = {
    activityId: "activity-progress-1",
    type: "lesson_progress",
    lessonId,
    progress: 100,
    contentVersion: lessonPackage.contentVersion,
  };
  const noCsrf = await call(baseUrl, "POST", endpoint, { Cookie: learnerSession.headers.Cookie }, {
    deviceId,
    baseRevision: 0,
    changes: [change],
  });
  assert.equal(noCsrf.status, 403);

  const first = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 0,
    changes: [change],
  });
  assert.equal(first.status, 200);
  const firstPayload = await first.json();
  assert.equal(firstPayload.revision, 1);
  assert.equal(firstPayload.results[0].status, "synchronised");

  const duplicate = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 0,
    changes: [change],
  });
  assert.equal(duplicate.status, 200);
  const duplicatePayload = await duplicate.json();
  assert.equal(duplicatePayload.duplicate, true);
  assert.equal(duplicatePayload.results[0].activityId, change.activityId);
  assert.equal(duplicatePayload.revision, 1);

  const secondDevice = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId: "device-test-37b",
    baseRevision: 0,
    changes: [change],
  });
  assert.equal(secondDevice.status, 200);
  assert.equal((await secondDevice.json()).revision, 1);
  const eventCount = await pool.query(
    "SELECT count(*) AS count FROM learning_events WHERE dedupe_key=$1",
    [`offline-activity:${change.activityId}`],
  );
  assert.equal(Number(eventCount.rows[0].count), 1);

  const stale = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 0,
    changes: [{ ...change, activityId: "activity-stale" }],
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, "STALE_BASE_REVISION");

  const updatedContent = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 1,
    changes: [{
      ...change,
      activityId: "activity-outdated-content",
      contentVersion: "0",
    }],
  });
  assert.equal(updatedContent.status, 200);
  assert.equal((await updatedContent.json()).conflicts[0].code, "CONTENT_VERSION_UPDATED");

  const quiz = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 2,
    changes: [{
      activityId: "activity-quiz-1",
      type: "quiz_attempt",
      lessonId,
      contentVersion: lessonPackage.contentVersion,
      responses: { answers: [0], language: "en" },
    }],
  });
  assert.equal(quiz.status, 200);
  assert.equal((await quiz.json()).results[0].status, "provisional_pending_validation");
  const provisional = await pool.query(`
    SELECT provisional,sync_status,lesson_id,content_version
    FROM offline_quiz_attempts
    WHERE learner_id=$1 AND client_activity_id='activity-quiz-1'
  `, [learner.userId]);
  assert.equal(provisional.rows[0].provisional, true);
  assert.equal(provisional.rows[0].sync_status, "pending");
  assert.equal(provisional.rows[0].lesson_id, lessonId);
  const scored = await pool.query(
    "SELECT id FROM lesson_quiz_attempts WHERE learner_id=$1 AND lesson_id=$2",
    [learner.userId, lessonId],
  );
  assert.equal(scored.rows.length, 0);

  const member = await pool.query(
    "SELECT id FROM class_members WHERE class_id=$1 AND learner_id=$2",
    [classId, learner.userId],
  );
  await pool.query("UPDATE class_members SET status='removed' WHERE id=$1", [member.rows[0].id]);
  const revoked = await call(baseUrl, "POST", endpoint, learnerSession.headers, {
    deviceId,
    baseRevision: 3,
    changes: [{ ...change, activityId: "activity-revoked-enrolment" }],
  });
  assert.equal(revoked.status, 200);
  assert.equal((await revoked.json()).conflicts[0].code, "NOT_ENROLLED");
});
