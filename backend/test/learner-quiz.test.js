import assert from "node:assert/strict";
import { createCourseModule, createMember, signIn, testConfig, testOnBackends, lessonCourseId } from "./helpers/backend.js";
import { processedLesson, publishThroughReview, textLesson } from "./helpers/lessons.js";

function call(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

testOnBackends("learners see lessons assigned to their class and get server-scored quizzes", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  const student = await createMember(pool, { role: "learner", organisationId: orgId, name: "Amina" });
  const bystander = await createMember(pool, { role: "learner", organisationId: orgId });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const other = await signIn(baseUrl, bystander.email);

  const lessonId = await processedLesson({ db, pool, config, organisationId: orgId });
  const classId = (await (await call(baseUrl, "POST", "/api/v1/classes", teacher.headers, { title: "Group A", courseId: await lessonCourseId(pool, lessonId) })).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, { email: student.email });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, teacher.headers);

  const list = async (session) => (await (await call(baseUrl, "GET", "/api/learner/lessons", session.headers)).json()).lessons;
  assert.deepEqual(await list(learner), [], "unpublished lessons stay hidden");
  assert.equal((await call(baseUrl, "GET", "/api/learner/lessons", {})).status, 401);

  await publishThroughReview({ pool, baseUrl, organisationId: instructor.organisationId, instructorHeaders: teacher.headers, lessonId });
  const [assigned] = await list(learner);
  assert.equal(assigned.id, lessonId);
  assert.deepEqual(assigned.classes, [{ id: classId, title: "Group A" }]);
  assert.equal(assigned.bestScore, null);
  assert.deepEqual(await list(other), []);
  assert.equal((await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, other.headers)).status, 404);
  const video = await fetch(`${baseUrl}/api/learner/lessons/${lessonId}/video`, {
    headers: { ...learner.headers, Range: "bytes=0-2" },
  });
  assert.equal(video.status, 206);
  assert.equal(video.headers.get("content-range"), "bytes 0-2/4");
  assert.deepEqual([...new Uint8Array(await video.arrayBuffer())], [0x1a, 0x45, 0xdf]);

  const detail = await (await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, learner.headers)).json();
  assert.equal(detail.lesson.contentVersion, "1");
  assert.deepEqual(detail.lesson.content.en.quiz[0], {
    question: "What should you inspect?",
    options: ["The link", "Nothing"],
  });
  assert.equal("correctAnswerIndex" in detail.lesson.content.lg.quiz[0], false);

  const invalid = await call(baseUrl, "POST", `/api/learner/lessons/${lessonId}/quiz-attempts`, learner.headers, { answers: [5] });
  assert.equal(invalid.status, 400);

  const wrong = await call(baseUrl, "POST", `/api/learner/lessons/${lessonId}/quiz-attempts`, learner.headers, { answers: [1] });
  assert.equal(wrong.status, 201);
  const wrongResult = await wrong.json();
  assert.equal(wrongResult.attempt.percentage, 0);
  assert.equal(wrongResult.results[0].correctAnswerIndex, 0);
  assert.equal(wrongResult.results[0].explanation, "Inspect the link before opening it.");

  const right = await (await call(baseUrl, "POST", `/api/learner/lessons/${lessonId}/quiz-attempts`, learner.headers, {
    answers: [0], language: "lg",
  })).json();
  assert.equal(right.attempt.percentage, 100);
  assert.equal(right.attempt.language, "lg");
  assert.equal(right.bestScore.percentage, 100);
  assert.equal(right.attemptCount, 2);
  assert.deepEqual((await list(learner))[0].bestScore, { percentage: 100, attempts: 2 });

  const classResults = await (await call(baseUrl, "GET", `/api/v1/classes/${classId}/results`, teacher.headers)).json();
  assert.equal(classResults.students.length, 1);
  assert.equal(classResults.students[0].name, "Amina");
  assert.equal(classResults.students[0].scores[lessonId].bestPercentage, 100);
  assert.equal(classResults.students[0].scores[lessonId].attempts, 2);

  const lessonResults = await (await call(baseUrl, "GET", `/api/instructor/lessons/${lessonId}/results`, teacher.headers)).json();
  assert.deepEqual(lessonResults.learners.map((row) => [row.email, row.bestPercentage, row.attempts]), [[student.email, 100, 2]]);
  assert.equal((await call(baseUrl, "GET", `/api/instructor/lessons/${lessonId}/results`, learner.headers)).status, 404);

  const memberId = (await (await call(baseUrl, "GET", `/api/v1/classes/${classId}`, teacher.headers)).json())
    .class.students[0].id;
  await call(baseUrl, "DELETE", `/api/v1/classes/${classId}/students/${memberId}`, teacher.headers);
  assert.equal((await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, learner.headers)).status, 404);
  assert.equal((await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}/subtitles/en.vtt`, learner.headers)).status, 404);
});

testOnBackends("learners can use selected local-language quizzes and subtitles", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const student = await createMember(pool, {
    role: "learner",
    organisationId: instructor.organisationId,
  });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const lessonId = await processedLesson({
    db,
    pool,
    config,
    organisationId: instructor.organisationId,
    targetLanguages: ["ach"],
  });
  const classId = (await (await call(
    baseUrl,
    "POST",
    "/api/v1/classes",
    teacher.headers,
    { title: "Acholi group", courseId: await lessonCourseId(pool, lessonId) },
  )).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, {
    email: student.email,
  });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, teacher.headers);
  await publishThroughReview({
    pool,
    baseUrl,
    organisationId: instructor.organisationId,
    instructorHeaders: teacher.headers,
    lessonId,
  });

  const detail = await (await call(
    baseUrl,
    "GET",
    `/api/learner/lessons/${lessonId}`,
    learner.headers,
  )).json();
  assert.equal(detail.lesson.content.ach.title, "ach:Safe browsing");

  const attempt = await call(
    baseUrl,
    "POST",
    `/api/learner/lessons/${lessonId}/quiz-attempts`,
    learner.headers,
    { answers: [0], language: "ach" },
  );
  assert.equal(attempt.status, 201);
  assert.equal((await attempt.json()).attempt.language, "ach");

  const subtitles = await call(
    baseUrl,
    "GET",
    `/api/learner/lessons/${lessonId}/subtitles/ach.vtt`,
    learner.headers,
  );
  assert.equal(subtitles.status, 200);
  assert.equal(await subtitles.text(), "WEBVTT");
});

testOnBackends("offline packages carry the published lesson without quiz answers", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const student = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const outsider = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const teacher = await signIn(baseUrl, instructor.email);
  const lessonId = await processedLesson({ db, pool, config, organisationId: instructor.organisationId });
  const classId = (await (await call(baseUrl, "POST", "/api/v1/classes", teacher.headers, { title: "Group B", courseId: await lessonCourseId(pool, lessonId) })).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, { email: student.email });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, teacher.headers);
  await publishThroughReview({ pool, baseUrl, organisationId: instructor.organisationId, instructorHeaders: teacher.headers, lessonId });
  await call(baseUrl, "PATCH", `/api/instructor/lessons/${lessonId}`, teacher.headers, { title: "Unpublished draft title" });

  const learner = await signIn(baseUrl, student.email);
  const download = await call(baseUrl, "POST", "/api/v1/offline-content/download", learner.headers, { lessonId });
  assert.equal(download.status, 201);
  const { package: offline } = await download.json();
  assert.equal(offline.contentVersion, "1");
  assert.equal(offline.lesson.content.en.quiz[0].question, "What should you inspect?");
  assert.equal("correctAnswerIndex" in offline.lesson.content.en.quiz[0], false);

  const other = await signIn(baseUrl, outsider.email);
  const blocked = await call(baseUrl, "POST", "/api/v1/offline-content/download", other.headers, { lessonId });
  assert.equal(blocked.status, 404);
});

testOnBackends("text lessons without video go through review and open for learners without a player", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  const student = await createMember(pool, { role: "learner", organisationId: orgId });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const { moduleId } = await createCourseModule(pool, { organisationId: orgId });
  const lesson = await db.createTextLesson({ moduleId, title: "Safe browsing", content: textLesson(), createdBy: instructor.userId });
  assert.equal(lesson.status, "processing_complete");
  assert.equal(lesson.review.status, "draft");

  const edited = await call(baseUrl, "PATCH", `/api/instructor/lessons/${lesson.id}`, teacher.headers, { content: textLesson("Look first") });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).lesson.has_video, false);
  const classId = (await (await call(baseUrl, "POST", "/api/v1/classes", teacher.headers, { title: "Group T", courseId: await lessonCourseId(pool, lesson.id) })).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, { email: student.email });
  assert.equal((await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lesson.id}`, teacher.headers)).status, 200);
  await publishThroughReview({ pool, baseUrl, organisationId: orgId, instructorHeaders: teacher.headers, lessonId: lesson.id });

  const opened = await call(baseUrl, "GET", `/api/learner/lessons/${lesson.id}`, learner.headers);
  assert.equal(opened.status, 200);
  const payload = (await opened.json()).lesson;
  assert.equal(payload.videoUrl, null);
  assert.equal(payload.content.en.sections[0].heading, "Look first");
  assert.equal("startTime" in payload.content.en.sections[0], false);
  const quiz = await call(baseUrl, "POST", `/api/learner/lessons/${lesson.id}/quiz-attempts`, learner.headers, { language: "en", answers: [0] });
  assert.equal(quiz.status, 201);
  assert.equal((await quiz.json()).attempt.percentage, 100);
});
