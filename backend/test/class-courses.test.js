import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { seedContent } from "../src/content-seed.js";
import { createMember, signIn, TEST_PASSWORD, testConfig, testOnBackends } from "./helpers/backend.js";

const quietEmail = { async send() { return { accepted: true, mode: "test" }; } };
const here = path.dirname(fileURLToPath(import.meta.url));

function call(baseUrl, session, method, pathname, body) {
  return fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(session?.headers || {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function json(response) {
  return response.json();
}

async function enrolments(pool, learnerId) {
  const result = await pool.query(
    "SELECT course_id, status, source FROM enrolments WHERE learner_id=$1 ORDER BY created_at",
    [learnerId],
  );
  return result.rows;
}

// Publishes one seeded lesson and the seeded assessment of a platform course.
async function publishedSafetyCourse({ baseUrl, pool, platformAdmin }) {
  const course = (await pool.query("SELECT id FROM courses WHERE title='Digital Safety'")).rows[0];
  const lessons = (await pool.query(`
    SELECT l.id, l.title FROM lessons l JOIN modules m ON m.id=l.module_id
    WHERE m.course_id=$1 ORDER BY m.position, l.position
  `, [course.id])).rows;
  for (const lesson of lessons.slice(0, 2)) {
    for (const reviewType of ["educational", "language"]) {
      const review = await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/reviews`, { reviewType, decision: "approved" });
      assert.equal(review.status, 201);
    }
    assert.equal((await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/publish`)).status, 200);
  }
  const assessment = (await pool.query("SELECT id FROM assessments WHERE course_id=$1", [course.id])).rows[0];
  assert.equal((await call(baseUrl, platformAdmin, "PATCH", `/api/v1/assessments/${assessment.id}/publish`)).status, 200);
  return { courseId: course.id, lessons, assessmentId: assessment.id };
}

testOnBackends("a class teaches one course and joining it enrols the student", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    email: quietEmail,
    queue: { enqueue() {}, resumeQueued() {} },
  });
  await seedContent(db);
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const { courseId, lessons, assessmentId } = await publishedSafetyCourse({ baseUrl, pool, platformAdmin });
  const otherCourse = (await pool.query("SELECT id FROM courses WHERE title='Digital Foundations'")).rows[0].id;

  const instructor = await createMember(pool, { role: "instructor", name: "Peter" });
  const orgId = instructor.organisationId;
  const student = await createMember(pool, { role: "learner", organisationId: orgId, name: "Amina" });
  const teacher = await signIn(baseUrl, instructor.email);

  const options = await json(await call(baseUrl, teacher, "GET", "/api/v1/classes/course-options"));
  assert.ok(options.courses.some((course) => course.id === courseId && course.title === "Digital Safety"));
  assert.equal(options.courses.some((course) => course.title === "Class lessons"), false);

  const created = await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Evening group", courseId });
  assert.equal(created.status, 201);
  const classId = (await json(created)).class.id;
  await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { emails: [student.email, "new.learner@example.test"] });
  assert.deepEqual(await enrolments(pool, student.userId), [{ course_id: courseId, status: "active", source: "class" }]);

  // An invited student is enrolled when they accept.
  const detail = await json(await call(baseUrl, teacher, "GET", `/api/v1/classes/${classId}`));
  assert.equal(detail.class.course.title, "Digital Safety");
  assert.deepEqual(detail.class.courseLessons.map((lesson) => lesson.title), lessons.slice(0, 2).map((lesson) => lesson.title));
  const invitation = await pool.query(
    "SELECT id FROM organisation_invitations WHERE email='new.learner@example.test'",
  );
  assert.equal(invitation.rows.length, 1);
  const added = await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { email: "new.learner@example.test" });
  const inviteUrl = (await json(added)).results[0].inviteUrl;
  const token = new URLSearchParams(new URL(inviteUrl).hash.slice(1)).get("invite");
  const accepted = await call(baseUrl, null, "POST", "/api/v1/memberships/invitations/accept", {
    token, name: "New Learner", password: TEST_PASSWORD, termsAccepted: true, privacyAccepted: true,
  });
  assert.equal(accepted.status, 201);
  const newLearner = (await pool.query("SELECT id FROM users WHERE email='new.learner@example.test'")).rows[0];
  assert.deepEqual(await enrolments(pool, newLearner.id), [{ course_id: courseId, status: "active", source: "class" }]);

  // The student sees the whole course, and the lecturer can hide a lesson or open it later.
  const learner = await signIn(baseUrl, student.email);
  const listed = async () => (await json(await call(baseUrl, learner, "GET", "/api/learner/lessons"))).lessons.map((lesson) => lesson.id);
  assert.deepEqual(await listed(), lessons.slice(0, 2).map((lesson) => lesson.id));
  const second = lessons[1].id;
  const settings = (body) => call(baseUrl, teacher, "PATCH", `/api/v1/classes/${classId}/lessons/${second}/settings`, body);
  assert.equal((await settings({ hidden: true })).status, 200);
  assert.deepEqual(await listed(), [lessons[0].id]);
  assert.equal((await call(baseUrl, learner, "GET", `/api/learner/lessons/${second}`)).status, 404);
  assert.equal((await settings({ hidden: false, opensAt: "2099-01-01T08:00:00Z" })).status, 200);
  assert.equal((await call(baseUrl, learner, "GET", `/api/learner/lessons/${second}`)).status, 404);
  assert.equal((await settings({ hidden: false, opensAt: null })).status, 200);
  assert.equal((await call(baseUrl, learner, "GET", `/api/learner/lessons/${second}`)).status, 200);

  // A lesson from another course is refused.
  const foreign = (await pool.query(`
    SELECT l.id FROM lessons l JOIN modules m ON m.id=l.module_id WHERE m.course_id=$1 LIMIT 1
  `, [otherCourse])).rows[0].id;
  assert.equal((await call(baseUrl, teacher, "PUT", `/api/v1/classes/${classId}/lessons/${foreign}`)).status, 404, "unpublished platform lessons stay hidden");

  // The student can take the course assessment and the lecturer marks the practical work.
  const attempt = await call(baseUrl, learner, "POST", `/api/v1/assessments/${assessmentId}/attempts`);
  assert.ok([200, 201].includes(attempt.status));
  const { attemptId } = await json(attempt);
  const practical = await call(baseUrl, learner, "POST", `/api/v1/attempts/${attemptId}/practical`, {
    submission: { text: "I turned on two-step verification for my email." },
  });
  assert.equal(practical.status, 201);
  const submissionId = (await json(practical)).submission.id;
  const outsider = await signIn(baseUrl, (await createMember(pool, { role: "instructor" })).email);
  const review = (session) => call(baseUrl, session, "PATCH", `/api/v1/practical-submissions/${submissionId}/review`, {
    score: 90, competenceOutcome: "achieved", comments: "Clear steps.",
  });
  assert.equal((await review(outsider)).status, 403);
  assert.equal((await review(teacher)).status, 200);

  // Leaving one class keeps the enrolment while another class still teaches the course.
  const second_class = (await json(await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Saturday group", courseId }))).class.id;
  await call(baseUrl, teacher, "POST", `/api/v1/classes/${second_class}/students`, { email: student.email });
  const memberIn = async (id) => (await json(await call(baseUrl, teacher, "GET", `/api/v1/classes/${id}`)))
    .class.students.find((member) => member.email === student.email).id;
  assert.equal((await call(baseUrl, teacher, "DELETE", `/api/v1/classes/${classId}/students/${await memberIn(classId)}`)).status, 204);
  assert.equal((await enrolments(pool, student.userId))[0].status, "active");
  assert.equal((await call(baseUrl, teacher, "DELETE", `/api/v1/classes/${second_class}/students/${await memberIn(second_class)}`)).status, 204);
  assert.equal((await enrolments(pool, student.userId))[0].status, "removed");
  assert.equal((await call(baseUrl, learner, "GET", `/api/learner/lessons/${lessons[0].id}`)).status, 404);
});

