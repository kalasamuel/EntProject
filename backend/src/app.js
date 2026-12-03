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

  function hashForInvite(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
  }
  const supplied = Buffer.from(header.slice(7));
  const actual = Buffer.from(expected);
  return supplied.length === actual.length && crypto.timingSafeEqual(supplied, actual);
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
