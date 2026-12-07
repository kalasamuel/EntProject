import assert from "node:assert/strict";
import { seedContent } from "../src/content-seed.js";
import { createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";

const quietEmail = { async send() { return { accepted: true, mode: "test" }; } };

function call(baseUrl, session, method, pathname, body) {
  return fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(session?.headers || {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

testOnBackends("a certificate is issued once the course, assessment and practical work are done", async (_t, { pool, startBackend }) => {
  const { baseUrl, db } = await startBackend(testConfig(), {
    email: quietEmail,
    queue: { enqueue() {}, resumeQueued() {} },
  });
  await seedContent(db);
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const course = (await pool.query("SELECT id FROM courses WHERE title='Digital Safety'")).rows[0];
  const lesson = (await pool.query(`
    SELECT l.id FROM lessons l JOIN modules m ON m.id=l.module_id
    WHERE m.course_id=$1 ORDER BY m.position, l.position LIMIT 1
  `, [course.id])).rows[0];
  for (const reviewType of ["educational", "language"]) {
    await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/reviews`, { reviewType, decision: "approved" });
  }
  assert.equal((await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/publish`)).status, 200);
  const assessmentId = (await pool.query("SELECT id FROM assessments WHERE course_id=$1", [course.id])).rows[0].id;
  assert.equal((await call(baseUrl, platformAdmin, "PATCH", `/api/v1/assessments/${assessmentId}/publish`)).status, 200);

  const instructor = await createMember(pool, { role: "instructor" });
  const teacher = await signIn(baseUrl, instructor.email);

  // Platform admins see every assessment, drafts included, to publish them.
  const listed = (await (await call(baseUrl, platformAdmin, "GET", "/api/v1/admin/assessments")).json()).assessments;
  const safety = listed.find((item) => item.id === assessmentId);
  assert.deepEqual(
    { course: safety.courseTitle, status: safety.status, practical: safety.practicalCount },
    { course: "Digital Safety", status: "published", practical: 1 },
  );
  assert.ok(listed.some((item) => item.status === "draft"));
  assert.equal((await call(baseUrl, teacher, "GET", "/api/v1/admin/assessments")).status, 403);
  const classId = (await (await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Evening group", courseId: course.id })).json()).class.id;

  // Takes the course as a new student and has the practical work marked.
  async function takeCourse(name, outcome) {
    const member = await createMember(pool, { role: "learner", organisationId: instructor.organisationId, name });
    await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { email: member.email });
    const learner = await signIn(baseUrl, member.email);
    const completed = await (await call(baseUrl, learner, "PUT", `/api/v1/learner/progress/lessons/${lesson.id}`, { progress: 100 })).json();
    assert.equal(completed.certificateIssued, false, "the assessment is still to come");

    const { attemptId } = await (await call(baseUrl, learner, "POST", `/api/v1/assessments/${assessmentId}/attempts`)).json();
    const detail = await (await call(baseUrl, learner, "GET", `/api/v1/assessments/${assessmentId}`)).json();
    const practical = detail.questions.find((question) => question.type === "practical");
    const sent = await (await call(baseUrl, learner, "POST", `/api/v1/attempts/${attemptId}/practical`, {
      submission: { questionId: practical.id, text: "I changed my email password and turned on two-step verification." },
    })).json();
    const responses = [];
    for (const question of detail.questions.filter((item) => item.type !== "practical")) {
      const correct = await pool.query(
        "SELECT id FROM question_options WHERE question_id=$1 AND is_correct=true ORDER BY position",
        [question.id],
      );
      responses.push({ questionId: question.id, selectedOptionIds: correct.rows.map((row) => row.id) });
    }
    const submitted = await (await call(baseUrl, learner, "POST", `/api/v1/attempts/${attemptId}/submit`, { responses })).json();
    assert.equal(submitted.certificateIssued, false, "the practical work is not marked yet");

    const marked = await (await call(baseUrl, teacher, "PATCH", `/api/v1/practical-submissions/${sent.submission.id}/review`, {
      score: 100, competenceOutcome: outcome, comments: "Done.",
    })).json();
    const certificates = (await (await call(baseUrl, learner, "GET", "/api/v1/certificates/me")).json()).certificates;
    return { member, learner, marked, certificates };
  }

  const amina = await takeCourse("Amina", "achieved");
  assert.equal(amina.marked.certificateIssued, true);
  assert.equal(amina.certificates.length, 1);
  assert.deepEqual(
    {
      course: amina.certificates[0].course_title,
      type: amina.certificates[0].achievement_type,
      organisation: amina.certificates[0].organisation_id,
      issuedBy: amina.certificates[0].issued_by,
      status: amina.certificates[0].status,
    },
    { course: "Digital Safety", type: "assessed_competency", organisation: instructor.organisationId, issuedBy: null, status: "valid" },
  );

  // Finishing the lesson again does not issue a second certificate.
  const again = await (await call(baseUrl, amina.learner, "PUT", `/api/v1/learner/progress/lessons/${lesson.id}`, { progress: 100 })).json();
  assert.equal(again.certificateIssued, false);
  const count = await pool.query("SELECT count(*) AS total FROM certificate_issuances WHERE learner_id=$1", [amina.member.userId]);
  assert.equal(Number(count.rows[0].total), 1);

  // Practical work that does not show the skill yet earns no certificate, even with full marks.
  const peter = await takeCourse("Peter", "not_achieved");
  assert.equal(peter.marked.result.passed, true);
  assert.equal(peter.marked.certificateIssued, false);
  assert.deepEqual(peter.certificates, []);
});
