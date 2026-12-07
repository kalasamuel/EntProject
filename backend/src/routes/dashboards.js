import { canManageOrganisation, createSessionGuard, handleRouteError, httpError, isPlatformAdmin } from "./access.js";
import { isWaitingForReview } from "./lesson-review.js";

const ROLES = ["learner", "instructor", "organisation_admin", "platform_admin"];

function placeholders(values, offset = 0) {
  return values.map((_value, index) => `$${offset + index + 1}`).join(",");
}

function mapCertificate(row) {
  return {
    id: row.id,
    certificateNumber: row.certificate_number || null,
    verificationCode: row.verification_code,
    learnerName: row.learner_name || null,
    learnerEmail: row.learner_email || null,
    courseTitle: row.course_title || null,
    programmeTitle: row.programme_title || null,
    organisationName: row.organisation_name || null,
    status: row.status,
    issuedAt: row.issued_at,
  };
}

const CERTIFICATE_LIST = `
  SELECT ci.id, ci.certificate_number, ci.verification_code, ci.status, ci.issued_at,
         u.display_name AS learner_name, u.email AS learner_email,
         c.title AS course_title, p.title AS programme_title, o.name AS organisation_name
  FROM certificate_issuances ci
  JOIN users u ON u.id=ci.learner_id
  LEFT JOIN courses c ON c.id=ci.course_id
  LEFT JOIN programmes p ON p.id=ci.programme_id
  LEFT JOIN organisations o ON o.id=ci.organisation_id
`;

