// Lessons that instructors upload for their classes live in one organisation
// course, so an upload does not need a course or module to be chosen first.

const TEACHING_ROLES = ["instructor", "organisation_admin"];

export function teachingOrganisationIds(session) {
  return [...new Set(session.memberships
    .filter((membership) => TEACHING_ROLES.includes(membership.role))
    .map((membership) => membership.organisation_id))];
}

export function isPlatformAdminSession(session) {
  return session.memberships.some((membership) => membership.role === "platform_admin");
}

export function canTeachLesson(session, lesson) {
  return isPlatformAdminSession(session) || teachingOrganisationIds(session).includes(lesson.organisation_id);
}

export async function ensureClassLessonsModule(pool, organisationId) {
  const existing = await pool.query(`
    SELECT m.id FROM organisations o
    JOIN modules m ON m.id=o.class_lessons_module_id
    WHERE o.id=$1
  `, [organisationId]);
  if (existing.rows.length) return existing.rows[0].id;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const course = await client.query(`
      INSERT INTO courses (organisation_id, ownership_type, title, description, status)
      VALUES ($1, 'organisation', 'Class lessons', 'Lessons uploaded by instructors for their classes.', 'published')
      RETURNING id
    `, [organisationId]);
    const module = await client.query(
      "INSERT INTO modules (course_id, title, position) VALUES ($1, 'Lessons', 0) RETURNING id",
      [course.rows[0].id],
    );
    await client.query(
      "UPDATE organisations SET class_lessons_module_id=$2 WHERE id=$1",
      [organisationId, module.rows[0].id],
    );
    await client.query("COMMIT");
    return module.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
