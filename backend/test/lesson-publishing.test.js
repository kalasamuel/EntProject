import assert from "node:assert/strict";
import { createCourseModule, createMember, signIn, testConfig, testOnBackends, lessonCourseId } from "./helpers/backend.js";
import { bilingualLesson, processedLesson, textLesson } from "./helpers/lessons.js";

testOnBackends("instructors can retry translation for one untranslated section field", async (_t, { pool, startBackend }) => {
  const translationRequests = [];
  const translator = {
    nameForLanguage: (language) => language === "lg" ? "gemini" : "sunbird",
    async translateMany(texts, { targetLanguage }) {
      translationRequests.push({ texts, targetLanguage });
      return texts.map((text) => `${targetLanguage}:${text}`);
    },
  };
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    providers: { translator },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const outsider = await createMember(pool, { role: "instructor" });
  const lessonId = await processedLesson({
    db,
    pool,
    config,
    organisationId: instructor.organisationId,
    createdBy: instructor.userId,
    targetLanguages: ["ach"],
  });
  const teacher = await signIn(baseUrl, instructor.email);
  const stranger = await signIn(baseUrl, outsider.email);
  const call = (session, method, path, body) => fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...session.headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const content = (await db.getLesson(lessonId)).content;
  content.ach.sections[0].heading = content.en.sections[0].heading;
  content.ach.sections[0].content = content.en.sections[0].content;
  assert.equal((await call(
    teacher,
    "PATCH",
    `/api/instructor/lessons/${lessonId}`,
    { content },
  )).status, 200);

  const heading = await call(
    teacher,
    "POST",
    `/api/instructor/lessons/${lessonId}/translate-field`,
    { language: "ach", sectionIndex: 0, field: "heading" },
  );
  assert.deepEqual(await heading.json(), { translation: "ach:Check links" });
  const sectionContent = await call(
    teacher,
    "POST",
    `/api/instructor/lessons/${lessonId}/translate-field`,
    { language: "ach", sectionIndex: 0, field: "content" },
  );
  assert.deepEqual(await sectionContent.json(), {
    translation: "ach:Inspect links before opening.",
  });
  assert.deepEqual(translationRequests, [
    { texts: ["Check links"], targetLanguage: "ach" },
    { texts: ["Inspect links before opening."], targetLanguage: "ach" },
  ]);

  const denied = await call(
    stranger,
    "POST",
    `/api/instructor/lessons/${lessonId}/translate-field`,
    { language: "ach", sectionIndex: 0, field: "heading" },
  );
  assert.equal(denied.status, 404);
  assert.equal(translationRequests.length, 2);
});

