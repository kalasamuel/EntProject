// Joining a class enrols the student in the class's course. These enrolments
// are marked source='class' so they can be released when the student leaves.

// Postgres treats NULL programme and cohort ids as distinct in the unique key,
// so the existing row is looked up first instead of relying on ON CONFLICT.
export async function enrolClassMember(queryable, classRow, learnerId) {
  if (!classRow.course_id || !learnerId) return;
  const existing = await queryable.query(`
    SELECT id, status FROM enrolments
    WHERE learner_id=$1 AND organisation_id=$2 AND course_id=$3
      AND programme_id IS NULL AND cohort_id IS NULL
  `, [learnerId, classRow.organisation_id, classRow.course_id]);
  if (existing.rows[0]) {
    if (existing.rows[0].status !== "active") {
      await queryable.query(
        "UPDATE enrolments SET status='active', source='class', updated_at=now() WHERE id=$1",
        [existing.rows[0].id],
      );
    }
    return;
  }
  await queryable.query(`
    INSERT INTO enrolments (organisation_id, learner_id, course_id, scope_type, status, source)
    VALUES ($1, $2, $3, 'course', 'active', 'class')
  `, [classRow.organisation_id, learnerId, classRow.course_id]);
}

export async function enrolClassMembers(queryable, classRow) {
  if (!classRow.course_id) return;
  const members = await queryable.query(
    "SELECT learner_id FROM class_members WHERE class_id=$1 AND status='active' AND learner_id IS NOT NULL",
    [classRow.id],
  );
  for (const member of members.rows) {
    await enrolClassMember(queryable, classRow, member.learner_id);
  }
}

// The class enrolment ends only when no other active class or cohort still
// gives the student the same course. Enrolments an admin made are left alone.
export async function releaseClassEnrolment(queryable, classRow, learnerId) {
  if (!classRow.course_id || !learnerId) return;
  const stillTaught = await queryable.query(`
    SELECT 1 FROM class_members m
    JOIN classes c ON c.id=m.class_id
    WHERE m.learner_id=$1 AND m.status='active' AND c.status='active'
      AND c.course_id=$2 AND c.organisation_id=$3 AND c.id<>$4
    UNION ALL
    SELECT 1 FROM enrolments e
    JOIN cohort_courses cc ON cc.cohort_id=e.cohort_id
    WHERE e.learner_id=$1 AND e.status='active' AND e.organisation_id=$3 AND cc.course_id=$2
  `, [learnerId, classRow.course_id, classRow.organisation_id, classRow.id]);
  if (stillTaught.rows.length) return;
  await queryable.query(`
    UPDATE enrolments SET status='removed', updated_at=now()
    WHERE learner_id=$1 AND organisation_id=$2 AND course_id=$3
      AND programme_id IS NULL AND cohort_id IS NULL
      AND source='class' AND status='active'
  `, [learnerId, classRow.organisation_id, classRow.course_id]);
}

// The organisation's "Class lessons" course holds lecturer uploads. It is never
// a class's own course.
export async function classLessonsCourseId(queryable, organisationId) {
  const result = await queryable.query(`
    SELECT m.course_id FROM organisations o
    JOIN modules m ON m.id=o.class_lessons_module_id
    WHERE o.id=$1
  `, [organisationId]);
  return result.rows[0]?.course_id || null;
}

// Courses a class in this organisation can teach: platform courses with
// published lessons
// and the organisation's own courses, except the Class lessons course.
export async function classCourseOptions(queryable, organisationId) {
  const excluded = await classLessonsCourseId(queryable, organisationId);
  const result = await queryable.query(`
    SELECT c.id, c.title, c.ownership_type, c.status, c.organisation_id
    FROM courses c
    WHERE (
      (c.ownership_type='platform' AND (c.status='published' OR EXISTS (
        SELECT 1 FROM lessons l JOIN modules m ON m.id=l.module_id
        WHERE m.course_id=c.id AND l.status='published'
      )))
      OR (c.organisation_id=$1 AND c.status IN ('draft', 'published'))
    )
    ORDER BY CASE WHEN c.ownership_type='platform' THEN 0 ELSE 1 END, c.title
  `, [organisationId]);
  return result.rows
    .filter((row) => row.id !== excluded)
    .map((row) => ({
      id: row.id,
      title: row.title,
      ownership: row.ownership_type,
      status: row.status,
    }));
}

// Who may mark a learner's work or record their skills: a platform admin, an
// admin of an organisation the learner belongs to, a lecturer whose active
// class the learner is in, or an instructor of the learner's cohort. A course
// or organisation narrows the check when the work belongs to one.
export async function canAssessLearner(queryable, session, learnerId, { courseId = null, organisationId = null } = {}) {
  if (!learnerId) return false;
  if (session.memberships.some((membership) => membership.role === "platform_admin")) return true;
  const adminOrganisations = session.memberships
    .filter((membership) => membership.role === "organisation_admin")
    .map((membership) => membership.organisation_id)
    .filter((id) => !organisationId || id === organisationId);
  if (adminOrganisations.length) {
    const member = await queryable.query(`
      SELECT 1 FROM organisation_memberships
      WHERE user_id=$1 AND status='active'
        AND organisation_id IN (${adminOrganisations.map((_id, index) => `$${index + 2}`).join(",")})
      LIMIT 1
    `, [learnerId, ...adminOrganisations]);
    if (member.rows.length) return true;
  }
  const taught = await queryable.query(`
    SELECT 1 FROM classes c
    JOIN class_members m ON m.class_id=c.id
    WHERE c.created_by=$1 AND c.status='active'
      AND m.learner_id=$2 AND m.status='active'
      AND ($3::uuid IS NULL OR c.course_id=$3::uuid)
      AND ($4::uuid IS NULL OR c.organisation_id=$4::uuid)
    UNION ALL
    SELECT 1 FROM cohort_instructors ci
    JOIN enrolments e ON e.cohort_id=ci.cohort_id
    WHERE ci.user_id=$1 AND e.learner_id=$2 AND e.status='active'
      AND ($4::uuid IS NULL OR e.organisation_id=$4::uuid)
      AND ($3::uuid IS NULL OR EXISTS (
        SELECT 1 FROM cohort_courses cc WHERE cc.cohort_id=ci.cohort_id AND cc.course_id=$3::uuid
      ))
  `, [session.user_id, learnerId, courseId, organisationId]);
  if (!taught.rows.length) return false;
  // The person still has to hold a teaching role in that organisation.
  return session.memberships.some((membership) => ["instructor", "organisation_admin"].includes(membership.role));
}

// The lessons a class teaches: the published lessons of its course and the
// extra lessons the lecturer added. classAlias names the classes row.
export function classLessonIdsSql(classAlias) {
  return `
    SELECT x.lesson_id FROM class_lessons x WHERE x.class_id=${classAlias}.id
    UNION
    SELECT xl.id FROM lessons xl JOIN modules xm ON xm.id=xl.module_id
    WHERE xm.course_id=${classAlias}.course_id AND xl.status='published'`;
}
