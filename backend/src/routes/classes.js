import {
  cleanText,
  createSessionGuard,
  handleRouteError,
  hasOrgRole,
  httpError,
  isPlatformAdmin,
  writeAudit,
} from "./access.js";
import {
  classCourseOptions,
  classLessonsCourseId,
  enrolClassMember,
  enrolClassMembers,
  releaseClassEnrolment,
} from "../class-enrolment.js";

const TEACHING_ROLES = ["instructor", "organisation_admin"];
const MAX_STUDENTS_PER_REQUEST = 100;

function mapClass(row) {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    title: row.title,
    description: row.description,
    status: row.status,
    courseId: row.course_id || null,
    courseTitle: row.course_title || null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    studentCount: Number(row.student_count || 0),
    invitedCount: Number(row.invited_count || 0),
    lessonCount: Number(row.lesson_count || 0),
  };
}

const CLASS_SUMMARY = `
  SELECT c.*,
    (SELECT count(*) FROM class_members m WHERE m.class_id=c.id AND m.status='active') AS student_count,
    (SELECT count(*) FROM class_members m WHERE m.class_id=c.id AND m.status='invited') AS invited_count,
    (SELECT count(*) FROM class_lessons l WHERE l.class_id=c.id)
      + (SELECT count(*) FROM lessons cl JOIN modules cm ON cm.id=cl.module_id
         WHERE cm.course_id=c.course_id AND cl.status='published'
           AND NOT EXISTS (SELECT 1 FROM class_lessons x WHERE x.class_id=c.id AND x.lesson_id=cl.id)) AS lesson_count,
    (SELECT co.title FROM courses co WHERE co.id=c.course_id) AS course_title
  FROM classes c
`;

function parseEmails(body) {
  const raw = Array.isArray(body?.emails) ? body.emails : [body?.email];
  return [...new Set(raw
    .flatMap((value) => (typeof value === "string" ? value.split(/[\s,;]+/) : []))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean))];
}

// Learners invited to a class join it, and its course, when they accept their
// organisation invitation.
export async function classInvitationAcceptHook(client, invitation, userId) {
  if (invitation.role !== "learner") return;
  const joined = await client.query(`
    SELECT c.* FROM classes c
    JOIN class_members m ON m.class_id=c.id
    WHERE m.email=$1 AND m.status='invited' AND c.organisation_id=$2
  `, [invitation.email, invitation.organisation_id]);
  await client.query(`
    UPDATE class_members SET learner_id=$2, status='active', joined_at=now()
    WHERE email=$1 AND status='invited'
      AND class_id IN (SELECT id FROM classes WHERE organisation_id=$3)
  `, [invitation.email, userId, invitation.organisation_id]);
  for (const classRow of joined.rows) {
    if (classRow.status === "active") await enrolClassMember(client, classRow, userId);
  }
}

function mapLesson(lesson, extra) {
  return {
    id: lesson.id,
    title: lesson.title,
    status: lesson.status,
    editorialStatus: lesson.editorial_status,
    published: Boolean(lesson.published_lesson_version_id),
    moduleTitle: lesson.module_title || null,
    hidden: Boolean(Number(lesson.hidden || 0)),
    opensAt: lesson.opens_at || null,
    assignedAt: lesson.assigned_at || null,
    extra,
  };
}

