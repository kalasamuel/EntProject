import assert from "node:assert/strict";
import { createMember, lessonCourseId, signIn, testConfig, testOnBackends } from "./helpers/backend.js";
import { bilingualLesson, processedLesson, publishThroughReview } from "./helpers/lessons.js";

function call(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

testOnBackends("learners get the edited lesson once the admin approves and publishes it again", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  const student = await createMember(pool, { role: "learner", organisationId: orgId });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);

  const lessonId = await processedLesson({ db, pool, config, organisationId: orgId, createdBy: instructor.userId });
  const classId = (await (await call(baseUrl, "POST", "/api/v1/classes", teacher.headers, {
    title: "Group A", courseId: await lessonCourseId(pool, lessonId),
  })).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, { email: student.email });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, teacher.headers);
  await publishThroughReview({ pool, baseUrl, organisationId: orgId, instructorHeaders: teacher.headers, lessonId });

  const detail = async () => {
    const response = await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, learner.headers);
    assert.equal(response.status, 200);
    return (await response.json()).lesson;
  };
  const listed = async () => (await (await call(baseUrl, "GET", "/api/learner/lessons", learner.headers)).json())
    .lessons.find((lesson) => lesson.id === lessonId);

  const first = await detail();
  assert.equal(first.content.en.sections[0].heading, "Check links");
  assert.equal(first.content.lg.sections[0].heading, "lg:Check links");
  assert.ok(first.subtitles?.en, "subtitles are there after the first publish");

  // The instructor edits English and Luganda and sends it back for review.
  const edited = bilingualLesson("Check links carefully");
  edited.lg.sections[0].content = "lg:Kebera link nga tonnaba kugiggulawo.";
  const patch = await call(baseUrl, "PATCH", `/api/instructor/lessons/${lessonId}`, teacher.headers, {
    title: "Safe browsing, updated", content: edited,
  });
  assert.equal(patch.status, 200);

  // While the change waits for review the learner keeps the old version.
  const during = await detail();
  assert.equal(during.content.en.sections[0].heading, "Check links");
  assert.equal(during.contentVersion, first.contentVersion);

  await publishThroughReview({ pool, baseUrl, organisationId: orgId, instructorHeaders: teacher.headers, lessonId });

  const after = await detail();
  assert.equal(after.content.en.sections[0].heading, "Check links carefully");
  assert.equal(after.content.lg.sections[0].heading, "lg:Check links carefully");
  assert.equal(after.content.lg.sections[0].content, "lg:Kebera link nga tonnaba kugiggulawo.");
  assert.ok(Number(after.contentVersion) > Number(first.contentVersion), "the content version goes up");
  assert.ok(after.subtitles?.en, "subtitles survive the edit");
  assert.ok(after.transcript?.en?.length, "the transcript survives the edit");
  assert.equal(after.title, "Safe browsing, updated");
  assert.equal((await listed()).title, "Safe browsing, updated");
});