testOnBackends("instructors submit edited lessons for review and organisation admins publish them", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const instructor = await createMember(pool, { role: "instructor", name: "Grace Instructor" });
  const orgId = instructor.organisationId;
  const admin = await createMember(pool, { role: "organisation_admin", organisationId: orgId });
  const outsider = await createMember(pool, { role: "instructor" });
  const lessonId = await processedLesson({ db, pool, config, organisationId: orgId, createdBy: instructor.userId });
  const teacher = await signIn(baseUrl, instructor.email);
  const reviewer = await signIn(baseUrl, admin.email);
  const stranger = await signIn(baseUrl, outsider.email);
  const call = (session, method, path, body) => fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...session.headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const lesson = async () => (await (await call(teacher, "GET", `/api/instructor/lessons/${lessonId}`)).json()).lesson;
  const queue = async () => (await (await call(reviewer, "GET", `/api/v1/organisations/${orgId}/lessons/review`)).json());
  const review = (reviewType, decision, comments) =>
    call(reviewer, "POST", `/api/v1/lessons/${lessonId}/reviews`, { reviewType, decision, comments });
  const live = () => db.getPublishedLesson(lessonId);

  assert.equal((await lesson()).review.status, "draft");
  assert.equal(await live(), null);

  const mismatched = bilingualLesson("Edited");
  mismatched.lg.quiz[0].correctAnswerIndex = 1;
  assert.equal((await call(teacher, "PATCH", `/api/instructor/lessons/${lessonId}`, { content: mismatched })).status, 400);
  const edited = await call(teacher, "PATCH", `/api/instructor/lessons/${lessonId}`, {
    title: "Spotting fake links", content: bilingualLesson("Edited"),
  });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).lesson.content.en.sections[0].heading, "Edited");

  // Instructors cannot publish their own lessons.
  const selfPublish = await call(teacher, "PATCH", `/api/instructor/lessons/${lessonId}`, { status: "published" });
  assert.equal(selfPublish.status, 400);
  assert.match((await selfPublish.json()).error, /organisation admin/);
  assert.equal((await call(teacher, "POST", `/api/instructor/lessons/${lessonId}/publish`)).status, 404);
  assert.equal((await call(teacher, "POST", `/api/v1/lessons/${lessonId}/publish`)).status, 403);
  assert.equal((await call(teacher, "POST", `/api/v1/lessons/${lessonId}/reviews`, { reviewType: "educational", decision: "approved" })).status, 403);

  assert.deepEqual((await queue()).waiting, []);
  assert.equal((await call(stranger, "POST", `/api/instructor/lessons/${lessonId}/submit`)).status, 404);
  assert.equal((await call(teacher, "GET", `/api/v1/organisations/${orgId}/lessons/review`)).status, 403);

  const submitted = await call(teacher, "POST", `/api/instructor/lessons/${lessonId}/submit`);
  assert.equal(submitted.status, 200);
  assert.equal((await submitted.json()).lesson.review.status, "pending_educational_review");
  assert.equal((await call(teacher, "POST", `/api/instructor/lessons/${lessonId}/submit`)).status, 409);

  const [waiting] = (await queue()).waiting;
  assert.equal(waiting.id, lessonId);
  assert.equal(waiting.instructorName, "Grace Instructor");
  assert.equal(waiting.content.lg.sections[0].heading, "lg:Edited");

  // Changes requested go back to the instructor with the comment.
  assert.equal((await review("language", "changes_requested", "Use simpler Luganda words.")).status, 201);
  const returned = await lesson();
  assert.equal(returned.review.status, "changes_requested");
  assert.equal(returned.review.changesRequested, "Use simpler Luganda words.");
  assert.deepEqual((await queue()).waiting, []);

  await call(teacher, "PATCH", `/api/instructor/lessons/${lessonId}`, { content: bilingualLesson("Simpler") });
  assert.equal((await call(teacher, "POST", `/api/instructor/lessons/${lessonId}/submit`)).status, 200);
  assert.equal((await review("educational", "approved")).status, 201);
  assert.equal((await call(reviewer, "POST", `/api/v1/lessons/${lessonId}/publish`)).status, 409);
  assert.equal((await review("language", "approved")).status, 201);
  const approved = (await queue()).waiting[0];
  assert.equal(approved.review.englishApproved && approved.review.lugandaApproved, true);
  assert.equal((await call(reviewer, "POST", `/api/v1/lessons/${lessonId}/publish`)).status, 200);

  assert.equal((await live()).content.en.sections[0].heading, "Simpler");
  assert.equal((await lesson()).review.live, true);
  const afterPublish = await queue();
  assert.deepEqual(afterPublish.waiting, []);
  assert.deepEqual(afterPublish.published.map((item) => item.id), [lessonId]);

  // A new draft leaves the published version live until it is approved.
  await call(teacher, "PATCH", `/api/instructor/lessons/${lessonId}`, { content: bilingualLesson("Second draft") });
  const draft = await lesson();
  assert.equal(draft.has_unpublished_changes, true);
  assert.equal(draft.review.status, "draft");
  assert.equal((await live()).content.en.sections[0].heading, "Simpler");

  assert.equal((await call(reviewer, "POST", `/api/v1/lessons/${lessonId}/unpublish`)).status, 200);
  assert.equal(await live(), null);

  await call(teacher, "POST", `/api/instructor/lessons/${lessonId}/submit`);
  await review("educational", "approved");
  await review("language", "approved");
  assert.equal((await call(reviewer, "POST", `/api/v1/lessons/${lessonId}/publish`)).status, 200);
  assert.equal((await live()).content.en.sections[0].heading, "Second draft");
});

