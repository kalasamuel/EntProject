import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  createCourseModule,
  createMember,
  signIn,
  TEST_PASSWORD,
  testOnBackends,
} from "./helpers/backend.js";

const quietEmail = { async send() { return { accepted: true, mode: "test" }; } };

function request(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createLesson(pool, organisationId, title = "Assigned lesson", moduleId = null) {
  moduleId ||= (await createCourseModule(pool, { organisationId })).moduleId;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await pool.query(`
    INSERT INTO lessons (id, module_id, title, status, created_at, updated_at)
    VALUES ($1, $2, $3, 'processing_complete', $4, $4)
  `, [id, moduleId, title, now]);
  return id;
}

testOnBackends("instructors create classes, add students by email and assign lessons", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(undefined, { email: quietEmail });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  await pool.query(
    "INSERT INTO organisation_subscriptions (organisation_id, plan_id, status) VALUES ($1, 'free', 'active')",
    [orgId],
  );
  const existingLearner = await createMember(pool, { role: "learner", organisationId: orgId });
  const colleague = await createMember(pool, { role: "instructor", organisationId: orgId });
  const session = await signIn(baseUrl, instructor.email);

  const { courseId, moduleId } = await createCourseModule(pool, { organisationId: orgId });
  assert.equal((await request(baseUrl, "POST", "/api/v1/classes", session.headers, { title: "No course" })).status, 400);
  const created = await request(baseUrl, "POST", "/api/v1/classes", session.headers, {
    title: "Primary 6 Digital Skills",
    description: "Tuesday afternoon group",
    courseId,
  });
  assert.equal(created.status, 201);
  const classId = (await created.json()).class.id;

  const added = await request(baseUrl, "POST", `/api/v1/classes/${classId}/students`, session.headers, {
    emails: [`${existingLearner.email}\nnew.student@example.test`, colleague.email],
  });
  assert.equal(added.status, 201);
  const results = Object.fromEntries((await added.json()).results.map((result) => [result.email, result]));
  assert.equal(results[existingLearner.email].status, "active");
  assert.equal(results["new.student@example.test"].status, "invited");
  assert.ok(results["new.student@example.test"].inviteUrl);
  assert.equal(results[colleague.email].code, "ROLE_CONFLICT");

  const lessonId = await createLesson(pool, orgId, "Assigned lesson", moduleId);
  const otherCourseLesson = await createLesson(pool, orgId, "Other course lesson");
  assert.equal((await request(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${otherCourseLesson}`, session.headers)).status, 409);
  const otherOrgLesson = await createLesson(pool, (await createMember(pool, { role: "instructor" })).organisationId);
  assert.equal((await request(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${otherOrgLesson}`, session.headers)).status, 404);
  const assigned = await request(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, session.headers);
  assert.equal(assigned.status, 200);

  const invitee = new URLSearchParams(
    new URL(results["new.student@example.test"].inviteUrl).hash.slice(1),
  ).get("invite");
  const accepted = await request(baseUrl, "POST", "/api/v1/memberships/invitations/accept", {}, {
    token: invitee, name: "New Student", password: TEST_PASSWORD, termsAccepted: true, privacyAccepted: true,
  });
  assert.equal(accepted.status, 201);

  const detail = await (await request(baseUrl, "GET", `/api/v1/classes/${classId}`, session.headers)).json();
  assert.equal(detail.class.studentCount, 2);
  assert.equal(detail.class.invitedCount, 0);
  assert.equal(detail.class.course.id, courseId);
  assert.deepEqual(detail.class.lessons, [], "course lessons are listed once published");
  const newStudent = detail.class.students.find((student) => student.email === "new.student@example.test");
  assert.equal(newStudent.name, "New Student");
  assert.equal(newStudent.status, "active");

  const removed = await request(baseUrl, "DELETE", `/api/v1/classes/${classId}/students/${newStudent.id}`, session.headers);
  assert.equal(removed.status, 204);
  const afterRemoval = await (await request(baseUrl, "GET", `/api/v1/classes/${classId}`, session.headers)).json();
  assert.equal(afterRemoval.class.studentCount, 1);

  const colleagueSession = await signIn(baseUrl, colleague.email);
  assert.equal((await request(baseUrl, "GET", `/api/v1/classes/${classId}`, colleagueSession.headers)).status, 404);
  assert.deepEqual((await (await request(baseUrl, "GET", "/api/v1/classes", colleagueSession.headers)).json()).classes, []);
  const learnerSession = await signIn(baseUrl, existingLearner.email);
  assert.equal((await request(baseUrl, "POST", "/api/v1/classes", learnerSession.headers, { title: "Nope" })).status, 403);
});

testOnBackends("class counts follow the plan and archived classes are read-only", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(undefined, { email: quietEmail });
  const admin = await createMember(pool, { role: "organisation_admin" });
  await pool.query(
    "INSERT INTO organisation_subscriptions (organisation_id, plan_id, status) VALUES ($1, 'free', 'active')",
    [admin.organisationId],
  );
  const session = await signIn(baseUrl, admin.email);
  const { courseId } = await createCourseModule(pool, { organisationId: admin.organisationId });
  const ids = [];
  for (const title of ["Class A", "Class B"]) {
    const response = await request(baseUrl, "POST", "/api/v1/classes", session.headers, { title, courseId });
    assert.equal(response.status, 201);
    ids.push((await response.json()).class.id);
  }
  const third = await request(baseUrl, "POST", "/api/v1/classes", session.headers, { title: "Class C", courseId });
  assert.equal(third.status, 409);
  assert.equal((await third.json()).code, "PLAN_LIMIT_EXCEEDED");

  const archived = await request(baseUrl, "PATCH", `/api/v1/classes/${ids[0]}`, session.headers, { status: "archived" });
  assert.equal((await archived.json()).class.status, "archived");
  const blocked = await request(baseUrl, "POST", `/api/v1/classes/${ids[0]}/students`, session.headers, { email: "a@example.test" });
  assert.equal(blocked.status, 409);

  assert.equal((await request(baseUrl, "POST", "/api/v1/classes", session.headers, { title: "Class C", courseId })).status, 201);
  const restore = await request(baseUrl, "PATCH", `/api/v1/classes/${ids[0]}`, session.headers, { status: "active" });
  assert.equal(restore.status, 409);

  const listed = await (await request(baseUrl, "GET", "/api/v1/classes?includeArchived=true", session.headers)).json();
  assert.equal(listed.classes.length, 3);
});
