import assert from "node:assert/strict";
import { createCourseModule, createMember, signIn, testConfig, testOnBackends, lessonCourseId } from "./helpers/backend.js";
import { textLesson } from "./helpers/lessons.js";

function call(baseUrl, session, method, path, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...session.headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function publishedPlatformLesson({ baseUrl, db, pool, platformAdmin, title = "Strong passwords" }) {
  const { courseId, moduleId } = await createCourseModule(pool);
  const lesson = await db.createTextLesson({
    moduleId, title, content: textLesson(), editorialStatus: "pending_educational_review",
  });
  for (const reviewType of ["educational", "language"]) {
    const review = await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/reviews`, { reviewType, decision: "approved" });
    assert.equal(review.status, 201);
  }
  assert.equal((await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/publish`)).status, 200);
  return { courseId, moduleId, lessonId: lesson.id };
}

testOnBackends("learners open platform lessons only through their organisation", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const { courseId, lessonId } = await publishedPlatformLesson({ baseUrl, db, pool, platformAdmin });

  const instructor = await createMember(pool, { role: "instructor" });
  const inClass = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const sameSchool = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const elsewhere = await createMember(pool, { role: "learner" });
  const enrolled = await createMember(pool, { role: "learner" });
  const teacher = await signIn(baseUrl, instructor.email);
  const open = async (member) => {
    const session = member.headers ? member : await signIn(baseUrl, member.email);
    return (await call(baseUrl, session, "GET", `/api/learner/lessons/${lessonId}`)).status;
  };

  for (const member of [inClass, sameSchool, elsewhere, enrolled]) {
    assert.equal(await open(member), 404, "signing in alone does not open a platform lesson");
  }

  const classId = (await (await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Group A", courseId })).json()).class.id;
  await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { email: inClass.email });
  await call(baseUrl, teacher, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`);
  assert.equal(await open(inClass), 200, "the class gives access");
  assert.equal(await open(sameSchool), 404, "other learners in the school need the lesson too");
  assert.equal(await open(elsewhere), 404);

  const programme = await pool.query(
    "INSERT INTO programmes (organisation_id, title) VALUES ($1, 'Digital skills') RETURNING id",
    [enrolled.organisationId],
  );
  const cohort = await pool.query(
    "INSERT INTO cohorts (organisation_id, programme_id, title) VALUES ($1, $2, 'Morning group') RETURNING id",
    [enrolled.organisationId, programme.rows[0].id],
  );
  await pool.query("INSERT INTO cohort_courses (cohort_id, course_id) VALUES ($1, $2)", [cohort.rows[0].id, courseId]);
  await pool.query(`
    INSERT INTO enrolments (organisation_id, learner_id, programme_id, cohort_id, scope_type)
    VALUES ($1, $2, $3, $4, 'cohort')
  `, [enrolled.organisationId, enrolled.userId, programme.rows[0].id, cohort.rows[0].id]);
  assert.equal(await open(enrolled), 200, "an enrolment by the learner's organisation gives access");

  await pool.query("UPDATE enrolments SET status='withdrawn' WHERE learner_id=$1", [enrolled.userId]);
  assert.equal(await open(enrolled), 404, "a withdrawn enrolment no longer gives access");

  assert.equal(await open(platformAdmin), 200, "platform admins can read every platform lesson");
});

testOnBackends("a course is complete only when every published lesson in it is complete", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const first = await publishedPlatformLesson({ baseUrl, db, pool, platformAdmin, title: "First lesson" });
  const second = await db.createTextLesson({
    moduleId: first.moduleId, title: "Second lesson", content: textLesson(), editorialStatus: "pending_educational_review",
  });
  for (const reviewType of ["educational", "language"]) {
    await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${second.id}/reviews`, { reviewType, decision: "approved" });
  }
  assert.equal((await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${second.id}/publish`)).status, 200);

  const instructor = await createMember(pool, { role: "instructor" });
  const student = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const classId = (await (await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Group A", courseId: await lessonCourseId(pool, first.lessonId) })).json()).class.id;
  await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { email: student.email });
  for (const lessonId of [first.lessonId, second.id]) {
    await call(baseUrl, teacher, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`);
  }

  const finish = (lessonId) => call(baseUrl, learner, "PUT", `/api/v1/learner/progress/lessons/${lessonId}`, { progress: 100 });
  const course = async () => (await pool.query(
    "SELECT progress, status FROM course_progress WHERE learner_id=$1 AND course_id=$2",
    [student.userId, first.courseId],
  )).rows[0];
  const completedEvents = async () => Number((await pool.query(
    "SELECT count(*) AS total FROM learning_events WHERE learner_id=$1 AND event_type='course_completed'",
    [student.userId],
  )).rows[0].total);

  assert.equal((await finish(first.lessonId)).status, 200);
  assert.deepEqual({ ...(await course()), progress: Number((await course()).progress) }, { progress: 50, status: "in_progress" });
  assert.equal(await completedEvents(), 0);

  assert.equal((await finish(second.id)).status, 200);
  assert.deepEqual({ ...(await course()), progress: Number((await course()).progress) }, { progress: 100, status: "completed" });
  assert.equal(await completedEvents(), 1);

  assert.equal((await finish(second.id)).status, 200);
  assert.equal(await completedEvents(), 1);
});
