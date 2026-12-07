import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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

async function publishSafetyCourse({ baseUrl, pool, platformAdmin }) {
  const course = (await pool.query("SELECT id FROM courses WHERE title='Digital Safety'")).rows[0];
  const lesson = (await pool.query(`
    SELECT l.id FROM lessons l JOIN modules m ON m.id=l.module_id
    WHERE m.course_id=$1 ORDER BY m.position, l.position LIMIT 1
  `, [course.id])).rows[0];
  for (const reviewType of ["educational", "language"]) {
    await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/reviews`, { reviewType, decision: "approved" });
  }
  assert.equal((await call(baseUrl, platformAdmin, "POST", `/api/v1/lessons/${lesson.id}/publish`)).status, 200);
  const assessment = (await pool.query("SELECT id FROM assessments WHERE course_id=$1", [course.id])).rows[0];
  assert.equal((await call(baseUrl, platformAdmin, "PATCH", `/api/v1/assessments/${assessment.id}/publish`)).status, 200);
  return { courseId: course.id, assessmentId: assessment.id };
}

testOnBackends("a lecturer marks practical work, records skills and completes the result", async (_t, { pool, startBackend }) => {
  const { baseUrl, db } = await startBackend(testConfig(), {
    email: quietEmail,
    queue: { enqueue() {}, resumeQueued() {} },
  });
  await seedContent(db);
  const platformAdmin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const { courseId, assessmentId } = await publishSafetyCourse({ baseUrl, pool, platformAdmin });

  const instructor = await createMember(pool, { role: "instructor", name: "Peter" });
  const student = await createMember(pool, { role: "learner", organisationId: instructor.organisationId, name: "Amina" });
  const teacher = await signIn(baseUrl, instructor.email);
  const learner = await signIn(baseUrl, student.email);
  const outsider = await signIn(baseUrl, (await createMember(pool, { role: "instructor" })).email);

  const created = await call(baseUrl, teacher, "POST", "/api/v1/classes", { title: "Evening group", courseId });
  const classId = (await created.json()).class.id;
  await call(baseUrl, teacher, "POST", `/api/v1/classes/${classId}/students`, { email: student.email });

  const mine = async () => (await (await call(baseUrl, learner, "GET", "/api/v1/learner/assessments")).json())
    .assessments.find((item) => item.id === assessmentId);
  assert.deepEqual(
    { course: (await mine()).courseTitle, attempts: (await mine()).attempts, passed: (await mine()).passed },
    { course: "Digital Safety", attempts: 0, passed: false },
  );

  const attempt = await call(baseUrl, learner, "POST", `/api/v1/assessments/${assessmentId}/attempts`);
  const { attemptId } = await attempt.json();
  const detail = await (await call(baseUrl, learner, "GET", `/api/v1/assessments/${assessmentId}`)).json();
  const practicalQuestion = detail.questions.find((question) => question.type === "practical");
  assert.ok(practicalQuestion, "the seeded Digital Safety assessment has a practical question");

  const answer = (submission) => call(baseUrl, learner, "POST", `/api/v1/attempts/${attemptId}/practical`, { submission });
  assert.equal((await answer({ questionId: practicalQuestion.id, text: "", link: "" })).status, 400);
  assert.equal((await answer({ questionId: practicalQuestion.id, link: "ftp://example.org/file" })).status, 400);
  assert.equal((await answer({ questionId: detail.questions.find((q) => q.type !== "practical").id, text: "x" })).status, 400);
  assert.equal((await answer({ questionId: practicalQuestion.id, text: "First try" })).status, 201);
  const kept = await answer({
    questionId: practicalQuestion.id,
    text: "I turned on two-step verification for my email.",
    link: "https://example.org/my-steps",
  });
  assert.equal(kept.status, 201);
  const submissionId = (await kept.json()).submission.id;
  const stored = await pool.query("SELECT id FROM practical_submissions WHERE attempt_id=$1", [attemptId]);
  assert.deepEqual(stored.rows.map((row) => row.id), [submissionId], "the second answer replaces the first");

  const responses = [];
  for (const question of detail.questions.filter((item) => item.type !== "practical")) {
    const correct = await pool.query(
      "SELECT id FROM question_options WHERE question_id=$1 AND is_correct=true ORDER BY position",
      [question.id],
    );
    responses.push({ questionId: question.id, selectedOptionIds: correct.rows.map((row) => row.id) });
  }
  const submitted = await (await call(baseUrl, learner, "POST", `/api/v1/attempts/${attemptId}/submit`, { responses })).json();
  assert.equal(submitted.waitingForMarking, true);
  assert.equal(submitted.passed, false);
  assert.equal((await mine()).waitingForMarking, true);

  // The lecturer sees the answer in their queue; others do not.
  const queue = async (session, status = "submitted") =>
    call(baseUrl, session, "GET", `/api/v1/practical-submissions?status=${status}`);
  const waiting = (await (await queue(teacher)).json()).submissions;
  assert.equal(waiting.length, 1);
  assert.deepEqual(
    { learner: waiting[0].learner.name, course: waiting[0].course.title, prompt: waiting[0].question.prompt, answer: waiting[0].answer },
    {
      learner: "Amina",
      course: "Digital Safety",
      prompt: practicalQuestion.prompt,
      answer: { text: "I turned on two-step verification for my email.", link: "https://example.org/my-steps" },
    },
  );
  assert.deepEqual((await (await queue(outsider)).json()).submissions, []);
  assert.equal((await queue(learner)).status, 403);

  // Skills come from the course's lessons. An unknown skill rolls the mark back.
  const competencies = (await (await call(baseUrl, teacher, "GET", `/api/v1/competencies?courseId=${courseId}`)).json()).competencies;
  assert.ok(competencies.length > 0);
  const mark = (body) => call(baseUrl, teacher, "PATCH", `/api/v1/practical-submissions/${submissionId}/review`, {
    score: 100, competenceOutcome: "achieved", comments: "Clear steps.", ...body,
  });
  assert.equal((await mark({ competencyIds: [randomUUID()] })).status, 400);
  assert.equal((await pool.query("SELECT status FROM practical_submissions WHERE id=$1", [submissionId])).rows[0].status, "submitted");

  const marked = await mark({ competencyIds: [competencies[0].id] });
  assert.equal(marked.status, 200);
  const markedBody = await marked.json();
  assert.deepEqual(markedBody.competencyIds, [competencies[0].id]);
  assert.equal(markedBody.result.passed, true);
  assert.equal(markedBody.result.reviewStatus, "reviewed");
  assert.equal(markedBody.result.percentage, 100);

  const skill = await pool.query(
    "SELECT status, level, evidence_type, evidence_reference FROM learner_competencies WHERE learner_id=$1 AND competency_id=$2",
    [student.userId, competencies[0].id],
  );
  assert.deepEqual(skill.rows[0], { status: "demonstrated", level: 5, evidence_type: "practical", evidence_reference: submissionId });

  assert.deepEqual(
    { passed: (await mine()).passed, waiting: (await mine()).waitingForMarking },
    { passed: true, waiting: false },
  );
  assert.deepEqual((await (await queue(teacher)).json()).submissions, []);
  const reviewed = (await (await queue(teacher, "reviewed")).json()).submissions;
  assert.equal(reviewed[0].review.outcome, "achieved");
  assert.equal(reviewed[0].review.reviewerName, "Peter");

  // The learner and their lecturer see the skill; another lecturer does not.
  const skills = async (session, pathname) => call(baseUrl, session, "GET", pathname);
  const own = (await (await skills(learner, "/api/v1/learner/competencies/me")).json()).competencies;
  assert.deepEqual(own.map((item) => [item.code, item.status, item.evidenceType]), [[competencies[0].code, "demonstrated", "practical"]]);
  const viaTeacher = await skills(teacher, `/api/v1/learners/${student.userId}/competencies`);
  assert.equal(viaTeacher.status, 200);
  assert.equal((await viaTeacher.json()).competencies.length, 1);
  assert.equal((await skills(outsider, `/api/v1/learners/${student.userId}/competencies`)).status, 404);

  // A lecturer can also record a skill they saw in class.
  const all = (await (await call(baseUrl, teacher, "GET", "/api/v1/competencies")).json()).competencies;
  const other = all.find((item) => item.id !== competencies[0].id);
  const recorded = await call(baseUrl, teacher, "POST", `/api/v1/competencies/${other.id}/learner/${student.userId}/evidence`, {
    status: "partially_demonstrated", level: 2, evidenceType: "observation", evidence: { note: "Sent an email with an attachment." },
  });
  assert.equal(recorded.status, 201);
  assert.equal((await call(baseUrl, outsider, "POST", `/api/v1/competencies/${other.id}/learner/${student.userId}/evidence`, {
    status: "demonstrated", level: 3,
  })).status, 403);
  const after = (await (await skills(learner, "/api/v1/learner/competencies/me")).json()).competencies;
  const observed = after.find((item) => item.competencyId === other.id);
  assert.deepEqual(
    { status: observed.status, level: observed.level, type: observed.evidenceType, note: observed.note },
    { status: "partially_demonstrated", level: 2, type: "observation", note: "Sent an email with an attachment." },
  );
});
