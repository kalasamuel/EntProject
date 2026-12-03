import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import { validateLessonContent } from "./lesson-content.js";

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".webm"]);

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

  if (!title || title.length > 200) {
    return { error: "Title is required and must be 200 characters or fewer." };
  }
  if (description.length > 2000 || courseId.length > 200) {
    return { error: "Description or course ID exceeds its allowed length." };
  }
  return { title, description, courseId };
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
        response.json({
          id: session.user_id,
          email: session.email,
          name: session.display_name,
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
        await db.pool.query(
          "UPDATE users SET display_name=$2, updated_at=now() WHERE id=$1",
          [session.user_id, name],
        );
        response.json({ id: session.user_id, name });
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

      try {
        const now = new Date().toISOString();
        const lesson = await db.createLesson({
          id: crypto.randomUUID(),
          title: metadata.title,
          description: metadata.description,
          courseId: metadata.courseId,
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
    response.sendFile(path.resolve(lesson.video_path), (error) => {
      if (error && !response.headersSent) {
        next(error);
      }
    });
  });

  app.get("/api/learner/lessons/:id/subtitles/:language.vtt", async (request, response, next) => {
    const { id, language } = request.params;
    try {
    const lesson = await db.getLesson(id);
    if (!lesson || lesson.status !== "published" || !["en", "lg"].includes(language)) {
      response.status(404).json({ error: "Published subtitle track not found." });
      return;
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
