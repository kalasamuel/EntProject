import assert from "node:assert/strict";
import { seedContent } from "../src/content-seed.js";
import { createMember, testConfig, testOnBackends } from "./helpers/backend.js";

testOnBackends("the public catalogue lists platform courses with their real modules and lessons", async (_t, { pool, startBackend }) => {
  const { baseUrl, db } = await startBackend(testConfig(), { queue: { enqueue() {}, resumeQueued() {} } });
  await seedContent(db);
  const school = await createMember(pool, { role: "organisation_admin" });
  await pool.query(
    "INSERT INTO courses (organisation_id, ownership_type, title, status) VALUES ($1, 'organisation', 'Our own course', 'published')",
    [school.organisationId],
  );

  const listResponse = await fetch(`${baseUrl}/api/v1/public/courses`);
  assert.equal(listResponse.status, 200);
  const { courses } = await listResponse.json();
  assert.deepEqual(courses.map((course) => [course.title, course.moduleCount, course.lessonCount]), [
    ["Digital Foundations", 2, 5],
    ["Digital Problem Solving", 2, 4],
    ["Digital Safety", 2, 5],
    ["Files and Productivity", 2, 5],
    ["Internet and Communication", 2, 5],
  ]);
  const safety = courses.find((course) => course.title === "Digital Safety");
  assert.match(safety.description, /mobile money/);
  assert.ok(safety.objectives.includes("Turn on two-step verification for important accounts"));
  assert.equal(safety.difficulty, "intermediate");
  assert.equal(safety.duration, "About 5 weeks, one lesson a week");
  assert.deepEqual(safety.languages, ["en", "lg"]);

  const detail = await (await fetch(`${baseUrl}/api/v1/public/courses/${safety.id}`)).json();
  assert.equal(detail.course.title, "Digital Safety");
  assert.deepEqual(detail.modules.map((module) => [module.title, module.lessons.map((lesson) => lesson.title)]), [
    ["Protect your accounts", ["Strong passwords and PINs", "Two-step verification"]],
    ["Spot scams", ["Phishing links and fake SMS", "Mobile money scams", "Protecting personal information"]],
  ]);
  assert.equal(JSON.stringify(detail).includes("sections"), false, "lesson content stays private");

  const own = await pool.query("SELECT id FROM courses WHERE title='Our own course'");
  assert.equal((await fetch(`${baseUrl}/api/v1/public/courses/${own.rows[0].id}`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/v1/public/courses/not-a-course`)).status, 404);
});
