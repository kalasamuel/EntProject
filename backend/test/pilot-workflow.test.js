import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { createLessonPipeline } from "../src/pipeline.js";
import {
  createMember,
  signIn,
  TEST_PASSWORD,
  testConfig,
  testOnBackends,
} from "./helpers/backend.js";

const videoSignature = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);

async function call(baseUrl, method, route, session, body) {
  const headers = { ...(session?.headers || {}) };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (response.status >= 500) console.error("pilot_request_failure", method, route);
  return { response, payload };
}

function expectStatus(result, status) {
  assert.equal(result.response.status, status, JSON.stringify(result.payload));
  return result.payload;
}

function traceQueries(target) {
  const query = target.query;
  target.query = async function tracedQuery(...args) {
    try {
      return await query.apply(this, args);
    } catch (error) {
      if (error.code === "42P10" || error.code === "SQLITE_ERROR") {
        console.error("pilot_workflow_query_failure", args[0], error.message);
      }
      throw error;
    }
  };
}

async function inviteAndAccept({ baseUrl, session, organisationId, email, role, platformInvite = false }) {
  const route = platformInvite
    ? "/api/v1/memberships"
    : `/api/v1/organisations/${organisationId}/invitations`;
  const body = platformInvite
    ? { organisationId, email, role }
    : { emails: [email], role };
  const invitation = expectStatus(await call(baseUrl, "POST", route, session, body), platformInvite ? 202 : 201);
  const inviteUrl = platformInvite ? invitation.inviteUrl : invitation.results[0].inviteUrl;
  const token = new URLSearchParams(new URL(inviteUrl).hash.slice(1)).get("invite");
  assert.ok(token);
  const accepted = expectStatus(await call(baseUrl, "POST", "/api/v1/memberships/invitations/accept", null, {
    token,
    name: `Pilot ${role}`,
    password: TEST_PASSWORD,
    termsAccepted: true,
    privacyAccepted: true,
  }), 201);
  return accepted.user;
}

