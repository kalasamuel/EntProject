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

export function createApp({ config, db, queue }) {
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

  const requireInstructor = (request, response, next) => {
    if (!bearerTokenMatches(request.headers.authorization, config.instructorApiToken)) {
      response.status(401).json({ error: "Instructor authorization is required." });
      return;
    }
    next();
  };

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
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