testOnBackends("only platform admins review and publish lessons in platform courses", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const lessonId = await processedLesson({ db, pool, config });
  const orgAdmin = await signIn(baseUrl, (await createMember(pool, { role: "organisation_admin" })).email);
  const learner = await signIn(baseUrl, (await createMember(pool, { role: "learner" })).email);
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const post = (session, path, body = {}) => fetch(`${baseUrl}/api/v1/lessons/${lessonId}${path}`, {
    method: "POST",
    headers: session.json,
    body: JSON.stringify(body),
  });

  for (const session of [orgAdmin, learner]) {
    assert.equal((await post(session, "/reviews", { reviewType: "educational", decision: "approved" })).status, 403);
    assert.equal((await post(session, "/publish")).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/v1/lessons/${lessonId}/translations`, { headers: session.headers })).status, 403);
  }
  assert.equal(await db.getPublishedLesson(lessonId), null);

  assert.equal((await post(platformAdmin, "/reviews", { reviewType: "educational", decision: "approved" })).status, 201);
  assert.equal((await post(platformAdmin, "/reviews", { reviewType: "language", decision: "approved" })).status, 201);
  assert.equal((await post(platformAdmin, "/publish")).status, 200);
  assert.ok(await db.getPublishedLesson(lessonId));
  assert.equal((await post(learner, "/unpublish")).status, 403);
});

testOnBackends("platform lessons are reviewed by platform admins and then assigned to classes by instructors", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const { moduleId } = await createCourseModule(pool);
  const lesson = await db.createTextLesson({
    moduleId, title: "Strong passwords", content: textLesson(), editorialStatus: "pending_educational_review",
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const student = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const orgAdmin = await signIn(baseUrl, (await createMember(pool, { role: "organisation_admin" })).email);
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const call = (session, method, path, body) => fetch(`${baseUrl}${path}`, {
    method, headers: session.json, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const library = async () => (await (await call(teacher, "GET", "/api/instructor/library")).json()).lessons;

  assert.equal((await call(orgAdmin, "GET", "/api/v1/platform/lessons/review")).status, 403);
  const queue = await (await call(platformAdmin, "GET", "/api/v1/platform/lessons/review")).json();
  const [waiting] = queue.waiting;
  assert.equal(waiting.id, lesson.id);
  assert.equal(waiting.courseTitle, "Test course");
  assert.equal(waiting.content.lg.title, "lg:Safe browsing");

  const courseId = await lessonCourseId(pool, lesson.id);
  await pool.query("UPDATE courses SET status='published' WHERE id=$1", [courseId]);
  const classId = (await (await call(teacher, "POST", "/api/v1/classes", { title: "Group P", courseId })).json()).class.id;
  await call(teacher, "POST", `/api/v1/classes/${classId}/students`, { email: student.email });
  assert.deepEqual(await library(), []);
  assert.equal((await call(teacher, "PUT", `/api/v1/classes/${classId}/lessons/${lesson.id}`)).status, 404);

  for (const reviewType of ["educational", "language"]) {
    assert.equal((await call(platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/reviews`, { reviewType, decision: "approved" })).status, 201);
  }
  assert.equal((await call(platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/publish`, {})).status, 200);
  assert.deepEqual((await (await call(platformAdmin, "GET", "/api/v1/platform/lessons/review")).json()).published.map((item) => item.id), [lesson.id]);

  const [available] = await library();
  assert.equal(available.id, lesson.id);
  assert.equal(available.moduleTitle, "Test module");
  assert.equal((await call(teacher, "PUT", `/api/v1/classes/${classId}/lessons/${lesson.id}`)).status, 200);
  const assigned = (await (await call(learner, "GET", "/api/learner/lessons")).json()).lessons;
  assert.deepEqual(assigned.map((item) => item.id), [lesson.id]);
  const opened = await call(learner, "GET", `/api/learner/lessons/${lesson.id}`);
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).lesson.videoUrl, null);
});
