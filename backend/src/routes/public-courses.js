import { handleRouteError, httpError } from "./access.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function list(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.startsWith("[")) {
    try {
      return JSON.parse(value);
    } catch {
      return [];
    }
  }
  return [];
}

function mapCourse(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    objectives: list(row.learning_objectives),
    difficulty: row.difficulty || null,
    audience: row.target_audience || null,
    duration: row.estimated_duration || null,
    languages: list(row.languages),
    moduleCount: Number(row.module_count || 0),
    lessonCount: Number(row.lesson_count || 0),
  };
}

const COURSE_FIELDS = `
  SELECT c.id, c.title, c.description, c.learning_objectives, c.difficulty,
         c.target_audience, c.estimated_duration, c.languages,
         (SELECT count(*) FROM modules m WHERE m.course_id=c.id) AS module_count,
         (SELECT count(*) FROM lessons l JOIN modules m ON m.id=l.module_id
           WHERE m.course_id=c.id AND l.status NOT IN ('archived', 'failed')) AS lesson_count
  FROM courses c
  WHERE c.ownership_type='platform' AND c.status='published'
`;

// The public catalogue: published platform courses with their module and
// lesson titles. Lesson content stays behind sign-in.
export function registerPublicCourseRoutes(app, { db }) {
  app.get("/api/v1/public/courses", async (_request, response, next) => {
    try {
      const result = await db.pool.query(`${COURSE_FIELDS} ORDER BY c.title`);
      response.json({ courses: result.rows.map(mapCourse) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/public/courses/:courseId", async (request, response, next) => {
    try {
      if (!UUID.test(request.params.courseId)) throw httpError(404, "Course not found.");
      const course = await db.pool.query(`${COURSE_FIELDS} AND c.id=$1`, [request.params.courseId]);
      if (!course.rows.length) throw httpError(404, "Course not found.");
      const modules = await db.pool.query(`
        SELECT m.id, m.title, m.description, m.position
        FROM modules m
        WHERE m.course_id=$1
        ORDER BY m.position, m.title
      `, [request.params.courseId]);
      const lessons = await db.pool.query(`
        SELECT l.id, l.title, l.module_id, l.position
        FROM lessons l
        JOIN modules m ON m.id=l.module_id
        WHERE m.course_id=$1 AND l.status NOT IN ('archived', 'failed')
        ORDER BY l.position, l.title
      `, [request.params.courseId]);
      response.json({
        course: mapCourse(course.rows[0]),
        modules: modules.rows.map((module) => ({
          id: module.id,
          title: module.title,
          description: module.description || "",
          lessons: lessons.rows
            .filter((lesson) => lesson.module_id === module.id)
            .map((lesson) => ({ id: lesson.id, title: lesson.title })),
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