export function registerClassRoutes(app, {
  db,
  auth,
  plans,
  invitations,
  notifications,
  quizAttempts,
}) {
  const requireSession = createSessionGuard(auth);
  const pool = db.pool;

  function teachingOrganisations(session) {
    return [...new Set(session.memberships
      .filter((membership) => TEACHING_ROLES.includes(membership.role))
      .map((membership) => membership.organisation_id))];
  }

  // Instructors manage the classes they created; organisation admins manage all of them.
  function canManageClass(session, row) {
    return isPlatformAdmin(session)
      || hasOrgRole(session, row.organisation_id, ["organisation_admin"])
      || (hasOrgRole(session, row.organisation_id, ["instructor"]) && row.created_by === session.user_id);
  }

  async function loadClass(session, classId, { writable = false } = {}) {
    const result = await pool.query(`${CLASS_SUMMARY} WHERE c.id=$1`, [classId]);
    const row = result.rows[0];
    if (!row || !canManageClass(session, row)) throw httpError(404, "Class not found.", "CLASS_NOT_FOUND");
    if (writable && row.status !== "active") {
      throw httpError(409, "This class is archived. Restore it before changing it.", "CLASS_ARCHIVED");
    }
    return row;
  }

  async function classDetail(row) {
    const [students, extras, courseLessons] = await Promise.all([
      pool.query(`
        SELECT m.id, m.email, m.status, m.joined_at, m.created_at, u.display_name, u.id AS user_id
        FROM class_members m
        LEFT JOIN users u ON u.id=m.learner_id
        WHERE m.class_id=$1 AND m.status <> 'removed'
        ORDER BY m.status, m.email
      `, [row.id]),
      pool.query(`
        SELECT l.id, l.title, l.status, l.editorial_status, l.published_lesson_version_id, cl.assigned_at,
               m.title AS module_title
        FROM class_lessons cl
        JOIN lessons l ON l.id=cl.lesson_id
        LEFT JOIN modules m ON m.id=l.module_id
        WHERE cl.class_id=$1 AND ($2::uuid IS NULL OR m.course_id IS NULL OR m.course_id<>$2::uuid)
        ORDER BY cl.assigned_at
      `, [row.id, row.course_id || null]),
      row.course_id
        ? pool.query(`
          SELECT l.id, l.title, l.status, l.editorial_status, l.published_lesson_version_id,
                 m.title AS module_title, s.hidden, s.opens_at
          FROM lessons l
          JOIN modules m ON m.id=l.module_id
          LEFT JOIN class_lesson_settings s ON s.class_id=$1 AND s.lesson_id=l.id
          WHERE m.course_id=$2 AND l.status='published'
          ORDER BY m.position, l.position, l.created_at
        `, [row.id, row.course_id])
        : { rows: [] },
    ]);
    const course = courseLessons.rows.map((lesson) => mapLesson(lesson, false));
    const extraLessons = extras.rows.map((lesson) => mapLesson(lesson, true));
    return {
      ...mapClass(row),
      course: row.course_id ? { id: row.course_id, title: row.course_title } : null,
      uploadCourseId: await classLessonsCourseId(pool, row.organisation_id),
      courseLessons: course,
      extraLessons,
      lessons: [...course, ...extraLessons],
      students: students.rows.map((student) => ({
        id: student.id,
        userId: student.user_id,
        email: student.email,
        name: student.display_name,
        status: student.status,
        joinedAt: student.joined_at,
        addedAt: student.created_at,
      })),
    };
  }

  async function courseFor(organisationId, courseId) {
    const options = await classCourseOptions(pool, organisationId);
    const course = options.find((option) => option.id === courseId);
    if (!course) throw httpError(400, "Choose a course for this class.", "INVALID_COURSE");
    return course;
  }

  app.get("/api/v1/classes", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const organisations = teachingOrganisations(session);
      const requested = typeof request.query.organisationId === "string" ? request.query.organisationId : null;
      const scope = requested ? organisations.filter((id) => id === requested) : organisations;
      if (!scope.length) {
        response.json({ classes: [] });
        return;
      }
      const result = await pool.query(`
        ${CLASS_SUMMARY}
        WHERE c.organisation_id IN (${scope.map((_id, index) => `$${index + 1}`).join(",")})
        ORDER BY c.status, c.created_at DESC
      `, scope);
      const includeArchived = request.query.includeArchived === "true";
      response.json({
        classes: result.rows
          .filter((row) => canManageClass(session, row))
          .filter((row) => includeArchived || row.status === "active")
          .map(mapClass),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/classes/course-options", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const organisations = teachingOrganisations(session);
      const requested = typeof request.query.organisationId === "string" ? request.query.organisationId : null;
      const organisationId = requested || (organisations.length === 1 ? organisations[0] : null);
      if (!organisationId || !organisations.includes(organisationId)) {
        throw httpError(403, "Instructor access to the organisation is required.");
      }
      response.json({ courses: await classCourseOptions(pool, organisationId) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/v1/classes", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const organisations = teachingOrganisations(session);
      const organisationId = request.body?.organisationId || (organisations.length === 1 ? organisations[0] : null);
      if (!organisationId || !organisations.includes(organisationId)) {
        throw httpError(403, "Instructor access to the organisation is required.");
      }
      const title = cleanText(request.body?.title, 120);
      if (title.length < 2) throw httpError(400, "Class name must contain at least 2 characters.", "INVALID_TITLE");
      const description = cleanText(request.body?.description, 2000);
      const course = await courseFor(organisationId, request.body?.courseId);
      await plans.assertCapacity(organisationId, "classes", 1);
      const created = await pool.query(`
        INSERT INTO classes (organisation_id, title, description, created_by, course_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
      `, [organisationId, title, description, session.user_id, course.id]);
      await writeAudit(pool, {
        organisationId,
        actorId: session.user_id,
        action: "class.created",
        resourceType: "class",
        resourceId: created.rows[0].id,
      });
      const row = await loadClass(session, created.rows[0].id);
      response.status(201).json({ class: await classDetail(row) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/classes/:classId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      response.json({ class: await classDetail(await loadClass(session, request.params.classId)) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.patch("/api/v1/classes/:classId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId);
      const body = request.body || {};
      const title = body.title === undefined ? row.title : cleanText(body.title, 120);
      if (title.length < 2) throw httpError(400, "Class name must contain at least 2 characters.", "INVALID_TITLE");
      const description = body.description === undefined ? row.description : cleanText(body.description, 2000);
      const status = body.status === undefined ? row.status : body.status;
      if (!["active", "archived"].includes(status)) throw httpError(400, "Invalid class status.", "INVALID_STATUS");
      if (status === "active" && row.status !== "active") {
        await plans.assertCapacity(row.organisation_id, "classes", 1);
      }
      let courseId = row.course_id;
      if (body.courseId !== undefined && body.courseId !== row.course_id) {
        if (row.course_id) {
          throw httpError(409, "A class keeps its course. Create a new class for another course.", "COURSE_LOCKED");
        }
        courseId = (await courseFor(row.organisation_id, body.courseId)).id;
      }
      await pool.query(
        "UPDATE classes SET title=$2, description=$3, status=$4, course_id=$5, updated_at=now() WHERE id=$1",
        [row.id, title, description, status, courseId],
      );
      if (status === "active" && courseId) {
        await enrolClassMembers(pool, { ...row, course_id: courseId });
      }
      response.json({ class: await classDetail(await loadClass(session, row.id)) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Known learners join straight away; anyone else gets an organisation invitation
  // and joins the class when they accept it.
  app.post("/api/v1/classes/:classId/students", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId, { writable: true });
      const emails = parseEmails(request.body);
      if (!emails.length) throw httpError(400, "Enter at least one email address.", "INVALID_EMAIL");
      if (emails.length > MAX_STUDENTS_PER_REQUEST) {
        throw httpError(400, `Add at most ${MAX_STUDENTS_PER_REQUEST} students at a time.`, "TOO_MANY_STUDENTS");
      }

      const results = [];
      for (const address of emails) {
        try {
          results.push(await addStudent(session, row, address));
        } catch (error) {
          if (!error.status || error.status >= 500) throw error;
          results.push({ email: address, error: error.message, code: error.code });
        }
      }
      response.status(results.some((result) => !result.error) ? 201 : 400).json({ results });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  async function addStudent(session, row, address) {
    const membership = await pool.query(`
      SELECT u.id AS user_id, r.name AS role
      FROM organisation_memberships om
      JOIN users u ON u.id=om.user_id
      JOIN roles r ON r.id=om.role_id
      WHERE om.organisation_id=$1 AND u.email=$2 AND om.status='active'
    `, [row.organisation_id, address]);
    const existing = membership.rows[0];
    if (existing && existing.role !== "learner") {
      throw httpError(409, `${address} is already a ${existing.role.replace("_", " ")} in this organisation.`, "ROLE_CONFLICT");
    }

    if (existing) {
      await upsertMember(row.id, address, { learnerId: existing.user_id, status: "active", addedBy: session.user_id });
      await enrolClassMember(pool, row, existing.user_id);
      await notifications?.notifyUser({
        userId: existing.user_id,
        organisationId: row.organisation_id,
        title: "Class enrolment confirmed",
        body: `You have joined ${row.title}.`,
        eventType: "enrolment_created",
        destination: "/pages/learner/my-learning.html",
        dedupeKey: `class-enrolment:${row.id}:${existing.user_id}`,
      });
      return { email: address, status: "active" };
    }

    const pending = await pool.query(`
      SELECT r.name AS role FROM organisation_invitations i
      JOIN roles r ON r.id=i.role_id
      WHERE i.organisation_id=$1 AND i.email=$2
        AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    `, [row.organisation_id, address]);
    if (pending.rows[0] && pending.rows[0].role !== "learner") {
      throw httpError(409, `${address} has a pending ${pending.rows[0].role} invitation.`, "ROLE_CONFLICT");
    }
    const invitation = await invitations.createInvitation({
      organisationId: row.organisation_id,
      email: address,
      role: "learner",
      invitedBy: session.user_id,
    });
    await upsertMember(row.id, address, {
      invitationId: invitation.invitation.id,
      status: "invited",
      addedBy: session.user_id,
    });
    const delivery = await invitation.send();
    await notifications?.notifyAddress({
      email: address,
      organisationId: row.organisation_id,
      title: "Class invitation",
      body: `You have been invited to join ${row.title} as a learner.`,
      eventType: "class_invitation",
      destination: invitation.inviteUrl,
      dedupeKey: `class-invitation:${row.id}:${invitation.invitation.id}:${invitation.invitation.expiresAt}`,
      channels: ["in_app"],
    });
    return { email: address, status: "invited", inviteUrl: invitation.inviteUrl, delivery };
  }

  function upsertMember(classId, email, { learnerId = null, invitationId = null, status, addedBy }) {
    return pool.query(`
      INSERT INTO class_members (class_id, email, learner_id, invitation_id, status, added_by, joined_at)
      VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $5='active' THEN now() ELSE NULL END)
      ON CONFLICT (class_id, email) DO UPDATE SET
        learner_id=COALESCE(EXCLUDED.learner_id, class_members.learner_id),
        invitation_id=COALESCE(EXCLUDED.invitation_id, class_members.invitation_id),
        status=EXCLUDED.status,
        added_by=EXCLUDED.added_by,
        joined_at=EXCLUDED.joined_at
    `, [classId, email, learnerId, invitationId, status, addedBy]);
  }

  app.delete("/api/v1/classes/:classId/students/:memberId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId);
      const member = await pool.query(
        "SELECT learner_id FROM class_members WHERE id=$1 AND class_id=$2 AND status<>'removed'",
        [request.params.memberId, row.id],
      );
      if (!member.rows.length) throw httpError(404, "Student not found in this class.", "STUDENT_NOT_FOUND");
      await pool.query("UPDATE class_members SET status='removed' WHERE id=$1", [request.params.memberId]);
      await releaseClassEnrolment(pool, row, member.rows[0].learner_id);
      response.status(204).end();
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Best quiz score per student for every lesson assigned to the class.
  app.get("/api/v1/classes/:classId/results", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const detail = await classDetail(await loadClass(session, request.params.classId));
      const students = detail.students.filter((student) => student.status === "active");
      const scores = await quizAttempts.bestScores(
        detail.lessons.map((lesson) => lesson.id),
        students.map((student) => student.userId),
      );
      const byKey = new Map(scores.map((score) => [`${score.learnerId}:${score.lessonId}`, score]));
      response.json({
        class: { id: detail.id, title: detail.title, courseId: detail.course?.id || null },
        lessons: detail.lessons.map(({ id, title, published }) => ({ id, title, published })),
        students: students.map((student) => ({
          id: student.userId,
          name: student.name,
          email: student.email,
          scores: Object.fromEntries(detail.lessons.map((lesson) => {
            const score = byKey.get(`${student.userId}:${lesson.id}`);
            return [lesson.id, score
              ? { bestPercentage: score.bestPercentage, attempts: score.attempts, lastAttemptAt: score.lastAttemptAt }
              : null];
          })),
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // One student's best score on each lesson assigned to the class.
  app.get("/api/v1/classes/:classId/students/:learnerId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const detail = await classDetail(await loadClass(session, request.params.classId));
      const student = detail.students.find((member) => member.userId === request.params.learnerId);
      if (!student) throw httpError(404, "Student not found in this class.", "STUDENT_NOT_FOUND");
      const scores = await quizAttempts.bestScores(detail.lessons.map((lesson) => lesson.id), [student.userId]);
      const byLesson = new Map(scores.map((score) => [score.lessonId, score]));
      const lessons = detail.lessons.map((lesson) => {
        const score = byLesson.get(lesson.id);
        return {
          id: lesson.id,
          title: lesson.title,
          bestPercentage: score ? score.bestPercentage : null,
          attempts: score ? score.attempts : 0,
          lastAttemptAt: score ? score.lastAttemptAt : null,
        };
      });
      const attempted = lessons.filter((lesson) => lesson.bestPercentage !== null);
      response.json({
        class: { id: detail.id, title: detail.title, courseId: detail.course?.id || null },
        student: {
          id: student.userId,
          name: student.name,
          email: student.email,
          status: student.status,
          joinedAt: student.joinedAt,
        },
        lessons,
        averagePercentage: attempted.length
          ? Math.round(attempted.reduce((total, lesson) => total + lesson.bestPercentage, 0) / attempted.length)
          : null,
        lessonsAttempted: attempted.length,
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.put("/api/v1/classes/:classId/lessons/:lessonId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId, { writable: true });
      // The organisation's own lessons, or published lessons from the platform library.
      const lesson = await pool.query(`
        SELECT l.id, m.course_id FROM lessons l
        LEFT JOIN modules m ON m.id=l.module_id
        LEFT JOIN courses c ON c.id=m.course_id
        WHERE l.id=$1 AND (
          l.organisation_id=$2
          OR (c.ownership_type='platform' AND l.status='published' AND l.published_lesson_version_id IS NOT NULL)
        )
      `, [request.params.lessonId, row.organisation_id]);
      if (!lesson.rows.length) throw httpError(404, "Lesson not found in this organisation or the platform library.", "LESSON_NOT_FOUND");
      // A class teaches its own course. Lecturer uploads in the Class lessons
      // course can be added as extra lessons for this class only.
      if (row.course_id && lesson.rows[0].course_id !== row.course_id
          && lesson.rows[0].course_id !== await classLessonsCourseId(pool, row.organisation_id)) {
        throw httpError(409, "This lesson is from another course.", "LESSON_OTHER_COURSE");
      }
      const assignment = await pool.query(`
        INSERT INTO class_lessons (class_id, lesson_id, assigned_by) VALUES ($1, $2, $3)
        ON CONFLICT (class_id, lesson_id) DO NOTHING
        RETURNING assigned_at
      `, [row.id, request.params.lessonId, session.user_id]);
      if (assignment.rows.length) {
        const [lesson, learners] = await Promise.all([
          pool.query("SELECT title FROM lessons WHERE id=$1", [request.params.lessonId]),
          pool.query(
            "SELECT learner_id FROM class_members WHERE class_id=$1 AND status='active' AND learner_id IS NOT NULL",
            [row.id],
          ),
        ]);
        for (const learner of learners.rows) {
          await notifications?.notifyUser({
            userId: learner.learner_id,
            organisationId: row.organisation_id,
            title: "Lesson assigned",
            body: `${lesson.rows[0]?.title || "A lesson"} has been assigned to ${row.title}.`,
            eventType: "course_assigned",
            destination: `/pages/learner/lesson.html?id=${encodeURIComponent(request.params.lessonId)}`,
            dedupeKey: `class-lesson-assigned:${row.id}:${request.params.lessonId}:${assignment.rows[0].assigned_at}`,
          });
        }
      }
      response.json({ class: await classDetail(await loadClass(session, row.id)) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Hide a course lesson from the class, or open it on a date.
  app.patch("/api/v1/classes/:classId/lessons/:lessonId/settings", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId, { writable: true });
      const inCourse = await pool.query(`
        SELECT 1 FROM lessons l JOIN modules m ON m.id=l.module_id
        WHERE l.id=$1 AND m.course_id=$2
      `, [request.params.lessonId, row.course_id || null]);
      if (!inCourse.rows.length) throw httpError(404, "Lesson not found in this class's course.", "LESSON_NOT_FOUND");
      const body = request.body || {};
      const hidden = Boolean(body.hidden);
      let opensAt = null;
      if (body.opensAt) {
        const date = new Date(body.opensAt);
        if (Number.isNaN(date.getTime())) throw httpError(400, "Enter a valid opening date.", "INVALID_DATE");
        opensAt = date.toISOString();
      }
      await pool.query(`
        INSERT INTO class_lesson_settings (class_id, lesson_id, hidden, opens_at, updated_at)
        VALUES ($1, $2, $3, $4, now())
        ON CONFLICT (class_id, lesson_id) DO UPDATE SET
          hidden=EXCLUDED.hidden, opens_at=EXCLUDED.opens_at, updated_at=now()
      `, [row.id, request.params.lessonId, hidden, opensAt]);
      response.json({ class: await classDetail(await loadClass(session, row.id)) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.delete("/api/v1/classes/:classId/lessons/:lessonId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const row = await loadClass(session, request.params.classId);
      await pool.query("DELETE FROM class_lessons WHERE class_id=$1 AND lesson_id=$2", [row.id, request.params.lessonId]);
      response.json({ class: await classDetail(await loadClass(session, row.id)) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
