import assert from "node:assert/strict";
import test from "node:test";
import { checkCourseContent, loadCourseContent, seedContent } from "../src/content-seed.js";
import { createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";

test("every course content file is valid written lesson content", () => {
  const courses = loadCourseContent();
  assert.deepEqual(courses.map((course) => course.course), [
    "Digital Foundations",
    "Files and Productivity",
    "Internet and Communication",
    "Digital Safety",
    "Digital Problem Solving",
  ]);
  assert.deepEqual(checkCourseContent(courses), []);
});

test("content checks catch repeated keys and timed sections", () => {
  const [course] = loadCourseContent();
  const lesson = course.modules[0].lessons[0];
  const timed = structuredClone(lesson);
  timed.en.sections[0].startTime = 0;
  timed.en.sections[0].endTime = 5;
  const problems = checkCourseContent([{ ...course, modules: [{ title: "Copy", lessons: [lesson, timed] }] }]);
  assert.ok(problems.some((problem) => problem.includes("duplicate key")));
  assert.ok(problems.some((problem) => problem.includes("no section times")));
});

testOnBackends("seeding adds the course content once and the lessons wait for platform review", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });

  const first = await seedContent(db);
  assert.deepEqual(first, { modules: 10, lessons: 24, assessments: 5, skipped: 0 });
  const second = await seedContent(db);
  assert.deepEqual(second, { modules: 0, lessons: 0, assessments: 0, skipped: 24 });

  const linked = await pool.query(`
    SELECT l.title, c.code FROM lesson_competencies lc
    JOIN lessons l ON l.id=lc.lesson_id JOIN competencies c ON c.id=lc.competency_id
    WHERE l.title='A first spreadsheet'
  `);
  assert.deepEqual(linked.rows, [{ title: "A first spreadsheet", code: "SHEET-01" }]);
  const assessments = await pool.query("SELECT title, status, pass_mark FROM assessments ORDER BY title");
  assert.equal(assessments.rows.length, 5);
  assert.ok(assessments.rows.every((row) => row.status === "draft" && Number(row.pass_mark) === 70));

  const admin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const queue = await (await fetch(`${baseUrl}/api/v1/platform/lessons/review`, { headers: admin.headers })).json();
  assert.equal(queue.waiting.length, 24);
  assert.deepEqual(queue.published, []);
  const safety = queue.waiting.find((lesson) => lesson.title === "Mobile money scams");
  assert.equal(safety.courseTitle, "Digital Safety");
  assert.equal(safety.moduleTitle, "Spot scams");
  assert.equal(safety.content.lg.title, "Obufere bwa mobile money");
});