// Read-only figures for the platform admin and organisation dashboards.
export function registerDashboardRoutes(app, { db, auth }) {
  const requireSession = createSessionGuard(auth);
  const pool = db.pool;

  async function requirePlatformAdmin(request, response) {
    const session = await requireSession(request, response);
    if (session && !isPlatformAdmin(session)) {
      throw httpError(403, "Platform admin access is required.", "FORBIDDEN");
    }
    return session;
  }

  function pageParams(query) {
    const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 50, 1), 200);
    const offset = Math.max(Number.parseInt(query.offset, 10) || 0, 0);
    return { limit, offset };
  }

  app.get("/api/v1/admin/summary", async (request, response, next) => {
    try {
      if (!(await requirePlatformAdmin(request, response))) return;
      const [organisations, users, roles, platformAdmins, content, certificates, lessons] = await Promise.all([
        pool.query("SELECT count(*) AS total FROM organisations"),
        pool.query("SELECT count(*) AS total FROM users WHERE deleted_at IS NULL"),
        pool.query(`
          SELECT r.name AS role, count(DISTINCT om.user_id) AS total
          FROM organisation_memberships om
          JOIN roles r ON r.id=om.role_id
          WHERE om.status='active'
          GROUP BY r.name
        `),
        pool.query("SELECT count(*) AS total FROM platform_administrators"),
        pool.query(`
          SELECT
            (SELECT count(*) FROM courses WHERE ownership_type='platform') AS courses,
            (SELECT count(*) FROM courses WHERE ownership_type='platform' AND status='published') AS published_courses,
            (SELECT count(*) FROM modules m JOIN courses c ON c.id=m.course_id WHERE c.ownership_type='platform') AS modules
        `),
        pool.query("SELECT count(*) AS total FROM certificate_issuances WHERE status='valid'"),
        db.listLessons({ platformOnly: true }),
      ]);
      const byRole = Object.fromEntries(ROLES.map((role) => [role, 0]));
      for (const row of roles.rows) byRole[row.role] = Number(row.total);
      byRole.platform_admin += Number(platformAdmins.rows[0].total);
      const counts = content.rows[0];
      response.json({
        organisations: Number(organisations.rows[0].total),
        users: Number(users.rows[0].total),
        usersByRole: byRole,
        courses: Number(counts.courses),
        publishedCourses: Number(counts.published_courses),
        modules: Number(counts.modules),
        lessons: lessons.length,
        publishedLessons: lessons.filter((lesson) => lesson.status === "published").length,
        lessonsWaitingForReview: lessons.filter(isWaitingForReview).length,
        certificates: Number(certificates.rows[0].total),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/admin/organisations", async (request, response, next) => {
    try {
      if (!(await requirePlatformAdmin(request, response))) return;
      const result = await pool.query(`
        SELECT o.id, o.name, o.organisation_type, o.status, o.created_at,
          (SELECT count(*) FROM organisation_memberships om JOIN roles r ON r.id=om.role_id
            WHERE om.organisation_id=o.id AND om.status='active' AND r.name='learner') AS learner_count,
          (SELECT count(*) FROM organisation_memberships om JOIN roles r ON r.id=om.role_id
            WHERE om.organisation_id=o.id AND om.status='active' AND r.name='instructor') AS instructor_count,
          (SELECT count(*) FROM programmes p WHERE p.organisation_id=o.id) AS programme_count,
          (SELECT count(*) FROM classes c WHERE c.organisation_id=o.id AND c.status='active') AS class_count,
          pl.name AS plan_name
        FROM organisations o
        LEFT JOIN organisation_subscriptions s ON s.organisation_id=o.id
        LEFT JOIN plans pl ON pl.id=s.plan_id
        ORDER BY o.created_at DESC, o.name
      `);
      response.json({
        organisations: result.rows.map((row) => ({
          id: row.id,
          name: row.name,
          type: row.organisation_type,
          status: row.status,
          createdAt: row.created_at,
          learnerCount: Number(row.learner_count),
          instructorCount: Number(row.instructor_count),
          programmeCount: Number(row.programme_count),
          classCount: Number(row.class_count),
          planName: row.plan_name || null,
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/admin/users", async (request, response, next) => {
    try {
      if (!(await requirePlatformAdmin(request, response))) return;
      const { limit, offset } = pageParams(request.query);
      const role = typeof request.query.role === "string" ? request.query.role : "";
      if (role && !ROLES.includes(role)) throw httpError(400, "Unknown role.", "INVALID_ROLE");
      const roleFilter = !role ? "" : role === "platform_admin"
        ? `AND (EXISTS (SELECT 1 FROM platform_administrators pa WHERE pa.user_id=u.id)
            OR EXISTS (SELECT 1 FROM organisation_memberships om JOIN roles r ON r.id=om.role_id
              WHERE om.user_id=u.id AND om.status='active' AND r.name='platform_admin'))`
        : `AND EXISTS (SELECT 1 FROM organisation_memberships om JOIN roles r ON r.id=om.role_id
            WHERE om.user_id=u.id AND om.status='active' AND r.name=$3)`;
      const params = role && role !== "platform_admin" ? [limit, offset, role] : [limit, offset];
      const [users, total] = await Promise.all([
        pool.query(`
          SELECT u.id, u.display_name, u.email, u.status, u.created_at,
            EXISTS (SELECT 1 FROM platform_administrators pa WHERE pa.user_id=u.id) AS platform_admin
          FROM users u
          WHERE u.deleted_at IS NULL ${roleFilter}
          ORDER BY u.created_at DESC, u.email
          LIMIT $1 OFFSET $2
        `, params),
        pool.query(`
          SELECT count(*) AS total FROM users u
          WHERE u.deleted_at IS NULL ${roleFilter.replace("$3", "$1")}
        `, params.slice(2)),
      ]);
      const ids = users.rows.map((row) => row.id);
      const memberships = ids.length
        ? await pool.query(`
            SELECT om.user_id, r.name AS role, o.name AS organisation_name
            FROM organisation_memberships om
            JOIN roles r ON r.id=om.role_id
            JOIN organisations o ON o.id=om.organisation_id
            WHERE om.status='active' AND om.user_id IN (${placeholders(ids)})
            ORDER BY o.name
          `, ids)
        : { rows: [] };
      response.json({
        total: Number(total.rows[0].total),
        users: users.rows.map((row) => {
          const own = memberships.rows
            .filter((membership) => membership.user_id === row.id)
            .map((membership) => ({ organisationName: membership.organisation_name, role: membership.role }));
          if (row.platform_admin === true || Number(row.platform_admin) === 1) {
            own.unshift({ organisationName: null, role: "platform_admin" });
          }
          return {
            id: row.id,
            name: row.display_name,
            email: row.email,
            status: row.status,
            createdAt: row.created_at,
            memberships: own,
          };
        }),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/admin/certificates", async (request, response, next) => {
    try {
      if (!(await requirePlatformAdmin(request, response))) return;
      const { limit, offset } = pageParams(request.query);
      const result = await pool.query(`${CERTIFICATE_LIST} ORDER BY ci.issued_at DESC LIMIT $1 OFFSET $2`, [limit, offset]);
      response.json({ certificates: result.rows.map(mapCertificate) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/organisations/:organisationId/certificates", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      if (!canManageOrganisation(session, request.params.organisationId)) {
        throw httpError(403, "Organisation admin access is required.", "FORBIDDEN");
      }
      const result = await pool.query(
        `${CERTIFICATE_LIST} WHERE ci.organisation_id=$1 ORDER BY ci.issued_at DESC`,
        [request.params.organisationId],
      );
      response.json({ certificates: result.rows.map(mapCertificate) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
