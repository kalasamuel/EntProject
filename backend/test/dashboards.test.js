import assert from "node:assert/strict";
import { seedContent } from "../src/content-seed.js";
import { createMember, signIn, testConfig, testOnBackends, lessonCourseId } from "./helpers/backend.js";
import { processedLesson, publishThroughReview } from "./helpers/lessons.js";

function call(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const get = async (baseUrl, path, session) => (await call(baseUrl, "GET", path, session.headers)).json();

testOnBackends("platform admins see real platform counts and lists", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  await seedContent(db);
  const adminMember = await createMember(pool, { role: "platform_admin" });
  const orgAdmin = await createMember(pool, { role: "organisation_admin", name: "Grace" });
  const learner = await createMember(pool, { role: "learner", organisationId: orgAdmin.organisationId });
  const admin = await signIn(baseUrl, adminMember.email);
  const other = await signIn(baseUrl, orgAdmin.email);

  const summary = await get(baseUrl, "/api/v1/admin/summary", admin);
  assert.equal(summary.organisations, 2);
  assert.equal(summary.users, 3);
  assert.equal(summary.usersByRole.learner, 1);
  assert.equal(summary.usersByRole.organisation_admin, 1);
  assert.equal(summary.usersByRole.platform_admin, 1);
  assert.equal(summary.courses, 5);
  assert.equal(summary.modules, 10);
  assert.equal(summary.lessons, 24);
  assert.equal(summary.publishedLessons, 0);
  assert.equal(summary.lessonsWaitingForReview, 24);
  assert.equal(summary.certificates, 0);

  const { organisations } = await get(baseUrl, "/api/v1/admin/organisations", admin);
  const school = organisations.find((row) => row.id === orgAdmin.organisationId);
  assert.equal(school.learnerCount, 1);
  assert.equal(school.programmeCount, 0);
  assert.equal(school.type, "school");

  const users = await get(baseUrl, "/api/v1/admin/users", admin);
  assert.equal(users.total, 3);
  const grace = users.users.find((row) => row.email === orgAdmin.email);
  assert.equal(grace.name, "Grace");
  assert.deepEqual(grace.memberships.map((row) => row.role), ["organisation_admin"]);
  const learners = await get(baseUrl, "/api/v1/admin/users?role=learner", admin);
  assert.deepEqual(learners.users.map((row) => row.email), [learner.email]);
  assert.equal(learners.total, 1);
  assert.equal((await call(baseUrl, "GET", "/api/v1/admin/users?role=owner", admin.headers)).status, 400);

  await pool.query(`
    INSERT INTO certificate_issuances (organisation_id, learner_id, verification_code, certificate_number)
    VALUES ($1, $2, 'CODE-1', 'CERT-1')
  `, [orgAdmin.organisationId, learner.userId]);
  const { certificates } = await get(baseUrl, "/api/v1/admin/certificates", admin);
  assert.deepEqual(certificates.map((row) => [row.certificateNumber, row.learnerEmail]), [["CERT-1", learner.email]]);
  assert.equal((await get(baseUrl, "/api/v1/admin/summary", admin)).certificates, 1);
  const orgCertificates = await get(baseUrl, `/api/v1/organisations/${orgAdmin.organisationId}/certificates`, other);
  assert.equal(orgCertificates.certificates.length, 1);

  for (const path of ["summary", "organisations", "users", "certificates"]) {
    assert.equal((await call(baseUrl, "GET", `/api/v1/admin/${path}`, other.headers)).status, 403, path);
  }
  const learnerSession = await signIn(baseUrl, learner.email);
  assert.equal(
    (await call(baseUrl, "GET", `/api/v1/organisations/${orgAdmin.organisationId}/certificates`, learnerSession.headers)).status,
    403,
  );
});

