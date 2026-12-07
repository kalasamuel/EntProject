import { canAssessLearner } from "../class-enrolment.js";
import {
  createSessionGuard,
  handleRouteError,
  httpError,
  isPlatformAdmin,
} from "./access.js";

const TEACHING_ROLES = ["instructor", "organisation_admin"];

function parseJson(value, fallback) {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

// Courses a learner is actively enrolled in, directly, through a cohort or
// through a programme. $1 is the learner.
const LEARNER_COURSES = `
  SELECT e.course_id FROM enrolments e
  WHERE e.learner_id=$1 AND e.status='active' AND e.course_id IS NOT NULL
  UNION
  SELECT cc.course_id FROM enrolments e JOIN cohort_courses cc ON cc.cohort_id=e.cohort_id
  WHERE e.learner_id=$1 AND e.status='active'
  UNION
  SELECT pc.course_id FROM enrolments e JOIN programme_courses pc ON pc.programme_id=e.programme_id
  WHERE e.learner_id=$1 AND e.status='active'`;

export function registerPracticalWorkRoutes(app, { db, auth }) {
  const requireSession = createSessionGuard(auth);
  const pool = db.pool;

  async function learnerSkills(learnerId) {
    const result = await pool.query(`
      SELECT lc.competency_id, lc.status, lc.level, lc.evidence_type, lc.evidence_json,
             lc.demonstrated_at, lc.updated_at, c.code, c.title, f.title AS framework_title
      FROM learner_competencies lc
      JOIN competencies c ON c.id=lc.competency_id
      JOIN competency_frameworks f ON f.id=c.framework_id
      WHERE lc.learner_id=$1
      ORDER BY c.code
    `, [learnerId]);
    return result.rows.map((row) => {
      const evidence = parseJson(row.evidence_json, {});
      return {
        competencyId: row.competency_id,
        code: row.code,
        title: row.title,
        frameworkTitle: row.framework_title,
        status: row.status,
        level: Number(row.level),
        evidenceType: row.evidence_type || "",
        note: typeof evidence.note === "string" ? evidence.note : "",
        demonstratedAt: row.demonstrated_at,
        updatedAt: row.updated_at,
      };
    });
  }

  app.get("/api/v1/learner/competencies/me", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      response.json({ competencies: await learnerSkills(session.user_id) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // A learner's skills, for their lecturers and organisation admins.
  app.get("/api/v1/learners/:learnerId/competencies", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      if (!await canAssessLearner(pool, session, request.params.learnerId)) {
        throw httpError(404, "Learner not found.");
      }
      response.json({ competencies: await learnerSkills(request.params.learnerId) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // The assessments of the courses a learner is enrolled in, with their best result.
  app.get("/api/v1/learner/assessments", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const assessments = await pool.query(`
        SELECT a.id, a.title, a.course_id, c.title AS course_title,
               COALESCE(av.pass_mark, a.pass_mark) AS pass_mark, av.id AS version_id
        FROM assessments a
        JOIN courses c ON c.id=a.course_id
        JOIN assessment_versions av ON av.id=(
          SELECT id FROM assessment_versions
          WHERE assessment_id=a.id AND status='published'
          ORDER BY version DESC LIMIT 1
        )
        WHERE a.status='published'
          AND a.course_id IN (${LEARNER_COURSES})
          AND (a.organisation_id IS NULL OR a.organisation_id IN (
            SELECT organisation_id FROM organisation_memberships WHERE user_id=$1 AND status='active'
          ))
        ORDER BY c.title, a.title
      `, [session.user_id]);
      const results = assessments.rows.length ? await pool.query(`
        SELECT av.assessment_id, ar.percentage, ar.passed, ar.review_status, aa.submitted_at
        FROM assessment_results ar
        JOIN assessment_attempts aa ON aa.id=ar.attempt_id
        JOIN assessment_versions av ON av.id=aa.assessment_version_id
        WHERE aa.learner_id=$1
          AND av.assessment_id IN (${assessments.rows.map((_row, index) => `$${index + 2}`).join(",")})
      `, [session.user_id, ...assessments.rows.map((row) => row.id)]) : { rows: [] };
      response.json({
        assessments: assessments.rows.map((row) => {
          const mine = results.rows.filter((result) => result.assessment_id === row.id);
          const best = mine.reduce((top, result) =>
            (!top || Number(result.percentage) > Number(top.percentage) ? result : top), null);
          return {
            id: row.id,
            title: row.title,
            courseId: row.course_id,
            courseTitle: row.course_title,
            passMark: Number(row.pass_mark),
            attempts: mine.length,
            passed: mine.some((result) => result.passed === true || result.passed === 1),
            waitingForMarking: mine.some((result) => result.review_status === "pending"),
            bestPercentage: best ? Number(best.percentage) : null,
          };
        }),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Every assessment with its question counts, so a platform admin can publish
  // the seeded drafts once they have checked them.
  app.get("/api/v1/admin/assessments", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      if (!isPlatformAdmin(session)) throw httpError(403, "Platform admin access is required.");
      const result = await pool.query(`
        SELECT a.id, a.title, a.status, c.title AS course_title, o.name AS organisation_name,
               (SELECT count(*) FROM questions q WHERE q.assessment_version_id=av.id) AS question_count,
               (SELECT count(*) FROM questions q
                WHERE q.assessment_version_id=av.id AND q.question_type='practical') AS practical_count
        FROM assessments a
        LEFT JOIN courses c ON c.id=a.course_id
        LEFT JOIN organisations o ON o.id=a.organisation_id
        LEFT JOIN assessment_versions av ON av.id=(
          SELECT id FROM assessment_versions WHERE assessment_id=a.id ORDER BY version DESC LIMIT 1
        )
        ORDER BY c.title, a.title
      `);
      response.json({
        assessments: result.rows.map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          courseTitle: row.course_title,
          organisationName: row.organisation_name,
          questionCount: Number(row.question_count),
          practicalCount: Number(row.practical_count),
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Competencies linked to a course's lessons, or every competency the user can see.
  app.get("/api/v1/competencies", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const courseId = typeof request.query.courseId === "string" && request.query.courseId
        ? request.query.courseId
        : null;
      const organisations = session.memberships.map((membership) => membership.organisation_id).filter(Boolean);
      const params = [courseId, ...organisations];
      const organisationFilter = organisations.length
        ? `OR f.organisation_id IN (${organisations.map((_id, index) => `$${index + 2}`).join(",")})`
        : "";
      const result = await pool.query(`
        SELECT DISTINCT c.id, c.code, c.title, c.description, f.title AS framework_title
        FROM competencies c
        JOIN competency_frameworks f ON f.id=c.framework_id
        WHERE (f.organisation_id IS NULL ${organisationFilter})
          AND ($1::uuid IS NULL OR c.id IN (
            SELECT lc.competency_id FROM lesson_competencies lc
            JOIN lessons l ON l.id=lc.lesson_id
            JOIN modules m ON m.id=l.module_id
            WHERE m.course_id=$1::uuid
          ))
        ORDER BY c.code
      `, params);
      response.json({
        competencies: result.rows.map((row) => ({
          id: row.id,
          code: row.code,
          title: row.title,
          description: row.description,
          frameworkTitle: row.framework_title,
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // Practical answers the signed-in lecturer or admin may mark: an admin sees
  // the learners of their organisations, a lecturer the students of their
  // active classes and cohorts on the assessment's course.
  app.get("/api/v1/practical-submissions", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const platformAdmin = isPlatformAdmin(session);
      const teaching = session.memberships.some((membership) => TEACHING_ROLES.includes(membership.role));
      if (!platformAdmin && !teaching) throw httpError(403, "Instructor access is required.");
      const status = request.query.status === "reviewed" ? "reviewed" : "submitted";
      const adminOrganisations = session.memberships
        .filter((membership) => membership.role === "organisation_admin")
        .map((membership) => membership.organisation_id);
      // Platform admins see every submission and pass only the status, since
      // Postgres refuses parameters the query does not use.
      const params = platformAdmin ? [status] : [status, session.user_id, ...adminOrganisations];
      const adminList = adminOrganisations.map((_id, index) => `$${index + 3}`).join(",");
      const scope = platformAdmin ? "" : `AND (
        ${adminOrganisations.length ? `(
          EXISTS (
            SELECT 1 FROM organisation_memberships om
            WHERE om.user_id=aa.learner_id AND om.status='active' AND om.organisation_id IN (${adminList})
          )
          AND (a.organisation_id IS NULL OR a.organisation_id IN (${adminList}))
        ) OR` : ""}
        EXISTS (
          SELECT 1 FROM classes cl
          JOIN class_members cm ON cm.class_id=cl.id
          WHERE cl.created_by=$2 AND cl.status='active' AND cl.course_id=a.course_id
            AND cm.learner_id=aa.learner_id AND cm.status='active'
            AND (a.organisation_id IS NULL OR cl.organisation_id=a.organisation_id)
        )
        OR EXISTS (
          SELECT 1 FROM cohort_instructors ci
          JOIN cohort_courses cc ON cc.cohort_id=ci.cohort_id AND cc.course_id=a.course_id
          JOIN enrolments e ON e.cohort_id=ci.cohort_id
          WHERE ci.user_id=$2 AND e.learner_id=aa.learner_id AND e.status='active'
        )
      )`;
      const submissions = await pool.query(`
        SELECT ps.id, ps.status, ps.submission_json, ps.learner_comment, ps.submitted_at,
               aa.id AS attempt_id, aa.assessment_version_id,
               u.id AS learner_id, u.display_name AS learner_name, u.email AS learner_email,
               a.id AS assessment_id, a.title AS assessment_title,
               c.id AS course_id, c.title AS course_title
        FROM practical_submissions ps
        JOIN assessment_attempts aa ON aa.id=ps.attempt_id
        JOIN users u ON u.id=aa.learner_id
        JOIN assessment_versions av ON av.id=aa.assessment_version_id
        JOIN assessments a ON a.id=av.assessment_id
        LEFT JOIN courses c ON c.id=a.course_id
        WHERE ps.status=$1 ${scope}
        ORDER BY ps.submitted_at ${status === "submitted" ? "ASC" : "DESC"}
        LIMIT 200
      `, params);
      const ids = submissions.rows.map((row) => row.id);
      const versionIds = [...new Set(submissions.rows.map((row) => row.assessment_version_id))];
      const [reviews, questions] = ids.length ? await Promise.all([
        pool.query(`
          SELECT pr.submission_id, pr.score, pr.competence_outcome, pr.comments, pr.reviewed_at,
                 u.display_name AS reviewer_name
          FROM practical_reviews pr
          LEFT JOIN users u ON u.id=pr.reviewer_id
          WHERE pr.submission_id IN (${ids.map((_id, index) => `$${index + 1}`).join(",")})
          ORDER BY pr.reviewed_at DESC
        `, ids),
        pool.query(`
          SELECT id, assessment_version_id, prompt FROM questions
          WHERE question_type='practical'
            AND assessment_version_id IN (${versionIds.map((_id, index) => `$${index + 1}`).join(",")})
          ORDER BY position
        `, versionIds),
      ]) : [{ rows: [] }, { rows: [] }];
      response.json({
        submissions: submissions.rows.map((row) => {
          const answer = parseJson(row.submission_json, {});
          const question = questions.rows.find((item) =>
            (answer.questionId ? item.id === answer.questionId : item.assessment_version_id === row.assessment_version_id));
          const review = reviews.rows.find((item) => item.submission_id === row.id);
          return {
            id: row.id,
            status: row.status,
            submittedAt: row.submitted_at,
            answer: {
              text: typeof answer.text === "string" ? answer.text : "",
              link: typeof answer.link === "string" ? answer.link : "",
            },
            learnerComment: row.learner_comment || "",
            learner: { id: row.learner_id, name: row.learner_name, email: row.learner_email },
            assessment: { id: row.assessment_id, title: row.assessment_title },
            course: { id: row.course_id, title: row.course_title },
            question: question ? { id: question.id, prompt: question.prompt } : null,
            review: review ? {
              score: Number(review.score),
              outcome: review.competence_outcome,
              comments: review.comments || "",
              reviewedAt: review.reviewed_at,
              reviewerName: review.reviewer_name,
            } : null,
          };
        }),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
