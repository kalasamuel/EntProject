import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { insertDraftAssessment } from "./assessment-store.js";
import { validateBilingualContent } from "./lesson-content.js";

export const CONTENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../content");

export function loadCourseContent(directory = CONTENT_DIR) {
  return fs.readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ file: name, ...JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")) }));
}

// Returns a list of problems in the content files; an empty list means they are fine.
export function checkCourseContent(courses) {
  const problems = [];
  const keys = new Set();
  for (const course of courses) {
    const where = course.file || course.course;
    if (!course.course) problems.push(`${where}: course title is missing.`);
    if (!Array.isArray(course.modules) || !course.modules.length) problems.push(`${where}: no modules.`);
    for (const module of course.modules || []) {
      if (!module.title) problems.push(`${where}: a module has no title.`);
      for (const lesson of module.lessons || []) {
        const label = `${where}: ${lesson.key || lesson.title}`;
        if (!lesson.key || !lesson.title) problems.push(`${label}: key and title are required.`);
        if (keys.has(lesson.key)) problems.push(`${label}: duplicate key.`);
        keys.add(lesson.key);
        const error = validateBilingualContent({ en: lesson.en, lg: lesson.lg }, { requireTimes: false });
        if (error) problems.push(`${label}: ${error}`);
        if ([lesson.en, lesson.lg].some((language) => language?.sections?.some((section) =>
          section.startTime != null || section.endTime != null))) {
          problems.push(`${label}: written lessons have no section times.`);
        }
      }
    }
    const assessment = course.assessment;
    if (assessment) {
      if (!assessment.title || !Array.isArray(assessment.questions) || !assessment.questions.length) {
        problems.push(`${where}: the assessment needs a title and questions.`);
      }
      if (assessment.passMark !== 70) problems.push(`${where}: the assessment pass mark should be 70.`);
    }
  }
  return problems;
}

async function oneRow(pool, sql, values) {
  return (await pool.query(sql, values)).rows[0] || null;
}

async function ensureModule(pool, courseId, title) {
  const existing = await oneRow(pool, "SELECT id FROM modules WHERE course_id=$1 AND title=$2", [courseId, title]);
  if (existing) return { id: existing.id, created: false };
  const created = await oneRow(pool, `
    INSERT INTO modules (course_id, title, position)
    VALUES ($1, $2, (SELECT COALESCE(max(position),-1)+1 FROM modules WHERE course_id=$1))
    RETURNING id
  `, [courseId, title]);
  return { id: created.id, created: true };
}

async function linkCompetencies(pool, lessonId, codes = []) {
  for (const code of codes) {
    const competency = await oneRow(pool, `
      SELECT c.id FROM competencies c
      JOIN competency_frameworks f ON f.id=c.framework_id
      WHERE f.organisation_id IS NULL AND c.code=$1
    `, [code]);
    if (!competency) throw new Error(`Competency ${code} was not found.`);
    await pool.query(
      "INSERT INTO lesson_competencies (lesson_id, competency_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [lessonId, competency.id],
    );
  }
}

async function ensureAssessment(pool, courseId, assessment) {
  const existing = await oneRow(
    pool,
    "SELECT id FROM assessments WHERE course_id=$1 AND organisation_id IS NULL AND title=$2",
    [courseId, assessment.title],
  );
  if (existing) return false;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await insertDraftAssessment(client, {
      courseId,
      title: assessment.title,
      passMark: assessment.passMark,
      questions: assessment.questions,
      content: assessment,
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return true;
}

// Adds the platform course content. Lessons arrive waiting for review and
// assessments as drafts. Anything already added is left as it is, so the seed
// can run again after new lessons are written.
export async function seedContent(db, { courses = loadCourseContent() } = {}) {
  const problems = checkCourseContent(courses);
  if (problems.length) {
    throw new Error(`The course content has problems:\n${problems.join("\n")}`);
  }
  const counts = { modules: 0, lessons: 0, assessments: 0, skipped: 0 };
  for (const course of courses) {
    const courseRow = await oneRow(
      db.pool,
      "SELECT id FROM courses WHERE ownership_type='platform' AND lower(title)=lower($1)",
      [course.course],
    );
    if (!courseRow) throw new Error(`Platform course "${course.course}" was not found. Run the migrations first.`);

    for (const module of course.modules) {
      const moduleRow = await ensureModule(db.pool, courseRow.id, module.title);
      if (moduleRow.created) counts.modules += 1;
      for (const lesson of module.lessons) {
        const existing = await oneRow(db.pool, `
          SELECT lv.lesson_id FROM lesson_versions lv
          WHERE lv.provenance_json->>'contentKey'=$1
        `, [lesson.key]);
        if (existing) {
          counts.skipped += 1;
          continue;
        }
        const created = await db.createTextLesson({
          moduleId: moduleRow.id,
          title: lesson.title,
          description: lesson.description || "",
          content: { en: lesson.en, lg: lesson.lg },
          editorialStatus: "pending_educational_review",
          provenance: { source: "platform_content", contentKey: lesson.key },
        });
        await linkCompetencies(db.pool, created.id, lesson.competencies);
        counts.lessons += 1;
      }
    }
    if (course.assessment && await ensureAssessment(db.pool, courseRow.id, course.assessment)) {
      counts.assessments += 1;
    }
  }
  return counts;
}
