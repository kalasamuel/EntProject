import assert from "node:assert/strict";
import { createMember, signIn, testOnBackends } from "./helpers/backend.js";

function send(baseUrl, method, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

testOnBackends("organisations manage settings, programme courses and cohort courses", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend();
  const admin = await createMember(pool, { role: "organisation_admin" });
  const learner = await createMember(pool, { role: "learner", organisationId: admin.organisationId });
  const orgId = admin.organisationId;
  const { headers } = await signIn(baseUrl, admin.email);

  const settings = await send(baseUrl, "PATCH", `/api/v1/organisations/${orgId}/settings`, headers, {
    settings: { defaultLanguage: "lg" },
  });
  assert.equal(settings.status, 200);
  const read = await (await send(baseUrl, "GET", `/api/v1/organisations/${orgId}/settings`, headers)).json();
  assert.deepEqual(read.settings, { defaultLanguage: "lg" });

  const programmeResponse = await send(baseUrl, "POST", "/api/v1/programmes", headers, {
    organisationId: orgId,
    title: "Community digital skills",
    targetLearnerIds: [learner.userId],
  });
  assert.equal(programmeResponse.status, 201);
  const { programme } = await programmeResponse.json();
  assert.deepEqual(programme.target_learner_ids, [learner.userId]);

  const course = await pool.query(
    "SELECT id FROM courses WHERE ownership_type='platform' AND title='Digital Safety'",
  );
  const courseId = course.rows[0].id;
  const assigned = await send(baseUrl, "PUT", `/api/v1/programmes/${programme.id}/courses`, headers, { courseIds: [courseId] });
  assert.equal(assigned.status, 200);
  const listed = await (await send(baseUrl, "GET", `/api/v1/programmes/${programme.id}/courses`, headers)).json();
  assert.ok(JSON.stringify(listed).includes(courseId));

  const cohortResponse = await send(baseUrl, "POST", "/api/v1/cohorts", headers, {
    organisationId: orgId,
    programmeId: programme.id,
    title: "Evening group",
  });
  assert.equal(cohortResponse.status, 201);
  const cohortId = (await cohortResponse.json()).cohort.id;
  const cohortCourses = await send(baseUrl, "PUT", `/api/v1/cohorts/${cohortId}/courses`, headers, { courseIds: [courseId] });
  assert.equal(cohortCourses.status, 200);
  const cohort = await send(baseUrl, "GET", `/api/v1/cohorts/${cohortId}`, headers);
  assert.equal(cohort.status, 200);
  assert.ok(JSON.stringify(await cohort.json()).includes(courseId));
});
