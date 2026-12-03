import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import { validateLessonContent } from "./lesson-content.js";

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".webm"]);
function hasSupportedVideoSignature(filePath) {
  const bytes = fs.readFileSync(filePath).subarray(0, 64);
  if (bytes.length < 4) return false;
  if (bytes.subarray(0, 4).toString("hex") === "1a45dfa3") return true;
  if (bytes.length < 12) return false;
  const mp4OrMov = bytes.subarray(4, 8).toString("ascii") === "ftyp";
  return mp4OrMov;
}

function safeLesson(lesson) {
  const publicFields = { ...lesson, courseId: lesson.course_id };
  delete publicFields.video_path;
  delete publicFields.course_id;
  return publicFields;
}

function bearerTokenMatches(header, expected) {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return false;
  }
  const supplied = Buffer.from(header.slice(7));
  const actual = Buffer.from(expected);
  return supplied.length === actual.length && crypto.timingSafeEqual(supplied, actual);
}

function hashForInvite(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function cleanText(value, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= maxLength ? text : null;
}

function validateMetadata(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const courseId = typeof body.courseId === "string" ? body.courseId.trim() : "";
  const moduleId = typeof body.moduleId === "string" ? body.moduleId.trim() : "";

  if (!title || title.length > 200) {
    return { error: "Title is required and must be 200 characters or fewer." };
  }
  if (description.length > 2000 || courseId.length > 200 || moduleId.length > 200) {
    return { error: "Description or course ID exceeds its allowed length." };
  }
  return { title, description, courseId, moduleId };
}

function uploadMiddleware(config) {
  const storage = multer.diskStorage({
    destination(_request, _file, callback) {
      callback(null, config.uploadsDir);
    },
    filename(_request, file, callback) {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${crypto.randomUUID()}${extension}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: config.maxVideoBytes, files: 1 },
    fileFilter(_request, file, callback) {
      const extension = path.extname(file.originalname).toLowerCase();
      if (!VIDEO_EXTENSIONS.has(extension) || !file.mimetype.startsWith("video/")) {
        callback(new Error("Upload an MP4, MOV, or WebM video."));
        return;
      }
      callback(null, true);
    },
  }).single("video");
}

export function createApp({ config, db, queue, auth }) {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const app = express();
  const parseUpload = uploadMiddleware(config);
  const requireSession = async (request, response) => {
    if (!auth) {
      response.status(401).json({ error: "PostgreSQL authentication is required." });
      return null;
    }
    if (!auth.csrfSafe(request) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      response.status(403).json({ error: "CSRF validation failed." });
      return null;
    }
    const session = await auth.requireMembership(request);
    if (!session) {
      response.status(401).json({ error: "Authentication is required." });
      return null;
    }
    return session;
  };
  const canManageOrg = (session, organisationId) =>
    session.memberships.some((membership) =>
      membership.organisation_id === organisationId
      && ["organisation_admin", "platform_admin"].includes(membership.role),
    );

  app.disable("x-powered-by");
  app.use((request, response, next) => {
    response.setHeader("Access-Control-Allow-Origin", config.frontendOrigin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    if (request.method === "OPTIONS") {
      response.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: "1mb" }));

  const requireInstructor = async (request, response, next) => {
    if (auth) {
      try {
        if (!auth.csrfSafe(request)) {
          response.status(403).json({ error: "CSRF validation failed." });
          return;
        }
        const session = await auth.requireMembership(request);
        if (!session) {
          response.status(401).json({ error: "Authentication is required." });
          return;
        }
        const authorised = session.memberships.some((membership) =>
          ["instructor", "organisation_admin", "platform_admin"].includes(membership.role),
        );
        if (!authorised) {
          response.status(403).json({ error: "Instructor access is required." });
          return;
        }
        request.auth = session;
        next();
        return;
      } catch (error) {
        next(error);
        return;
      }
    }
    if (config.nodeEnv === "production") {
      response.status(401).json({ error: "Production authentication is required." });
      return;
    }
    if (!bearerTokenMatches(request.headers.authorization, config.instructorApiToken)) {
      response.status(401).json({ error: "Instructor authorization is required." });
      return;
    }
    next();
  };

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  if (auth) {
    app.post("/api/v1/auth/register", async (request, response, next) => {
      try {
        const user = await auth.register(request.body || {});
        response.status(201).json({
          user: {
            id: user.id,
            name: user.display_name,
            email: user.email,
          },
        });
      } catch (error) {
        if (error.status) {
          response.status(error.status).json({ error: error.message, code: error.code });
          return;
        }
        next(error);
      }
    });

    app.post("/api/v1/auth/sessions", async (request, response, next) => {
      try {
        const result = await auth.login(
          request.body?.email,
          request.body?.password,
        );
        auth.setSessionCookies(response, result.session);
        response.json({
          user: result.user,
          memberships: result.memberships,
        });
      } catch (error) {
        if (error.status) {
          response.status(error.status).json({ error: error.message, code: error.code });
          return;
        }
        next(error);
      }
    });

    app.delete("/api/v1/auth/sessions/current", async (request, response, next) => {
      try {
        if (!auth.csrfSafe(request)) {
          response.status(403).json({ error: "CSRF validation failed." });
          return;
        }
        await auth.logout(request);
        response.setHeader("Set-Cookie", [
          "edtech_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
          "edtech_csrf=; Path=/; SameSite=Lax; Max-Age=0",
        ]);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/auth/password-reset/request", async (request, response, next) => {
      try {
        const result = await auth.requestPasswordReset(request.body?.email);
        response.status(202).json({
          message: "If an account exists, password recovery instructions have been queued.",
          delivery: result.rawToken ? { mode: "development", token: result.rawToken } : { mode: "delivery-adapter" },
        });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/auth/password-reset/confirm", async (request, response, next) => {
      try {
        await auth.confirmPasswordReset(request.body?.token, request.body?.password);
        response.status(200).json({ message: "Password updated. All sessions have been revoked." });
      } catch (error) {
        if (error.status) {
          response.status(error.status).json({ error: error.message, code: error.code });
          return;
        }
        next(error);
      }
    });

    app.get("/api/v1/users/me", async (request, response, next) => {
      try {
        const session = await auth.requireMembership(request);
        if (!session) {
          response.status(401).json({ error: "Authentication is required." });
          return;
        }
        const profile = await db.pool.query(
          "SELECT learning_preferences_json FROM user_profiles WHERE user_id=$1",
          [session.user_id],
        );
        response.json({
          id: session.user_id,
          email: session.email,
          name: session.display_name,
          locale: session.locale,
          learningPreferences: profile.rows[0]?.learning_preferences_json || {},
          emailVerified: Boolean(session.email_verified_at),
          memberships: session.memberships,
        });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/users/me", async (request, response, next) => {
      try {
        if (!auth.csrfSafe(request)) {
          response.status(403).json({ error: "CSRF validation failed." });
          return;
        }
        const session = await auth.requireMembership(request);
        if (!session) {
          response.status(401).json({ error: "Authentication is required." });
          return;
        }
        const name = typeof request.body?.name === "string" ? request.body.name.trim() : "";
        if (name.length < 2 || name.length > 100) {
          response.status(400).json({ error: "Name must contain 2 to 100 characters." });
          return;
        }
        const locale = ["en", "lg"].includes(request.body?.locale)
          ? request.body.locale
          : "en";
        const learningPreferences = request.body?.learningPreferences
          && typeof request.body.learningPreferences === "object"
          ? request.body.learningPreferences
          : {};
        await db.pool.query(`
          UPDATE users
          SET display_name=$2,locale=$3,updated_at=now()
          WHERE id=$1
        `, [session.user_id,name,locale]);
        await db.pool.query(`
          INSERT INTO user_profiles (user_id,learning_preferences_json)
          VALUES ($1,$2::jsonb)
          ON CONFLICT (user_id) DO UPDATE SET
            learning_preferences_json=EXCLUDED.learning_preferences_json,
            updated_at=now()
        `, [session.user_id,JSON.stringify(learningPreferences)]);
        response.json({ id: session.user_id, name, locale, learningPreferences });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/memberships", async (request, response, next) => {
      try {
        if (!auth.csrfSafe(request)) {
          response.status(403).json({ error: "CSRF validation failed." });
          return;
        }
        const session = await auth.requireMembership(request);
        if (!session) {
          response.status(401).json({ error: "Authentication is required." });
          return;
        }
        const organisationId = request.body?.organisationId;
        const allowed = session.memberships.some((membership) =>
          membership.organisation_id === organisationId
          && ["organisation_admin", "platform_admin"].includes(membership.role),
        );
        if (!allowed) {
          await db.pool.query(`
            INSERT INTO audit_logs
              (organisation_id, actor_id, action, resource_type, metadata_json)
            VALUES ($1, $2, 'membership.create.denied', 'organisation_membership', '{}'::jsonb)
          `, [organisationId || null, session.user_id]);
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const email = typeof request.body?.email === "string"
          ? request.body.email.trim().toLowerCase()
          : "";
        const roleName = request.body?.role;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          response.status(400).json({ error: "A valid email address is required." });
          return;
        }
        if (!["learner", "instructor", "organisation_admin"].includes(roleName)) {
          response.status(400).json({ error: "Invalid membership role." });
          return;
        }
        const result = await db.pool.query(`
          WITH role AS (
            SELECT id FROM roles WHERE name=$2
          )
          INSERT INTO organisation_invitations
            (organisation_id, email, role_id, token_hash, expires_at)
          SELECT $1, $3, role.id, $4, now() + interval '7 days'
          FROM role
          ON CONFLICT (organisation_id, email) DO UPDATE SET
            token_hash=EXCLUDED.token_hash,
            expires_at=EXCLUDED.expires_at
          RETURNING id, email, expires_at
        `, [organisationId, roleName, email, hashForInvite(request.body?.token || crypto.randomBytes(32).toString("base64url"))]);
        await db.pool.query(`
          INSERT INTO audit_logs
            (organisation_id, actor_id, action, resource_type, resource_id, metadata_json)
          VALUES ($1, $2, 'membership.invited', 'organisation_invitation', $3, $4::jsonb)
        `, [organisationId, session.user_id, result.rows[0].id, JSON.stringify({ email, role: roleName })]);
        response.status(202).json({
          invitationId: result.rows[0].id,
          email: result.rows[0].email,
          expiresAt: result.rows[0].expires_at,
          delivery: "Configured email adapter",
        });
      } catch (error) {
        next(error);
      }
    });

    const requireSession = async (request, response) => {
      if (!auth.csrfSafe(request) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
        response.status(403).json({ error: "CSRF validation failed." });
        return null;
      }
      const session = await auth.requireMembership(request);
      if (!session) {
        response.status(401).json({ error: "Authentication is required." });
        return null;
      }
      return session;
    };

    const membershipForOrg = (session, organisationId) =>
      session.memberships.find((membership) => membership.organisation_id === organisationId);

    const canManageOrg = (session, organisationId) =>
      session.memberships.some((membership) =>
        membership.organisation_id === organisationId
        && ["organisation_admin", "platform_admin"].includes(membership.role),
      );

    app.post("/api/v1/organisations", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        if (!session.memberships.some((membership) => membership.role === "platform_admin")) {
          response.status(403).json({ error: "Platform administrator access is required." });
          return;
        }
        const name = cleanText(request.body?.name, 200);
        const slug = cleanText(request.body?.slug, 100)?.toLowerCase();
        if (!name || !slug || !/^[a-z0-9-]+$/.test(slug)) {
          response.status(400).json({ error: "Valid organisation name and slug are required." });
          return;
        }
        const type = ["school", "ngo", "training_centre", "other"].includes(request.body?.organisationType)
          ? request.body.organisationType
          : "other";
        const result = await db.pool.query(`
          INSERT INTO organisations
            (name, slug, description, organisation_type, contact_email, contact_phone, location, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,'active')
          RETURNING *
        `, [
          name,
          slug,
          cleanText(request.body?.description, 2000) || "",
          type,
          cleanText(request.body?.contactEmail, 254),
          cleanText(request.body?.contactPhone, 50),
          cleanText(request.body?.location, 300),
        ]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id, actor_id, action, resource_type, resource_id)
          VALUES ($1,$2,'organisation.created','organisation',$3::text)
        `, [result.rows[0].id, session.user_id, result.rows[0].id]);
        response.status(201).json({ organisation: result.rows[0] });
      } catch (error) {
        if (error.code === "23505") {
          response.status(409).json({ error: "Organisation slug already exists." });
          return;
        }
        next(error);
      }
    });

    app.get("/api/v1/organisations", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const result = platformAdmin
          ? await db.pool.query("SELECT * FROM organisations ORDER BY name")
          : await db.pool.query(`
              SELECT o.* FROM organisations o
              JOIN organisation_memberships om ON om.organisation_id=o.id
              WHERE om.user_id=$1 AND om.status='active'
              ORDER BY o.name
            `, [session.user_id]);
        response.json({ organisations: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/organisations/:organisationId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.params.organisationId;
        if (!canManageOrg(session, organisationId)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["active", "suspended"].includes(status)) {
          response.status(400).json({ error: "Organisation status must be active or suspended." });
          return;
        }
        const result = await db.pool.query(`
          UPDATE organisations SET
            name=COALESCE(NULLIF($2,''),name),
            description=COALESCE($3,description),
            organisation_type=COALESCE($4,organisation_type),
            contact_email=COALESCE($5,contact_email),
            contact_phone=COALESCE($6,contact_phone),
            location=COALESCE($7,location),
            status=COALESCE($8,status),
            updated_at=now()
          WHERE id=$1
          RETURNING *
        `, [
          organisationId,
          cleanText(request.body?.name, 200) || "",
          request.body?.description === undefined ? null : cleanText(request.body.description, 2000),
          ["school", "ngo", "training_centre", "other"].includes(request.body?.organisationType)
            ? request.body.organisationType : null,
          request.body?.contactEmail === undefined ? null : cleanText(request.body.contactEmail, 254),
          request.body?.contactPhone === undefined ? null : cleanText(request.body.contactPhone, 50),
          request.body?.location === undefined ? null : cleanText(request.body.location, 300),
          status || null,
        ]);
        if (!result.rows.length) {
          response.status(404).json({ error: "Organisation not found." });
          return;
        }
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id)
          VALUES ($1,$2,'organisation.updated','organisation',$1)
        `, [organisationId, session.user_id]);
        response.json({ organisation: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/organisations/:organisationId/members", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.params.organisationId;
        if (!canManageOrg(session, organisationId) && !session.memberships.some((m) => m.organisation_id === organisationId && m.role === "instructor")) {
          response.status(403).json({ error: "Organisation access is required." });
          return;
        }
        const result = await db.pool.query(`
          SELECT u.id,u.email,u.display_name,u.status,
                 r.name AS role,om.status AS membership_status
          FROM organisation_memberships om
          JOIN users u ON u.id=om.user_id
          JOIN roles r ON r.id=om.role_id
          WHERE om.organisation_id=$1
          ORDER BY u.display_name
        `, [organisationId]);
        response.json({ members: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/memberships/:membershipId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const membershipResult = await db.pool.query(`
          SELECT om.*,r.name AS current_role
          FROM organisation_memberships om
          JOIN roles r ON r.id=om.role_id
          WHERE om.id=$1
        `, [request.params.membershipId]);
        if (!membershipResult.rows.length) {
          response.status(404).json({ error: "Membership not found." });
          return;
        }
        const membership = membershipResult.rows[0];
        if (!canManageOrg(session, membership.organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const status = request.body?.status;
        const roleName = request.body?.role;
        if (status && !["active", "suspended", "removed"].includes(status)) {
          response.status(400).json({ error: "Invalid membership status." });
          return;
        }
        if (roleName && !["learner", "instructor", "organisation_admin"].includes(roleName)) {
          response.status(400).json({ error: "Invalid membership role." });
          return;
        }
        const result = await db.pool.query(`
          UPDATE organisation_memberships om SET
            status=COALESCE($2,status),
            role_id=CASE WHEN $3='' THEN role_id ELSE (SELECT id FROM roles WHERE name=$3) END,
            updated_at=now()
          WHERE om.id=$1
          RETURNING *
        `, [membership.id, status || null, roleName || ""]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id,metadata_json)
          VALUES ($1,$2,'membership.updated','organisation_membership',$3,$4::jsonb)
        `, [membership.organisation_id, session.user_id, membership.id, JSON.stringify({ status, role: roleName })]);
        response.json({ membership: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/learner/enrolments/me", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const result = await db.pool.query(`
          SELECT e.*, c.id AS course_id,c.title AS course_title,c.description AS course_description,
                 c.status AS course_status,c.languages,c.completion_rules_json,
                 cp.progress AS course_progress,cp.status AS course_progress_status,
                 cp.completed_at AS course_completed_at
          FROM enrolments e
          LEFT JOIN LATERAL (
            SELECT pc.course_id
            FROM programme_courses pc
            WHERE pc.programme_id=e.programme_id
            ORDER BY pc.position
            LIMIT 1
          ) pc ON true
          LEFT JOIN courses c ON c.id=COALESCE(e.course_id,pc.course_id)
          LEFT JOIN course_progress cp
            ON cp.learner_id=e.learner_id AND cp.course_id=c.id
          WHERE e.learner_id=$1 AND e.status='active'
          ORDER BY e.created_at DESC
        `, [session.user_id]);
        response.json({ enrolments: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/learner/dashboard", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const [courses, completedLessons, activities, certificates] = await Promise.all([
          db.pool.query(`
            SELECT c.id,c.title,cp.progress,cp.status,cp.completed_at,
                   count(lp.lesson_id) FILTER (WHERE lp.status='completed')::int AS completed_lesson_count
            FROM enrolments e
            LEFT JOIN LATERAL (
              SELECT pc.course_id FROM programme_courses pc
              WHERE pc.programme_id=e.programme_id ORDER BY pc.position LIMIT 1
            ) pc ON true
            JOIN courses c ON c.id=COALESCE(e.course_id,pc.course_id)
            LEFT JOIN course_progress cp ON cp.course_id=c.id AND cp.learner_id=$1
            LEFT JOIN modules m ON m.course_id=c.id
            LEFT JOIN lesson_progress lp ON lp.lesson_id IN (
              SELECT l.id FROM lessons l WHERE l.module_id=m.id
            ) AND lp.learner_id=$1
            WHERE e.learner_id=$1 AND e.status='active'
            GROUP BY c.id,c.title,cp.progress,cp.status,cp.completed_at
            ORDER BY c.title
          `, [session.user_id]),
          db.pool.query(
            "SELECT count(*)::int AS count FROM lesson_progress WHERE learner_id=$1 AND status='completed'",
            [session.user_id],
          ),
          db.pool.query(
            "SELECT activity_type,activity_json,occurred_at FROM lesson_activity WHERE learner_id=$1 ORDER BY occurred_at DESC LIMIT 10",
            [session.user_id],
          ),
          db.pool.query(
            "SELECT count(*)::int AS count FROM certificate_issuances WHERE learner_id=$1 AND revoked_at IS NULL",
            [session.user_id],
          ),
        ]);
        response.json({
          courses: courses.rows,
          lessonsCompleted: completedLessons.rows[0].count,
          recentActivity: activities.rows,
          certificatesEarned: certificates.rows[0].count,
        });
      } catch (error) {
        next(error);
      }
    });

    app.put("/api/v1/learner/progress/lessons/:lessonId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const progress = Number(request.body?.progress);
        if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
          response.status(400).json({ error: "Progress must be between 0 and 100." });
          return;
        }
        const status = progress >= 100
          ? "completed"
          : progress > 0
            ? "in_progress"
            : "not_started";
        const lesson = await db.pool.query(`
          SELECT l.*,lv.status AS version_status,c.id AS course_id,c.completion_rules_json
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          LEFT JOIN LATERAL (
            SELECT status FROM lesson_versions
            WHERE lesson_id=l.id ORDER BY version DESC LIMIT 1
          ) lv ON true
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!lesson.rows.length || lesson.rows[0].status !== "published") {
          response.status(404).json({ error: "Published lesson not found." });
          return;
        }
        const row = lesson.rows[0];
        const client = await db.pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(`
            INSERT INTO lesson_progress
              (learner_id,lesson_id,progress,status,completed_at,exercise_completed_at,last_activity_at)
            VALUES (
              $1,$2,$3,$4,
              CASE WHEN $4='completed' THEN now() ELSE NULL END,
              CASE WHEN $5=true THEN now() ELSE NULL END,
              now()
            )
            ON CONFLICT (learner_id,lesson_id) DO UPDATE SET
              progress=GREATEST(lesson_progress.progress,EXCLUDED.progress),
              status=CASE WHEN EXCLUDED.status='completed' THEN 'completed' ELSE lesson_progress.status END,
              completed_at=COALESCE(EXCLUDED.completed_at,lesson_progress.completed_at),
              exercise_completed_at=COALESCE(EXCLUDED.exercise_completed_at,lesson_progress.exercise_completed_at),
              last_activity_at=now(),
              updated_at=now()
          `, [session.user_id,row.id,progress,status,request.body?.exerciseCompleted === true]);
          await client.query(`
            INSERT INTO lesson_activity
              (learner_id,lesson_id,activity_type,activity_json,occurred_at)
            VALUES ($1,$2,$3,$4::jsonb,now())
          `, [
            session.user_id,
            row.id,
            status === "completed" ? "lesson_completed" : "lesson_progress",
            JSON.stringify({ progress, exerciseCompleted: request.body?.exerciseCompleted === true }),
          ]);
          if (row.course_id) {
            await client.query(`
              INSERT INTO course_progress
                (learner_id,course_id,progress,status,completed_at,last_activity_at)
              VALUES ($1,$2,$3,
                      CASE WHEN $3>=100 THEN 'completed' ELSE 'in_progress' END,
                      CASE WHEN $3>=100 THEN now() ELSE NULL END,now())
              ON CONFLICT (learner_id,course_id) DO UPDATE SET
                progress=GREATEST(course_progress.progress,EXCLUDED.progress),
                status=CASE WHEN EXCLUDED.status='completed' THEN 'completed' ELSE course_progress.status END,
                completed_at=COALESCE(EXCLUDED.completed_at,course_progress.completed_at),
                last_activity_at=now(),
                updated_at=now()
            `, [session.user_id,row.course_id,progress]);
          }
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
        response.json({ lessonId: row.id, progress, status });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/programmes", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.query.organisationId;
        if (!organisationId || !session.memberships.some((m) => m.organisation_id === organisationId)) {
          response.status(403).json({ error: "Organisation access is required." });
          return;
        }
        const result = await db.pool.query(
          "SELECT * FROM programmes WHERE organisation_id=$1 ORDER BY created_at DESC",
          [organisationId],
        );
        response.json({ programmes: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/programmes", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.body?.organisationId;
        if (!canManageOrg(session, organisationId)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const title = cleanText(request.body?.title, 200);
        if (!title) {
          response.status(400).json({ error: "Programme title is required." });
          return;
        }
        const status = ["draft", "active", "completed", "suspended"].includes(request.body?.status)
          ? request.body.status : "draft";
        const objectives = Array.isArray(request.body?.learningObjectives)
          ? request.body.learningObjectives.filter((item) => typeof item === "string").slice(0, 20)
          : [];
        const result = await db.pool.query(`
          INSERT INTO programmes
            (organisation_id,title,description,status,learning_objectives,intended_audience,duration,starts_at,ends_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          RETURNING *
        `, [
          organisationId,title,
          cleanText(request.body?.description, 2000) || "",
          status,objectives,
          cleanText(request.body?.intendedAudience, 500) || "",
          cleanText(request.body?.duration, 100) || "",
          request.body?.startsAt || null,
          request.body?.endsAt || null,
        ]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id)
          VALUES ($1,$2,'programme.created','programme',$3)
        `, [organisationId, session.user_id, result.rows[0].id]);
        response.status(201).json({ programme: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/programmes/:programmeId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const existing = await db.pool.query("SELECT * FROM programmes WHERE id=$1", [request.params.programmeId]);
        if (!existing.rows.length) {
          response.status(404).json({ error: "Programme not found." });
          return;
        }
        const programme = existing.rows[0];
        if (!canManageOrg(session, programme.organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["draft","active","completed","suspended"].includes(status)) {
          response.status(400).json({ error: "Invalid programme status." });
          return;
        }
        const objectives = request.body?.learningObjectives === undefined
          ? programme.learning_objectives
          : request.body.learningObjectives.filter((item) => typeof item === "string").slice(0,20);
        const result = await db.pool.query(`
          UPDATE programmes SET
            title=COALESCE($2,title),
            description=COALESCE($3,description),
            status=COALESCE($4,status),
            learning_objectives=$5,
            intended_audience=COALESCE($6,intended_audience),
            duration=COALESCE($7,duration),
            starts_at=COALESCE($8,starts_at),
            ends_at=COALESCE($9,ends_at),
            updated_at=now()
          WHERE id=$1 RETURNING *
        `, [
          programme.id,
          cleanText(request.body?.title, 200),
          request.body?.description === undefined ? null : cleanText(request.body.description,2000),
          status || null, objectives,
          request.body?.intendedAudience === undefined ? null : cleanText(request.body.intendedAudience,500),
          request.body?.duration === undefined ? null : cleanText(request.body.duration,100),
          request.body?.startsAt || null,
          request.body?.endsAt || null,
        ]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id)
          VALUES ($1,$2,'programme.updated','programme',$3)
        `, [programme.organisation_id,session.user_id,programme.id]);
        response.json({ programme: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/cohorts", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.query.organisationId;
        if (!organisationId || !session.memberships.some((m) => m.organisation_id === organisationId)) {
          response.status(403).json({ error: "Organisation access is required." });
          return;
        }
        const result = await db.pool.query(`
          SELECT c.*,
                 p.title AS programme_title,
                 (SELECT count(*)::int FROM enrolments e WHERE e.cohort_id=c.id AND e.status='active') AS learner_count
          FROM cohorts c
          JOIN programmes p ON p.id=c.programme_id
          WHERE c.organisation_id=$1
          ORDER BY c.created_at DESC
        `, [organisationId]);
        response.json({ cohorts: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/cohorts", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const organisationId = request.body?.organisationId;
        if (!canManageOrg(session, organisationId)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const title = cleanText(request.body?.title, 200);
        const programmeId = request.body?.programmeId;
        if (!title || !programmeId) {
          response.status(400).json({ error: "Cohort title and programme are required." });
          return;
        }
        const programme = await db.pool.query(
          "SELECT id FROM programmes WHERE id=$1 AND organisation_id=$2",
          [programmeId, organisationId],
        );
        if (!programme.rows.length) {
          response.status(404).json({ error: "Programme not found in organisation." });
          return;
        }
        const status = ["draft","active","completed","suspended"].includes(request.body?.status)
          ? request.body.status : "draft";
        const result = await db.pool.query(`
          INSERT INTO cohorts
            (organisation_id,programme_id,title,starts_at,ends_at,status)
          VALUES ($1,$2,$3,$4,$5,$6)
          RETURNING *
        `, [organisationId,programmeId,title,request.body?.startsAt||null,request.body?.endsAt||null,status]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id)
          VALUES ($1,$2,'cohort.created','cohort',$3)
        `, [organisationId,session.user_id,result.rows[0].id]);
        response.status(201).json({ cohort: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/cohorts/:cohortId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const existing = await db.pool.query("SELECT * FROM cohorts WHERE id=$1", [request.params.cohortId]);
        if (!existing.rows.length) {
          response.status(404).json({ error: "Cohort not found." });
          return;
        }
        const cohort = existing.rows[0];
        if (!canManageOrg(session, cohort.organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["draft","active","completed","suspended"].includes(status)) {
          response.status(400).json({ error: "Invalid cohort status." });
          return;
        }
        const result = await db.pool.query(`
          UPDATE cohorts SET
            title=COALESCE($2,title),
            starts_at=COALESCE($3,starts_at),
            ends_at=COALESCE($4,ends_at),
            status=COALESCE($5,status),
            updated_at=now()
          WHERE id=$1 RETURNING *
        `, [
          cohort.id,
          cleanText(request.body?.title,200),
          request.body?.startsAt || null,
          request.body?.endsAt || null,
          status || null,
        ]);
        response.json({ cohort: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/cohorts/:cohortId/instructors", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const cohort = await db.pool.query("SELECT * FROM cohorts WHERE id=$1", [request.params.cohortId]);
        if (!cohort.rows.length) {
          response.status(404).json({ error: "Cohort not found." });
          return;
        }
        if (!canManageOrg(session, cohort.rows[0].organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const instructorId = request.body?.userId;
        const membership = await db.pool.query(`
          SELECT om.user_id FROM organisation_memberships om
          JOIN roles r ON r.id=om.role_id
          WHERE om.organisation_id=$1 AND om.user_id=$2
            AND r.name='instructor' AND om.status='active'
        `, [cohort.rows[0].organisation_id,instructorId]);
        if (!membership.rows.length) {
          response.status(400).json({ error: "Instructor must be an active organisation member." });
          return;
        }
        await db.pool.query(
          "INSERT INTO cohort_instructors (cohort_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [cohort.rows[0].id,instructorId],
        );
        response.status(201).json({ cohortId: cohort.rows[0].id, instructorId });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/cohorts/:cohortId/enrolments", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const cohort = await db.pool.query("SELECT * FROM cohorts WHERE id=$1", [request.params.cohortId]);
        if (!cohort.rows.length) {
          response.status(404).json({ error: "Cohort not found." });
          return;
        }
        if (!canManageOrg(session, cohort.rows[0].organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const learnerId = request.body?.learnerId;
        const learnerMembership = await db.pool.query(`
          SELECT om.user_id FROM organisation_memberships om
          JOIN roles r ON r.id=om.role_id
          WHERE om.organisation_id=$1 AND om.user_id=$2
            AND r.name='learner' AND om.status='active'
        `, [cohort.rows[0].organisation_id,learnerId]);
        if (!learnerMembership.rows.length) {
          response.status(400).json({ error: "Learner must be an active organisation member." });
          return;
        }
        const result = await db.pool.query(`
          INSERT INTO enrolments
            (organisation_id,learner_id,programme_id,cohort_id,scope_type,status)
          VALUES ($1,$2,$3,$4,'cohort','active')
          ON CONFLICT (learner_id,organisation_id,programme_id,cohort_id,course_id)
          DO UPDATE SET status='active',updated_at=now()
          RETURNING *
        `, [cohort.rows[0].organisation_id,learnerId,cohort.rows[0].programme_id,cohort.rows[0].id]);
        response.status(201).json({ enrolment: result.rows[0] });
      } catch (error) {
        if (error.code === "23505") {
          response.status(409).json({ error: "Learner is already actively enrolled in this cohort." });
          return;
        }
        next(error);
      }
    });

    app.delete("/api/v1/cohorts/:cohortId/enrolments/:learnerId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const cohort = await db.pool.query("SELECT * FROM cohorts WHERE id=$1", [request.params.cohortId]);
        if (!cohort.rows.length) {
          response.status(404).json({ error: "Cohort not found." });
          return;
        }
        if (!canManageOrg(session, cohort.rows[0].organisation_id)) {
          response.status(403).json({ error: "Organisation administrator access is required." });
          return;
        }
        const result = await db.pool.query(`
          UPDATE enrolments SET status='removed',updated_at=now()
          WHERE cohort_id=$1 AND learner_id=$2
          RETURNING id
        `, [request.params.cohortId, request.params.learnerId]);
        if (!result.rows.length) {
          response.status(404).json({ error: "Active cohort enrolment not found." });
          return;
        }
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    });
  }

    app.get("/api/v1/courses", async (request, response, next) => {
      try {
        const organisationId = request.query.organisationId;
        const params = [];
        let sql = `
          SELECT c.*,
                 (SELECT count(*)::int FROM modules m WHERE m.course_id=c.id) AS module_count,
                 (SELECT count(*)::int FROM lessons l
                    JOIN modules m ON m.id=l.module_id
                    WHERE m.course_id=c.id) AS lesson_count
          FROM courses c
          WHERE c.status='published'
        `;
        if (organisationId) {
          sql += ` AND (
            c.ownership_type='platform'
            OR c.organisation_id=$1
            OR EXISTS (
              SELECT 1 FROM course_licenses cl
              WHERE cl.course_id=c.id AND cl.organisation_id=$1
                AND cl.status='active'
                AND (cl.starts_at IS NULL OR cl.starts_at <= now())
                AND (cl.ends_at IS NULL OR cl.ends_at >= now())
            )
          )`;
          params.push(organisationId);
        }
        sql += " ORDER BY c.title";
        const result = await db.pool.query(sql, params);
        response.json({ courses: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/courses/manage", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const params = [session.user_id];
        let sql = `
          SELECT c.*,
                 (SELECT count(*)::int FROM modules m WHERE m.course_id=c.id) AS module_count,
                 (SELECT count(*)::int FROM lessons l
                    JOIN modules m ON m.id=l.module_id
                    WHERE m.course_id=c.id) AS lesson_count
          FROM courses c
          WHERE 1=0
        `;
        if (platformAdmin) {
          sql = sql.replace("WHERE 1=0", "WHERE c.ownership_type='platform'");
        } else {
          sql = sql.replace("WHERE 1=0", `
            WHERE c.ownership_type='organisation'
              AND c.organisation_id IN (
                SELECT organisation_id FROM organisation_memberships
                WHERE user_id=$1 AND status='active'
                  AND role_id IN (SELECT id FROM roles WHERE name IN ('organisation_admin','instructor'))
              )
          `);
        }
        sql += " ORDER BY c.updated_at DESC";
        const result = await db.pool.query(sql, params);
        response.json({ courses: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/courses", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const title = cleanText(request.body?.title, 200);
        if (!title) {
          response.status(400).json({ error: "Course title is required." });
          return;
        }
        const organisationId = request.body?.organisationId || null;
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const orgAdmin = organisationId && canManageOrg(session, organisationId);
        if (!platformAdmin && !orgAdmin) {
          response.status(403).json({ error: "Platform or organisation administrator access is required." });
          return;
        }
        const ownershipType = platformAdmin && !organisationId ? "platform" : "organisation";
        const status = ["draft", "published", "archived"].includes(request.body?.status)
          ? request.body.status : "draft";
        const difficulty = ["beginner", "intermediate", "advanced"].includes(request.body?.difficulty)
          ? request.body.difficulty : "beginner";
        const languages = Array.isArray(request.body?.languages)
          ? request.body.languages.filter((language) => ["en", "lg"].includes(language))
          : ["en"];
        const objectives = Array.isArray(request.body?.learningObjectives)
          ? request.body.learningObjectives.filter((item) => typeof item === "string").slice(0, 30)
          : [];
        const result = await db.pool.query(`
          INSERT INTO courses
            (organisation_id,ownership_type,title,description,status,
             learning_objectives,category,difficulty,target_audience,estimated_duration,languages)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          RETURNING *
        `, [
          ownershipType === "organisation" ? organisationId : null,
          ownershipType,
          title,
          cleanText(request.body?.description, 4000) || "",
          status,
          objectives,
          cleanText(request.body?.category, 100) || "",
          difficulty,
          cleanText(request.body?.targetAudience, 500) || "",
          cleanText(request.body?.estimatedDuration, 100) || "",
          languages,
        ]);
        await db.pool.query(`
          INSERT INTO course_versions (course_id,version,status,data_json,created_by)
          VALUES ($1,1,$2,$3::jsonb,$4)
        `, [result.rows[0].id, status, JSON.stringify(request.body || {}), session.user_id]);
        await db.pool.query(`
          INSERT INTO audit_logs (organisation_id,actor_id,action,resource_type,resource_id)
          VALUES ($1,$2,'course.created','course',$3::text)
        `, [ownershipType === "organisation" ? organisationId : null, session.user_id, result.rows[0].id]);
        response.status(201).json({ course: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/courses/:courseId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const existing = await db.pool.query("SELECT * FROM courses WHERE id=$1", [request.params.courseId]);
        if (!existing.rows.length) {
          response.status(404).json({ error: "Course not found." });
          return;
        }
        const course = existing.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = course.ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session, course.organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Course is not owned or licensed for editing." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["draft","published","archived"].includes(status)) {
          response.status(400).json({ error: "Invalid course status." });
          return;
        }
        const objectives = request.body?.learningObjectives === undefined
          ? course.learning_objectives
          : request.body.learningObjectives.filter((item) => typeof item === "string").slice(0,30);
        const result = await db.pool.query(`
          UPDATE courses SET
            title=COALESCE($2,title),
            description=COALESCE($3,description),
            status=COALESCE($4,status),
            learning_objectives=$5,
            category=COALESCE($6,category),
            difficulty=COALESCE($7,difficulty),
            target_audience=COALESCE($8,target_audience),
            estimated_duration=COALESCE($9,estimated_duration),
            languages=COALESCE($10,languages),
            updated_at=now()
          WHERE id=$1 RETURNING *
        `, [
          course.id,
          cleanText(request.body?.title,200),
          request.body?.description === undefined ? null : cleanText(request.body.description,4000),
          status || null,
          objectives,
          request.body?.category === undefined ? null : cleanText(request.body.category,100),
          ["beginner","intermediate","advanced"].includes(request.body?.difficulty) ? request.body.difficulty : null,
          request.body?.targetAudience === undefined ? null : cleanText(request.body.targetAudience,500),
          request.body?.estimatedDuration === undefined ? null : cleanText(request.body.estimatedDuration,100),
          Array.isArray(request.body?.languages)
            ? request.body.languages.filter((language) => ["en","lg"].includes(language))
            : null,
        ]);
        const nextVersion = await db.pool.query(
          "SELECT COALESCE(max(version),0)+1 AS version FROM course_versions WHERE course_id=$1",
          [course.id],
        );
        await db.pool.query(`
          INSERT INTO course_versions (course_id,version,status,data_json,created_by)
          VALUES ($1,$2,$3,$4::jsonb,$5)
        `, [course.id,nextVersion.rows[0].version,result.rows[0].status,JSON.stringify(request.body || {}),session.user_id]);
        response.json({ course: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/courses/:courseId/modules", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const course = await db.pool.query("SELECT * FROM courses WHERE id=$1", [request.params.courseId]);
        if (!course.rows.length) {
          response.status(404).json({ error: "Course not found." });
          return;
        }
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = course.rows[0].ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session, course.rows[0].organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Course editing access is required." });
          return;
        }
        const title = cleanText(request.body?.title,200);
        if (!title) {
          response.status(400).json({ error: "Module title is required." });
          return;
        }
        const positionResult = await db.pool.query(
          "SELECT COALESCE(max(position),-1)+1 AS position FROM modules WHERE course_id=$1",
          [course.rows[0].id],
        );
        const position = Number.isInteger(request.body?.position)
          ? request.body.position
          : positionResult.rows[0].position;
        const result = await db.pool.query(`
          INSERT INTO modules
            (course_id,title,description,learning_objectives,position,status)
          VALUES ($1,$2,$3,$4,$5,$6)
          RETURNING *
        `, [
          course.rows[0].id,
          title,
          cleanText(request.body?.description,2000) || "",
          Array.isArray(request.body?.learningObjectives)
            ? request.body.learningObjectives.filter((item) => typeof item === "string").slice(0,30)
            : [],
          position,
          ["active","inactive"].includes(request.body?.status) ? request.body.status : "active",
        ]);
        response.status(201).json({ module: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/modules/:moduleId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const existing = await db.pool.query(`
          SELECT m.*,c.ownership_type,c.organisation_id
          FROM modules m JOIN courses c ON c.id=m.course_id
          WHERE m.id=$1
        `, [request.params.moduleId]);
        if (!existing.rows.length) {
          response.status(404).json({ error: "Module not found." });
          return;
        }
        const moduleRow = existing.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = moduleRow.ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session,moduleRow.organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Module editing access is required." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["active","inactive"].includes(status)) {
          response.status(400).json({ error: "Invalid module status." });
          return;
        }
        const objectives = request.body?.learningObjectives === undefined
          ? moduleRow.learning_objectives
          : request.body.learningObjectives.filter((item) => typeof item === "string").slice(0,30);
        const result = await db.pool.query(`
          UPDATE modules SET
            title=COALESCE($2,title),
            description=COALESCE($3,description),
            learning_objectives=$4,
            position=COALESCE($5,position),
            status=COALESCE($6,status),
            updated_at=now()
          WHERE id=$1 RETURNING *
        `, [
          moduleRow.id,
          cleanText(request.body?.title,200),
          request.body?.description === undefined ? null : cleanText(request.body.description,2000),
          objectives,
          Number.isInteger(request.body?.position) ? request.body.position : null,
          status || null,
        ]);
        response.json({ module: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/modules/:moduleId/lessons", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const moduleResult = await db.pool.query(`
          SELECT m.*,c.ownership_type,c.organisation_id
          FROM modules m JOIN courses c ON c.id=m.course_id
          WHERE m.id=$1
        `, [request.params.moduleId]);
        if (!moduleResult.rows.length) {
          response.status(404).json({ error: "Module not found." });
          return;
        }
        const moduleRow = moduleResult.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = moduleRow.ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session,moduleRow.organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Lesson editing access is required." });
          return;
        }
        const title = cleanText(request.body?.title,200);
        if (!title) {
          response.status(400).json({ error: "Lesson title is required." });
          return;
        }
        const positionResult = await db.pool.query(
          "SELECT COALESCE(max(position),-1)+1 AS position FROM lessons WHERE module_id=$1",
          [moduleRow.id],
        );
        const lessonId = crypto.randomUUID();
        const status = ["draft","published","unpublished","archived"].includes(request.body?.status)
          ? request.body.status : "draft";
        const now = new Date().toISOString();
        const result = await db.pool.query(`
          INSERT INTO lessons
            (id,organisation_id,module_id,course_id,title,description,status,
             objective,position,progress,progress_message,created_at,updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,'Draft content',$10,$10)
          RETURNING *
        `, [
          lessonId,
          moduleRow.organisation_id,
          moduleRow.id,
          moduleRow.course_id,
          title,
          cleanText(request.body?.description,2000) || "",
          status,
          cleanText(request.body?.objective,1000) || "",
          Number.isInteger(request.body?.position) ? request.body.position : positionResult.rows[0].position,
          now,
        ]);
        await db.pool.query(`
          INSERT INTO lesson_versions
            (lesson_id,version,status,content_json,created_by)
          VALUES ($1,1,$2,$3::jsonb,$4)
        `, [
          lessonId,
          status,
          JSON.stringify(request.body?.content || {}),
          session.user_id,
        ]);
        response.status(201).json({ lesson: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.patch("/api/v1/lessons/:lessonId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const existing = await db.pool.query(`
          SELECT l.*,m.course_id AS module_course_id,c.ownership_type,c.organisation_id
          FROM lessons l
          JOIN modules m ON m.id=l.module_id
          JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!existing.rows.length) {
          response.status(404).json({ error: "Lesson not found." });
          return;
        }
        const lesson = existing.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = lesson.ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session,lesson.organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Lesson is not owned or licensed for editing." });
          return;
        }
        const status = request.body?.status;
        if (status !== undefined && !["draft","published","unpublished","archived"].includes(status)) {
          response.status(400).json({ error: "Invalid lesson status." });
          return;
        }
        const client = await db.pool.connect();
        try {
          await client.query("BEGIN");
          const result = await client.query(`
            UPDATE lessons SET
              title=COALESCE($2,title),
              description=COALESCE($3,description),
              objective=COALESCE($4,objective),
              position=COALESCE($5,position),
              status=COALESCE($6,status),
              updated_at=now()
            WHERE id=$1 RETURNING *
          `, [
            lesson.id,
            cleanText(request.body?.title,200),
            request.body?.description === undefined ? null : cleanText(request.body.description,2000),
            request.body?.objective === undefined ? null : cleanText(request.body.objective,1000),
            Number.isInteger(request.body?.position) ? request.body.position : null,
            status || null,
          ]);
          if (request.body?.content !== undefined || request.body?.changeReason) {
            const nextVersion = await client.query(
              "SELECT COALESCE(max(version),0)+1 AS version FROM lesson_versions WHERE lesson_id=$1",
              [lesson.id],
            );
            const version = await client.query(`
              INSERT INTO lesson_versions
                (lesson_id,version,status,content_json,created_by)
              VALUES ($1,$2,$3,$4::jsonb,$5)
              RETURNING id
            `, [
              lesson.id,
              nextVersion.rows[0].version,
              status || lesson.status,
              JSON.stringify(request.body.content || {}),
              session.user_id,
            ]);
            if (cleanText(request.body?.changeReason,2000)) {
              await client.query(`
                INSERT INTO lesson_change_reasons
                  (lesson_id,lesson_version_id,actor_id,reason)
                VALUES ($1,$2,$3,$4)
              `, [lesson.id,version.rows[0].id,session.user_id,cleanText(request.body.changeReason,2000)]);
            }
          }
          await client.query("COMMIT");
          response.json({ lesson: result.rows[0] });
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/lessons/:lessonId/translations", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const language = request.body?.language;
        if (!["en","lg"].includes(language)) {
          response.status(400).json({ error: "Language must be en or lg." });
          return;
        }
        const lesson = await db.pool.query(`
          SELECT l.*,m.course_id,c.ownership_type,c.organisation_id
          FROM lessons l
          JOIN modules m ON m.id=l.module_id
          JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!lesson.rows.length) {
          response.status(404).json({ error: "Lesson not found." });
          return;
        }
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const allowed = lesson.rows[0].ownership_type === "platform"
          ? platformAdmin
          : canManageOrg(session,lesson.rows[0].organisation_id);
        if (!allowed) {
          response.status(403).json({ error: "Translation editing access is required." });
          return;
        }
        const versionResult = await db.pool.query(`
          SELECT id FROM lesson_versions
          WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1
        `, [lesson.rows[0].id]);
        if (!versionResult.rows.length) {
          response.status(409).json({ error: "A lesson version must exist before adding a translation." });
          return;
        }
        const status = ["draft","approved","rejected"].includes(request.body?.status)
          ? request.body.status : "draft";
        const result = await db.pool.query(`
          INSERT INTO lesson_translations
            (lesson_version_id,language,content_json,status)
          VALUES ($1,$2,$3::jsonb,$4)
          ON CONFLICT (lesson_version_id,language)
          DO UPDATE SET content_json=EXCLUDED.content_json,status=EXCLUDED.status,updated_at=now()
          RETURNING *
        `, [
          versionResult.rows[0].id,
          language,
          JSON.stringify(request.body?.content || {}),
          status,
        ]);
        response.status(201).json({ translation: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/lessons/:lessonId/reviews", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const lesson = await db.pool.query(`
          SELECT l.id,l.organisation_id,c.ownership_type
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!lesson.rows.length) {
          response.status(404).json({ error: "Lesson not found." });
          return;
        }
        const row = lesson.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        if (!platformAdmin && row.ownership_type !== "platform" && !canManageOrg(session,row.organisation_id)) {
          response.status(403).json({ error: "Review access is required." });
          return;
        }
        const reviews = await db.pool.query(`
          SELECT cr.*,lv.version,lv.editorial_status
          FROM content_reviews cr
          JOIN lesson_versions lv ON lv.id=cr.lesson_version_id
          JOIN lessons l ON l.id=lv.lesson_id
          WHERE l.id=$1
          ORDER BY cr.created_at DESC
        `, [request.params.lessonId]);
        response.json({ reviews: reviews.rows });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/lessons/:lessonId/reviews", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const reviewType = request.body?.reviewType;
        const decision = request.body?.decision;
        if (!["educational","language"].includes(reviewType)) {
          response.status(400).json({ error: "Review type must be educational or language." });
          return;
        }
        if (!["approved","changes_requested","rejected"].includes(decision)) {
          response.status(400).json({ error: "Decision must be approved, changes_requested, or rejected." });
          return;
        }
        const lesson = await db.pool.query(`
          SELECT l.id,l.organisation_id,c.ownership_type
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!lesson.rows.length) {
          response.status(404).json({ error: "Lesson not found." });
          return;
        }
        const row = lesson.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        if (!platformAdmin && row.ownership_type !== "platform" && !canManageOrg(session,row.organisation_id)) {
          response.status(403).json({ error: "Reviewer access is required." });
          return;
        }
        const versionResult = await db.pool.query(`
          SELECT * FROM lesson_versions
          WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1
        `, [request.params.lessonId]);
        if (!versionResult.rows.length) {
          response.status(409).json({ error: "No lesson version is available for review." });
          return;
        }
        const version = versionResult.rows[0];
        const client = await db.pool.connect();
        try {
          await client.query("BEGIN");
          const review = await client.query(`
            INSERT INTO content_reviews
              (lesson_version_id,reviewer_id,assigned_reviewer_id,review_type,
               decision,comments,status,decided_by,decided_at)
            VALUES ($1,$2,$2,$3,$4,$5,'decided',$2,now())
            RETURNING *
          `, [
            version.id,
            session.user_id,
            reviewType,
            decision,
            cleanText(request.body?.comments,4000) || "",
          ]);
          await client.query(`
            INSERT INTO review_history
              (review_id,from_status,to_status,actor_id)
            VALUES ($1,'submitted',$2,$3)
          `, [review.rows[0].id,decision,session.user_id]);

          if (decision === "approved") {
            if (reviewType === "educational") {
              await client.query(`
                UPDATE lesson_versions
                SET english_reviewer_id=$2,english_approved_at=now(),
                    editorial_status=CASE
                      WHEN luganda_approved_at IS NULL THEN 'pending_language_review'
                      ELSE 'approved'
                    END
                WHERE id=$1
              `, [version.id,session.user_id]);
            } else {
              await client.query(`
                UPDATE lesson_versions
                SET luganda_reviewer_id=$2,luganda_approved_at=now(),
                    editorial_status=CASE
                      WHEN english_approved_at IS NULL THEN 'pending_educational_review'
                      ELSE 'approved'
                    END
                WHERE id=$1
              `, [version.id,session.user_id]);
            }
          } else if (decision === "changes_requested") {
            await client.query(
              "UPDATE lesson_versions SET editorial_status='changes_requested' WHERE id=$1",
              [version.id],
            );
          } else {
            await client.query(
              "UPDATE lesson_versions SET editorial_status='rejected' WHERE id=$1",
              [version.id],
            );
          }
          await client.query("COMMIT");
          response.status(201).json({ review: review.rows[0] });
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/v1/lessons/:lessonId/publish", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const lesson = await db.pool.query(`
          SELECT l.*,c.ownership_type,c.organisation_id
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [request.params.lessonId]);
        if (!lesson.rows.length) {
          response.status(404).json({ error: "Lesson not found." });
          return;
        }
        const row = lesson.rows[0];
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        if (!platformAdmin && row.ownership_type !== "platform" && !canManageOrg(session,row.organisation_id)) {
          response.status(403).json({ error: "Publication authority is required." });
          return;
        }
        const version = await db.pool.query(`
          SELECT * FROM lesson_versions
          WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1
        `, [row.id]);
        if (!version.rows.length) {
          response.status(409).json({ error: "No lesson version exists." });
          return;
        }
        const current = version.rows[0];
        if (current.editorial_status !== "approved"
            || !current.english_approved_at
            || !current.luganda_approved_at) {
          response.status(409).json({
            error: "Publication requires English and Luganda approvals.",
            required: ["english_approved","luganda_approved"],
          });
          return;
        }
        const client = await db.pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(`
            UPDATE lesson_versions
            SET status='published',publisher_id=$2,published_at=now()
            WHERE id=$1
          `, [current.id,session.user_id]);
          await client.query(`
            UPDATE lessons
            SET status='published',editorial_status='published',
                published_lesson_version_id=$2,updated_at=now()
            WHERE id=$1
          `, [row.id,current.id]);
          await client.query(`
            INSERT INTO publication_records
              (lesson_version_id,published_by,authorised_by,approval_snapshot)
            VALUES ($1,$2,$2,$3::jsonb)
          `, [current.id,session.user_id,JSON.stringify({
            englishApprovedAt:current.english_approved_at,
            lugandaApprovedAt:current.luganda_approved_at,
          })]);
          await client.query("COMMIT");
          response.json({ lessonId:row.id,version:current.version,status:"published" });
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/lessons", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const platformAdmin = session.memberships.some((membership) => membership.role === "platform_admin");
        const result = platformAdmin
          ? await db.pool.query(`
              SELECT l.id,l.title,l.status,l.editorial_status,l.updated_at,
                     lv.id AS latest_version_id,lv.version,
                     lv.editorial_status AS version_editorial_status,
                     lv.english_approved_at,lv.luganda_approved_at,
                     c.title AS course_title,m.title AS module_title
              FROM lessons l
              LEFT JOIN modules m ON m.id=l.module_id
              LEFT JOIN courses c ON c.id=m.course_id
              LEFT JOIN LATERAL (
                SELECT * FROM lesson_versions
                WHERE lesson_id=l.id ORDER BY version DESC LIMIT 1
              ) lv ON true
              ORDER BY l.updated_at DESC
            `)
          : await db.pool.query(`
              SELECT l.id,l.title,l.status,l.editorial_status,l.updated_at,
                     lv.id AS latest_version_id,lv.version,
                     lv.editorial_status AS version_editorial_status,
                     lv.english_approved_at,lv.luganda_approved_at,
                     c.title AS course_title,m.title AS module_title
              FROM lessons l
              JOIN modules m ON m.id=l.module_id
              JOIN courses c ON c.id=m.course_id
              JOIN organisation_memberships om
                ON om.organisation_id=c.organisation_id
               AND om.user_id=$1 AND om.status='active'
              LEFT JOIN LATERAL (
                SELECT * FROM lesson_versions
                WHERE lesson_id=l.id ORDER BY version DESC LIMIT 1
              ) lv ON true
              ORDER BY l.updated_at DESC
            `, [session.user_id]);
        response.json({ lessons: result.rows });
      } catch (error) {
        next(error);
      }
    });

    app.get("/api/v1/ai-jobs/:lessonId", async (request, response, next) => {
      try {
        const session = await requireSession(request, response);
        if (!session) return;
        const result = await db.pool.query(`
          SELECT pj.*
          FROM processing_jobs pj
          JOIN lessons l ON l.id=pj.lesson_id
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE pj.lesson_id=$1
            AND (
              EXISTS (
                SELECT 1 FROM organisation_memberships om
                JOIN roles r ON r.id=om.role_id
                WHERE om.user_id=$2 AND r.name='platform_admin'
              )
              OR c.organisation_id IN (
                SELECT organisation_id FROM organisation_memberships
                WHERE user_id=$2 AND status='active'
              )
            )
          ORDER BY pj.updated_at DESC
          LIMIT 1
        `, [request.params.lessonId,session.user_id]);
        if (!result.rows.length) {
          response.status(404).json({ error: "Processing job not found or access is not permitted." });
          return;
        }
        response.json({ job: result.rows[0] });
      } catch (error) {
        next(error);
      }
    });

  app.post("/api/instructor/lessons", requireInstructor, (request, response, next) => {
    parseUpload(request, response, async (uploadError) => {
      if (uploadError) {
        const status = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE"
          ? 413
          : 400;
        response.status(status).json({ error: uploadError.message });
        return;
      }

      const metadata = validateMetadata(request.body || {});
      if (metadata.error || !request.file) {
        if (request.file) {
          fs.rmSync(request.file.path, { force: true });
        }
        response.status(400).json({ error: metadata.error || "A video file is required." });
        return;
      }
      if (!hasSupportedVideoSignature(request.file.path)) {
        fs.rmSync(request.file.path, { force: true });
        response.status(400).json({ error: "The uploaded file signature is not a supported video format." });
        return;
      }

      try {
        const now = new Date().toISOString();
        const lesson = await db.createLesson({
          id: crypto.randomUUID(),
          title: metadata.title,
          description: metadata.description,
          courseId: metadata.courseId,
          moduleId: metadata.moduleId,
          videoPath: request.file.path,
          status: "queued",
          createdAt: now,
          updatedAt: now,
        });
        queue.enqueue(lesson.id);
        response.status(202).json({ lesson: safeLesson(lesson) });
      } catch (error) {
        fs.rmSync(request.file.path, { force: true });
        next(error);
      }
    });
  });

  app.get("/api/instructor/lessons", requireInstructor, async (_request, response, next) => {
    try {
      const lessons = await db.listLessons();
      response.json({ lessons: lessons.map(safeLesson) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/instructor/lessons/:id", requireInstructor, async (request, response, next) => {
    try {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson) {
      response.status(404).json({ error: "Lesson not found." });
      return;
    }
    response.json({ lesson: safeLesson(lesson) });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/instructor/lessons/:id", requireInstructor, async (request, response, next) => {
    try {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson) {
      response.status(404).json({ error: "Lesson not found." });
      return;
    }

    const body = request.body || {};
    const title = body.title === undefined
      ? lesson.title
      : typeof body.title === "string" ? body.title.trim() : null;
    const description = body.description === undefined
      ? lesson.description
      : typeof body.description === "string" ? body.description.trim() : null;
    const content = body.content === undefined ? lesson.content : body.content;
    const status = body.status === undefined ? lesson.status : body.status;

    if (typeof title !== "string" || !title || title.length > 200
        || typeof description !== "string" || description.length > 2000) {
      response.status(400).json({ error: "Invalid title or description." });
      return;
    }
    if (!["published", "unpublished"].includes(status)) {
      response.status(400).json({ error: "Status must be published or unpublished." });
      return;
    }
    if (!["published", "unpublished"].includes(lesson.status)) {
      response.status(409).json({ error: "Lesson content can only be edited after processing completes." });
      return;
    }
    if (body.content !== undefined) {
      const contentError = validateBilingualContent(content);
      if (contentError) {
        response.status(400).json({ error: contentError });
        return;
      }
    }
    if (status === "published" && !lesson.content) {
      response.status(409).json({ error: "A lesson cannot be published before processing completes." });
      return;
    }

    try {
      const updated = await db.updateLesson(lesson.id, { ...lesson, title, description, content, status });
      response.json({ lesson: safeLesson(updated) });
    } catch (error) {
      next(error);
    }
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/instructor/lessons/:id/retry", requireInstructor, async (request, response, next) => {
    try {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson) {
      response.status(404).json({ error: "Lesson not found." });
      return;
    }
    if (lesson.status !== "failed") {
      response.status(409).json({ error: "Only failed lessons can be retried." });
      return;
    }

    await db.setStatus(lesson.id, "queued");
    await queue.enqueue(lesson.id);
    response.status(202).json({ lesson: safeLesson(await db.getLesson(lesson.id)) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/instructor/lessons/:id/regenerate", requireInstructor, async (request, response, next) => {
    try {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson) {
      response.status(404).json({ error: "Lesson not found." });
      return;
    }
    if (lesson.status !== "published") {
      response.status(409).json({ error: "Only published lessons can have their sections regenerated." });
      return;
    }
    if (!Array.isArray(lesson.transcript?.en) || lesson.transcript.en.length === 0) {
      response.status(409).json({ error: "This lesson has no saved transcript. Upload the video again to generate timed sections." });
      return;
    }
    if (lesson.content?.en?.sections?.every((section) =>
      Number.isFinite(section.startTime) && Number.isFinite(section.endTime)
    )) {
      response.status(409).json({ error: "This lesson already has timed sections." });
      return;
    }

    await db.setStatus(lesson.id, "queued");
    await queue.enqueue(lesson.id);
    response.status(202).json({ lesson: safeLesson(await db.getLesson(lesson.id)) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/learner/lessons/:id", async (request, response, next) => {
    try {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson || lesson.status !== "published") {
      response.status(404).json({ error: "Published lesson not found." });
      return;
    }
    if (auth) {
      const session = await auth.requireMembership(request);
      if (!session) {
        response.status(401).json({ error: "Authentication is required." });
        return;
      }
      if (db.pool) {
        const access = await db.pool.query(`
          SELECT c.id,c.ownership_type,c.organisation_id
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [lesson.id]);
        const course = access.rows[0];
        if (course?.ownership_type === "organisation") {
          const enrolled = await db.pool.query(`
            SELECT 1 FROM enrolments
            WHERE learner_id=$1 AND organisation_id=$2
              AND status='active'
              AND (course_id=$3 OR cohort_id IS NOT NULL)
            LIMIT 1
          `, [session.user_id,course.organisation_id,course.id]);
          if (!enrolled.rows.length) {
            response.status(403).json({ error: "Lesson media is not included in an active enrolment." });
            return;
          }
        }
      }
      if (db.pool) {
        const access = await db.pool.query(`
          SELECT c.id,c.ownership_type,c.organisation_id
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [lesson.id]);
        const course = access.rows[0];
        if (course?.ownership_type === "organisation") {
          const enrolled = await db.pool.query(`
            SELECT 1 FROM enrolments
            WHERE learner_id=$1 AND organisation_id=$2
              AND status='active'
              AND (course_id=$3 OR cohort_id IS NOT NULL)
            LIMIT 1
          `, [session.user_id,course.organisation_id,course.id]);
          if (!enrolled.rows.length) {
            response.status(403).json({ error: "Lesson is not included in an active enrolment." });
            return;
          }
        }
      }
    }
    response.json({
      lesson: {
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        courseId: lesson.course_id,
        content: lesson.content,
        transcript: lesson.transcript,
        subtitles: lesson.subtitles,
        videoUrl: `/api/learner/lessons/${lesson.id}/video`,
      },
    });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/learner/lessons", async (_request, response, next) => {
    try {
    const lessons = await db.listPublishedLessons();
    response.json({
      lessons: lessons.map((lesson) => ({
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        courseId: lesson.course_id,
        createdAt: lesson.created_at,
      })),
    });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/learner/lessons/:id/video", async (request, response, next) => {
    const lesson = await db.getLesson(request.params.id);
    if (!lesson || lesson.status !== "published") {
      response.status(404).json({ error: "Published lesson not found." });
      return;
    }
    if (auth) {
      const session = await auth.requireMembership(request);
      if (!session) {
        response.status(401).json({ error: "Authentication is required." });
        return;
      }
      if (db.pool) {
        const access = await db.pool.query(`
          SELECT c.id,c.ownership_type,c.organisation_id
          FROM lessons l
          LEFT JOIN modules m ON m.id=l.module_id
          LEFT JOIN courses c ON c.id=m.course_id
          WHERE l.id=$1
        `, [lesson.id]);
        const course = access.rows[0];
        if (course?.ownership_type === "organisation") {
          const enrolled = await db.pool.query(`
            SELECT 1 FROM enrolments
            WHERE learner_id=$1 AND organisation_id=$2
              AND status='active'
              AND (course_id=$3 OR cohort_id IS NOT NULL)
            LIMIT 1
          `, [session.user_id,course.organisation_id,course.id]);
          if (!enrolled.rows.length) {
            response.status(403).json({ error: "Lesson media is not included in an active enrolment." });
            return;
          }
        }
      }
    }
    const videoPath = path.resolve(lesson.video_path);
    if (!fs.existsSync(videoPath)) {
      response.status(404).json({ error: "Published lesson media not found." });
      return;
    }
    const stat = fs.statSync(videoPath);
    const range = request.headers.range;
    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("Content-Type", "video/mp4");
    if (!range) {
      response.setHeader("Content-Length", stat.size);
      fs.createReadStream(videoPath).pipe(response);
      return;
    }
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      response.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (!Number.isFinite(start) || start > end || start >= stat.size) {
      response.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
      return;
    }
    response.status(206);
    response.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
    response.setHeader("Content-Length", end - start + 1);
    fs.createReadStream(videoPath, { start, end }).pipe(response);
  });

  app.get("/api/learner/lessons/:id/subtitles/:language.vtt", async (request, response, next) => {
    const { id, language } = request.params;
    try {
    const lesson = await db.getLesson(id);
    if (!lesson || lesson.status !== "published" || !["en", "lg"].includes(language)) {
      response.status(404).json({ error: "Published subtitle track not found." });
      return;
    }
    if (auth) {
      const session = await auth.requireMembership(request);
      if (!session) {
        response.status(401).json({ error: "Authentication is required." });
        return;
      }
    }
    response.type("text/vtt").send(lesson.subtitles[language]);
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _request, response, _next) => {
    console.error(error);
    if (response.headersSent) {
      return;
    }
    response.status(500).json({ error: "The backend could not complete the request." });
  });

  return app;
}

function validateBilingualContent(content) {
  if (!content || typeof content !== "object" || !content.en || !content.lg) {
    return "Content must include English (en) and Luganda (lg) lessons.";
  }
  return validateLessonContent(content.en) || validateLessonContent(content.lg);
}