testOnBackends("institutional pilot workflow validates access, learning, reporting, certificates, and offline sync", async (t, { pool, startBackend }) => {
  traceQueries(pool);
  const config = testConfig();
  t.after(() => fs.rmSync(config.dataDir, { recursive: true, force: true }));
  const queuedLessons = [];
  const { baseUrl, db } = await startBackend(config, {
    queue: { enqueue: (lessonId) => queuedLessons.push(lessonId), resumeQueued() {} },
    email: { async send() { return { accepted: true, mode: "test" }; } },
  });

  const platformAdmin = await createMember(pool, { role: "platform_admin" });
  const platformSession = await signIn(baseUrl, platformAdmin.email);
  const suffix = crypto.randomUUID();
  const organisation = expectStatus(await call(baseUrl, "POST", "/api/v1/organisations", platformSession, {
    name: "Synthetic Pilot School",
    slug: `synthetic-pilot-${suffix}`,
    organisationType: "school",
    location: "Test fixture",
  }), 201).organisation;
  const adminEmail = `pilot-admin-${suffix}@example.test`;
  const organisationAdmin = await inviteAndAccept({
    baseUrl,
    session: platformSession,
    organisationId: organisation.id,
    email: adminEmail,
    role: "organisation_admin",
    platformInvite: true,
  });
  const adminSession = await signIn(baseUrl, organisationAdmin.email);

  const instructor = await inviteAndAccept({
    baseUrl,
    session: adminSession,
    organisationId: organisation.id,
    email: `pilot-instructor-${suffix}@example.test`,
    role: "instructor",
  });
  const learner = await inviteAndAccept({
    baseUrl,
    session: adminSession,
    organisationId: organisation.id,
    email: `pilot-learner-${suffix}@example.test`,
    role: "learner",
  });
  const instructorSession = await signIn(baseUrl, instructor.email);
  const learnerSession = await signIn(baseUrl, learner.email);

  const course = expectStatus(await call(baseUrl, "POST", "/api/v1/courses", adminSession, {
    organisationId: organisation.id,
    title: `Digital foundations ${suffix}`,
    status: "published",
    languages: ["en", "lg"],
    learningObjectives: ["Review a web address before opening a link."],
  }), 201).course;
  const module = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/courses/${course.id}/modules`,
    adminSession,
    { title: "Safe browsing", learningObjectives: ["Inspect web addresses."] },
  ), 201).module;
  const programme = expectStatus(await call(baseUrl, "POST", "/api/v1/programmes", adminSession, {
    organisationId: organisation.id,
    title: `Digital skills ${suffix}`,
    status: "active",
    learningObjectives: ["Browse safely."],
  }), 201).programme;
  expectStatus(await call(baseUrl, "PUT", `/api/v1/programmes/${programme.id}/courses`, adminSession, {
    courseIds: [course.id],
  }), 200);
  const cohort = expectStatus(await call(baseUrl, "POST", "/api/v1/cohorts", adminSession, {
    organisationId: organisation.id,
    programmeId: programme.id,
    title: `Cohort ${suffix}`,
    status: "active",
  }), 201).cohort;
  expectStatus(await call(baseUrl, "PUT", `/api/v1/cohorts/${cohort.id}/courses`, adminSession, {
    courseIds: [course.id],
  }), 200);
  expectStatus(await call(baseUrl, "POST", `/api/v1/cohorts/${cohort.id}/instructors`, adminSession, {
    userId: instructor.id,
  }), 201);
  expectStatus(await call(baseUrl, "POST", `/api/v1/cohorts/${cohort.id}/enrolments`, adminSession, {
    learnerId: learner.id,
  }), 201);

  const modules = expectStatus(await call(baseUrl, "GET", "/api/instructor/modules", instructorSession), 200).modules;
  assert.ok(modules.some((item) => item.id === module.id && item.courseId === course.id));
  const upload = new FormData();
  upload.set("title", "Review suspicious links");
  upload.set("description", "Read the web address before opening a link.");
  upload.set("courseId", course.id);
  upload.set("moduleId", module.id);
  upload.set("video", new Blob([videoSignature], { type: "video/webm" }), "lesson.webm");
  const uploaded = await fetch(`${baseUrl}/api/instructor/lessons`, {
    method: "POST",
    headers: instructorSession.headers,
    body: upload,
  });
  const uploadedPayload = await uploaded.json();
  assert.equal(uploaded.status, 202, JSON.stringify(uploadedPayload));
  const lessonId = uploadedPayload.lesson.id;
  assert.deepEqual(queuedLessons, [lessonId]);

  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      async transcribe() {
        return [{ start: 0, end: 6, text: "Read the web address before opening a link." }];
      },
    },
    generator: {
      async generateLesson() {
        return {
          title: "Review suspicious links",
          objectives: ["Inspect a web address."],
          sections: [{
            heading: "Check the address",
            content: "Read the web address before opening a link.",
            startTime: 0,
            endTime: 6,
          }],
          keyPoints: ["Inspect the address."],
          quiz: [{
            question: "What should you check before opening a link?",
            options: ["The web address", "The page colour"],
            correctAnswerIndex: 0,
            explanation: "Check the web address first.",
          }],
        };
      },
    },
    translator: {
      async translateMany(values) {
        return values.map((value) => `review-required:${value}`);
      },
    },
    maxProcessingChars: config.maxProcessingChars,
  });
  await pipeline.process(lessonId);
  assert.equal((await db.getLesson(lessonId)).status, "processing_complete");

  const inaccessibleBeforeApproval = await call(
    baseUrl,
    "GET",
    `/api/learner/lessons/${lessonId}`,
    learnerSession,
  );
  expectStatus(inaccessibleBeforeApproval, 404);
  const submission = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/instructor/lessons/${lessonId}/submit`,
    instructorSession,
    {},
  ), 200);
  assert.equal(submission.lesson.review.status, "pending_educational_review");
  expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/lessons/${lessonId}/reviews`,
    adminSession,
    { reviewType: "educational", decision: "approved", comments: "Synthetic review fixture." },
  ), 201);
  expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/lessons/${lessonId}/reviews`,
    adminSession,
    { reviewType: "language", decision: "approved", comments: "Native-language review is simulated, not validated." },
  ), 201);
  const published = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/lessons/${lessonId}/publish`,
    adminSession,
    {},
  ), 200);
  assert.equal(published.status, "published");

  const outsider = await createMember(pool, { role: "learner" });
  const outsiderSession = await signIn(baseUrl, outsider.email);
  expectStatus(await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, outsiderSession), 404);
  expectStatus(await call(baseUrl, "GET", `/api/learner/lessons/${lessonId}`, null), 401);
  const learnerLesson = expectStatus(await call(
    baseUrl,
    "GET",
    `/api/learner/lessons/${lessonId}`,
    learnerSession,
  ), 200).lesson;
  assert.equal(learnerLesson.contentVersion, "1");
  assert.equal(learnerLesson.content.en.quiz[0].correctAnswerIndex, undefined);
  assert.match(learnerLesson.content.lg.title, /^review-required:/);

  const videoResponse = await fetch(`${baseUrl}/api/learner/lessons/${lessonId}/video`, {
    headers: learnerSession.headers,
    method: "GET",
  });
  assert.equal(videoResponse.status, 200);
  const subtitles = await call(
    baseUrl,
    "GET",
    `/api/learner/lessons/${lessonId}/subtitles/lg.vtt`,
    learnerSession,
  );
  expectStatus(subtitles, 200);
  assert.match(subtitles.payload.subtitles || subtitles.payload, /review-required:/);
  const quiz = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/learner/lessons/${lessonId}/quiz-attempts`,
    learnerSession,
    { answers: [0], language: "lg" },
  ), 201);
  assert.equal(quiz.attempt.percentage, 100);
  assert.equal(quiz.attempt.language, "lg");

  const progress = await call(
    baseUrl,
    "PUT",
    `/api/v1/learner/progress/lessons/${lessonId}`,
    learnerSession,
    { progress: 100, exerciseCompleted: true },
  );
  expectStatus(progress, 200);
  assert.equal((await call(
    baseUrl,
    "PUT",
    `/api/v1/learner/progress/lessons/${lessonId}`,
    outsiderSession,
    { progress: 100 },
  )).response.status, 404);

  const assessment = expectStatus(await call(baseUrl, "POST", "/api/v1/assessments", adminSession, {
    organisationId: organisation.id,
    courseId: course.id,
    moduleId: module.id,
    title: "Safe browsing assessment",
    passMark: 80,
    attemptLimit: 2,
    eligibility: { mandatoryLessonIds: [lessonId] },
    questions: [{
      prompt: "What should be checked before opening a link?",
      type: "single_choice",
      options: [
        { text: "The web address", correct: true },
        { text: "The page colour", correct: false },
      ],
    }],
  }), 201).assessment;
  expectStatus(await call(
    baseUrl,
    "PATCH",
    `/api/v1/assessments/${assessment.id}/publish`,
    adminSession,
    {},
  ), 200);
  const assessmentDetail = expectStatus(await call(
    baseUrl,
    "GET",
    `/api/v1/assessments/${assessment.id}`,
    learnerSession,
  ), 200);
  assert.equal("correct" in assessmentDetail.questions[0].options[0], false);
  const attempt = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/assessments/${assessment.id}/attempts`,
    learnerSession,
    {},
  ), 201);
  const questionId = assessmentDetail.questions[0].id;
  const correctOption = assessmentDetail.questions[0].options.find((option) => option.text === "The web address");
  assert.ok(correctOption);
  assert.equal((await call(
    baseUrl,
    "PUT",
    `/api/v1/attempts/${attempt.attemptId}/responses`,
    learnerSession,
    { responses: [{ questionId: crypto.randomUUID(), selectedOptionIds: [correctOption.id] }] },
  )).response.status, 400);
  expectStatus(await call(
    baseUrl,
    "PUT",
    `/api/v1/attempts/${attempt.attemptId}/responses`,
    learnerSession,
    { responses: [{ questionId, selectedOptionIds: [correctOption.id] }] },
  ), 200);
  const practical = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/attempts/${attempt.attemptId}/practical`,
    learnerSession,
    {
      submission: { activity: "Identify a suspicious link and explain the risk." },
      rubric: { identifiesRisk: true },
      comment: "Synthetic practical-work fixture.",
    },
  ), 201).submission;
  const assessmentResult = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/attempts/${attempt.attemptId}/submit`,
    learnerSession,
    {},
  ), 200);
  assert.equal(assessmentResult.passed, true);
  assert.equal(assessmentResult.percentage, 100);
  const practicalReview = expectStatus(await call(
    baseUrl,
    "PATCH",
    `/api/v1/practical-submissions/${practical.id}/review`,
    instructorSession,
    {
      score: 90,
      competenceOutcome: "achieved",
      comments: "Synthetic feedback fixture.",
      rubricScores: { identifiesRisk: 90 },
    },
  ), 200);
  assert.equal(practicalReview.review.competence_outcome, "achieved");

  const framework = await pool.query(`
    INSERT INTO competency_frameworks (organisation_id,title,description,status)
    VALUES ($1,'Pilot fixture framework','Synthetic test framework','active')
    RETURNING id
  `, [organisation.id]);
  const competency = await pool.query(`
    INSERT INTO competencies (framework_id,code,title,description)
    VALUES ($1,'SAFE-PILOT','Identify suspicious links','Synthetic test competency')
    RETURNING id
  `, [framework.rows[0].id]);
  const template = expectStatus(await call(baseUrl, "POST", "/api/v1/certificate-templates", adminSession, {
    organisationId: organisation.id,
    title: "Safe browsing completion",
    achievementType: "assessed_competency",
    eligibility: {
      assessmentMinimumScore: 80,
      requirePracticalExercise: true,
      requiredCompetencyIds: [competency.rows[0].id],
    },
  }), 201).template;
  const certificateBody = {
    organisationId: organisation.id,
    courseId: course.id,
    learnerId: learner.id,
    achievementType: "assessed_competency",
    templateId: template.id,
  };
  assert.equal((await call(
    baseUrl,
    "POST",
    "/api/v1/certificates/issuances",
    adminSession,
    certificateBody,
  )).response.status, 409);
  assert.equal((await call(
    baseUrl,
    "POST",
    "/api/v1/certificates/issuances",
    learnerSession,
    certificateBody,
  )).response.status, 403);
  const evidence = expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/competencies/${competency.rows[0].id}/learner/${learner.id}/evidence`,
    instructorSession,
    {
      status: "demonstrated",
      level: 2,
      evidenceType: "practical",
      evidenceReference: practical.id,
      evidence: { reviewId: practicalReview.review.id, score: 90 },
    },
  ), 201);
  assert.equal(evidence.competency.status, "demonstrated");

  const analytics = expectStatus(await call(
    baseUrl,
    "GET",
    `/api/v1/analytics/organisation/${organisation.id}`,
    adminSession,
  ), 200);
  assert.equal(analytics.metrics.activeLearners, 1);
  assert.equal(analytics.metrics.completedLearners, 1);
  assert.equal(analytics.metrics.assessmentPassRate, 100);
  const performance = analytics.coursePerformance.find((item) => item.id === course.id);
  assert.deepEqual(
    [performance?.enrolled_learners, performance?.completed_learners, Number(performance?.completion_rate)],
    [1, 1, 100],
  );
  assert.deepEqual(
    analytics.coursePerformance.filter((item) => item.id !== course.id),
    [],
  );
  const reportResponse = await fetch(
    `${baseUrl}/api/v1/reports/organisation/${organisation.id}/learners.csv`,
    { headers: adminSession.headers },
  );
  assert.equal(reportResponse.status, 200);
  const report = await reportResponse.text();
  assert.match(report, new RegExp(learner.email));
  assert.match(report, /100/);
  assert.equal((await call(
    baseUrl,
    "GET",
    `/api/v1/reports/organisation/${organisation.id}/learners.csv`,
    outsiderSession,
  )).response.status, 403);

  const issued = expectStatus(await call(
    baseUrl,
    "POST",
    "/api/v1/certificates/issuances",
    adminSession,
    certificateBody,
  ), 201).certificate;
  const verification = expectStatus(await call(
    baseUrl,
    "GET",
    `/verify-certificate/${issued.verification_code}`,
  ), 200);
  assert.equal(verification.certificate.status, "valid");
  assert.equal("learnerEmail" in verification.certificate, false);
  expectStatus(await call(
    baseUrl,
    "POST",
    `/api/v1/certificates/${issued.id}/revoke`,
    adminSession,
    { reason: "Synthetic verification fixture." },
  ), 200);
  assert.equal(expectStatus(await call(
    baseUrl,
    "GET",
    `/verify-certificate/${issued.verification_code}`,
  ), 200).certificate.status, "revoked");

  const offlinePackage = expectStatus(await call(
    baseUrl,
    "POST",
    "/api/v1/offline-content/download",
    learnerSession,
    { lessonId },
  ), 201).package;
  assert.equal(offlinePackage.contentVersion, "1");
  assert.equal(offlinePackage.lesson.videoUrl, `/api/learner/lessons/${lessonId}/video`);
  assert.equal(offlinePackage.lesson.content.en.quiz[0].correctAnswerIndex, undefined);
  const sync = expectStatus(await call(
    baseUrl,
    "POST",
    "/api/v1/offline-sync/changes",
    learnerSession,
    {
      deviceId: `pilot-device-${suffix}`,
      baseRevision: 0,
      changes: [{
        activityId: `offline-progress-${suffix}`,
        type: "lesson_progress",
        lessonId,
        progress: 100,
        contentVersion: offlinePackage.contentVersion,
      }],
    },
  ), 200);
  assert.equal(sync.results[0].status, "synchronised");
  assert.equal(sync.revision, 1);
  const syncStatus = expectStatus(await call(
    baseUrl,
    "GET",
    "/api/v1/offline-sync/status",
    learnerSession,
  ), 200);
  assert.equal(syncStatus.synchronisations[0].status, "processed");
});
