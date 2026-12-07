// Instructors upload lessons into a module they choose. Each organisation also
// gets a "Class lessons" course so there is always one to choose.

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

// Modules an upload may target: those in courses owned by the user's teaching
// organisations, plus platform courses for platform admins.
export async function listTeachingModules(pool, session) {
  const organisationIds = teachingOrganisationIds(session);
  for (const organisationId of organisationIds) {
    await ensureClassLessonsModule(pool, organisationId);
  }
  const platformAdmin = isPlatformAdminSession(session);
  if (!organisationIds.length && !platformAdmin) return [];
  const conditions = [];
  if (organisationIds.length) {
    const placeholders = organisationIds.map((_id, index) => `$${index + 1}`).join(",");
    conditions.push(`(c.ownership_type='organisation' AND c.organisation_id IN (${placeholders}))`);
  }
  if (platformAdmin) conditions.push("c.ownership_type='platform'");
  const result = await pool.query(`
    SELECT m.id, m.title, m.position, c.id AS course_id, c.title AS course_title,
           c.organisation_id, o.name AS organisation_name,
           CASE WHEN o.class_lessons_module_id=m.id THEN 1 ELSE 0 END AS class_lessons
    FROM modules m
    JOIN courses c ON c.id=m.course_id
    LEFT JOIN organisations o ON o.id=c.organisation_id
    WHERE c.status<>'archived' AND (${conditions.join(" OR ")})
    ORDER BY o.name, c.title, m.position
  `, organisationIds);
  return result.rows.map((row) => ({
    id: row.id,
    title: row.title,
    courseId: row.course_id,
    courseTitle: row.course_title,
    organisationId: row.organisation_id,
    organisationName: row.organisation_name,
    classLessons: Number(row.class_lessons) === 1,
  }));
}