testOnBackends("instructors see one student's scores and organisation members show their classes", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue() {}, resumeQueued() {} },
    email: { async send() { return { accepted: true }; } },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const orgId = instructor.organisationId;
  const orgAdmin = await createMember(pool, { role: "organisation_admin", organisationId: orgId });
  const student = await createMember(pool, { role: "learner", organisationId: orgId, name: "Amina" });
  const outsider = await createMember(pool, { role: "instructor" });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);

  const lessonId = await processedLesson({ db, pool, config, organisationId: orgId });
  const { rows: [{ module_id: moduleId }] } = await pool.query("SELECT module_id FROM lessons WHERE id=$1", [lessonId]);
  const unattempted = await processedLesson({ db, pool, config, organisationId: orgId, moduleId });
  const classId = (await (await call(baseUrl, "POST", "/api/v1/classes", teacher.headers, { title: "Group A", courseId: await lessonCourseId(pool, lessonId) })).json()).class.id;
  await call(baseUrl, "POST", `/api/v1/classes/${classId}/students`, teacher.headers, { email: student.email });
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${lessonId}`, teacher.headers);
  await call(baseUrl, "PUT", `/api/v1/classes/${classId}/lessons/${unattempted}`, teacher.headers);
  await publishThroughReview({ pool, baseUrl, organisationId: orgId, instructorHeaders: teacher.headers, lessonId });
  await publishThroughReview({ pool, baseUrl, organisationId: orgId, instructorHeaders: teacher.headers, lessonId: unattempted });
  await call(baseUrl, "POST", `/api/learner/lessons/${lessonId}/quiz-attempts`, learner.headers, { answers: [0] });

  const detail = await get(baseUrl, `/api/v1/classes/${classId}/students/${student.userId}`, teacher);
  assert.equal(detail.student.name, "Amina");
  assert.equal(detail.class.title, "Group A");
  assert.deepEqual(detail.lessons.map((row) => [row.id, row.bestPercentage, row.attempts]), [
    [lessonId, 100, 1],
    [unattempted, null, 0],
  ]);
  assert.equal(detail.averagePercentage, 100);
  assert.equal(detail.lessonsAttempted, 1);

  const stranger = await signIn(baseUrl, outsider.email);
  assert.equal((await call(baseUrl, "GET", `/api/v1/classes/${classId}/students/${student.userId}`, stranger.headers)).status, 404);
  assert.equal((await call(baseUrl, "GET", `/api/v1/classes/${classId}/students/${orgAdmin.userId}`, teacher.headers)).status, 404);

  const admin = await signIn(baseUrl, orgAdmin.email);
  const { members } = await get(baseUrl, `/api/v1/organisations/${orgId}/members`, admin);
  const amina = members.find((member) => member.email === student.email);
  assert.deepEqual(amina.classes, ["Group A"]);
  assert.equal(amina.lessons_assigned, 2);
  assert.equal(amina.lessons_attempted, 1);
  assert.ok(amina.membership_id);
  assert.ok(amina.joined_at);
});

testOnBackends("organisation competency counts leave out learners from other organisations", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const orgAdmin = await createMember(pool, { role: "organisation_admin" });
  const outsider = await createMember(pool, { role: "learner" });
  const framework = await pool.query(
    "INSERT INTO competency_frameworks (organisation_id, title) VALUES ($1, 'Local skills') RETURNING id",
    [orgAdmin.organisationId],
  );
  const competency = await pool.query(
    "INSERT INTO competencies (framework_id, code, title) VALUES ($1, 'LOCAL-01', 'Local skill') RETURNING id",
    [framework.rows[0].id],
  );
  await pool.query(
    "INSERT INTO learner_competencies (learner_id, competency_id, status) VALUES ($1, $2, 'demonstrated')",
    [outsider.userId, competency.rows[0].id],
  );
  const admin = await signIn(baseUrl, orgAdmin.email);
  const analytics = await get(baseUrl, `/api/v1/analytics/organisation/${orgAdmin.organisationId}`, admin);
  assert.equal(analytics.metrics.competencyLearners, 0);
  assert.equal(analytics.metrics.achievedCompetencyRecords, 0);
});