testOnBackends("existing classes take the course most of their lessons come from", async (_t, { pool, startBackend, backend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { email: quietEmail, queue: { enqueue() {}, resumeQueued() {} } });
  await seedContent(db);
  const instructor = await createMember(pool, { role: "instructor" });
  const student = await createMember(pool, { role: "learner", organisationId: instructor.organisationId });
  const courseLessons = async (title) => (await pool.query(`
    SELECT l.id FROM lessons l JOIN modules m ON m.id=l.module_id JOIN courses c ON c.id=m.course_id
    WHERE c.title=$1 ORDER BY m.position, l.position
  `, [title])).rows.map((row) => row.id);
  const safety = await courseLessons("Digital Safety");
  const foundations = await courseLessons("Digital Foundations");

  const legacy = (await pool.query(`
    INSERT INTO classes (organisation_id, title, created_by) VALUES ($1, 'Old group', $2) RETURNING id
  `, [instructor.organisationId, instructor.userId])).rows[0].id;
  const empty = (await pool.query(`
    INSERT INTO classes (organisation_id, title, created_by) VALUES ($1, 'Empty group', $2) RETURNING id
  `, [instructor.organisationId, instructor.userId])).rows[0].id;
  for (const lessonId of [safety[0], safety[1], foundations[0]]) {
    await pool.query("INSERT INTO class_lessons (class_id, lesson_id) VALUES ($1, $2)", [legacy, lessonId]);
  }
  await pool.query(`
    INSERT INTO class_members (class_id, email, learner_id, status) VALUES ($1, $2, $3, 'active')
  `, [legacy, student.email, student.userId]);

  // Run the backfill part of the migration again on these classes.
  const file = path.join(here, "..", "migrations", ...(backend === "sqlite" ? ["sqlite"] : []), "029_class_courses.sql");
  const backfill = fs.readFileSync(file, "utf8").split("-- Existing classes")[1].replace(/^.*\n/, "");
  for (const statement of backfill.split(/;\s*\n/).map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) {
    await pool.query(statement);
  }

  const rows = Object.fromEntries((await pool.query(
    "SELECT c.id, co.title FROM classes c LEFT JOIN courses co ON co.id=c.course_id WHERE c.id IN ($1, $2)",
    [legacy, empty],
  )).rows.map((row) => [row.id, row.title]));
  assert.equal(rows[legacy], "Digital Safety");
  assert.equal(rows[empty], null);
  const enrolled = await enrolments(pool, student.userId);
  assert.equal(enrolled.length, 1);
  assert.equal(enrolled[0].source, "class");

  // The lecturer picks a course for a class that has none, and its members are enrolled.
  const teacher = await signIn(baseUrl, instructor.email);
  const detail = await json(await call(baseUrl, teacher, "GET", `/api/v1/classes/${empty}`));
  assert.equal(detail.class.course, null);
  const courseId = (await pool.query("SELECT id FROM courses WHERE title='Digital Foundations'")).rows[0].id;
  assert.equal((await call(baseUrl, teacher, "PATCH", `/api/v1/classes/${empty}`, { courseId })).status, 200);
  const locked = await call(baseUrl, teacher, "PATCH", `/api/v1/classes/${empty}`, { courseId: (await pool.query("SELECT id FROM courses WHERE title='Digital Safety'")).rows[0].id });
  assert.equal(locked.status, 409);
});
