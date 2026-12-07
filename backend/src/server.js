import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDatabase } from "./database.js";
import { createPostgresDatabase } from "./postgres-database.js";
import { createJobQueue } from "./job-queue.js";
import { createLessonPipeline } from "./pipeline.js";
import { createGeminiProvider } from "./providers/gemini.js";
import { createGeminiTranslateProvider } from "./providers/gemini-translate.js";
import { createGoogleTranslateProvider } from "./providers/google-translate.js";
import { createSunbirdTranslateProvider } from "./providers/sunbird-translate.js";
import { createTranslationRouter } from "./providers/translation-router.js";
import { createTranscriber } from "./providers/transcriber.js";
import { createAuth } from "./auth.js";
import { createEmailDelivery } from "./email.js";
import { createNotificationService } from "./notifications.js";
import { runMigrations } from "./migrations.js";
import { createMediaStorage } from "./media-storage.js";
import { createStaticSite } from "./static-site.js";
import express from "express";

// Tests pass `db` (a throwaway schema), `queue` and `email` (recorders) to replace the defaults,
// and `providers` ({ transcriber, generator, translator }) to replace the AI services.
export async function createBackend(config, {
  db: existingDb,
  queue: existingQueue,
  email: existingEmail,
  mediaStorage: existingMediaStorage,
  providers = {},
  runMigrations: shouldRunMigrations = true,
} = {}) {
  const mediaStorage = existingMediaStorage || createMediaStorage(config);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(mediaStorage.stagingDir, { recursive: true });
  const db = existingDb || (config.databaseUrl
    ? createPostgresDatabase(config.databaseUrl)
    : createDatabase(config.databasePath));
  if (shouldRunMigrations) {
    await runMigrations(db.pool);
  }
  const translator = providers.translator || createTranslationRouter({
    lugandaProvider: createGeminiTranslateProvider(config),
    otherLanguageProvider: config.sunbirdApiKey
      ? createSunbirdTranslateProvider(config)
      : config.googleTranslateApiKey
        ? createGoogleTranslateProvider(config)
        : createGeminiTranslateProvider(config),
  });
  const pipeline = createLessonPipeline({
    db,
    transcriber: providers.transcriber || createTranscriber(config),
    generator: providers.generator || createGeminiProvider(config),
    translator,
    mediaStorage,
    maxProcessingChars: config.maxProcessingChars,
  });
  const email = existingEmail || createEmailDelivery(config);
  const auth = createAuth({ config, pool: db.pool, email });
  const notifications = createNotificationService({ pool: db.pool, email });
  const mediaProcessingEnabled = config.nodeEnv !== "production"
    || config.childMediaProcessingEnabled === true;
  const queue = existingQueue || createJobQueue({
    db,
    pipeline,
    enabled: mediaProcessingEnabled,
    onFailure: async (lessonId) => {
      const lesson = await db.getLesson(lessonId);
      if (!lesson) throw new Error("Failed lesson was not found for notification.");
      const notification = {
        title: "Lesson processing failed",
        body: `Processing failed for "${lesson.title}". Open the lesson workspace to review the error and retry.`,
        eventType: "ai_processing_failed",
        destination: "/pages/instructor/dashboard.html",
        dedupeKey: `ai-processing-failed:${lesson.id}:${lesson.updated_at || "latest"}`,
      };
      if (lesson.created_by) {
        await notifications.notifyUser({
          ...notification,
          userId: lesson.created_by,
          organisationId: lesson.organisation_id || null,
        });
      }
      if (lesson.organisation_id) {
        await notifications.notifyOrganisationRoles({
          ...notification,
          organisationId: lesson.organisation_id,
          roles: ["organisation_admin"],
        });
      } else {
        await notifications.notifyPlatformAdmins(notification);
      }
    },
  });
  Promise.resolve(db.requeueInterruptedLessons()).catch((error) => {
    const code = typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
      ? error.code
      : "REQUEUE_FAILED";
    console.error("interrupted_lesson_requeue_failed", { code });
  });
  const app = createApp({
    config,
    db,
    queue,
    auth,
    email,
    mediaStorage,
    notificationService: notifications,
    translator,
  });
  return { app, db, queue, auth, mediaStorage };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = fileURLToPath(new URL("../.env", import.meta.url));
  if (fs.existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }

  const config = loadConfig();
  const { app, db, queue } = await createBackend(config, {
    // Production migrations run once in the Compose migration service before
    // this process starts. Local development retains automatic migrations.
    runMigrations: config.nodeEnv !== "production",
  });
  let site = app;
  if (config.frontendDist) {
    site = express();
    site.disable("x-powered-by");
    site.use(createStaticSite(config.frontendDist));
    site.use(app);
  }
  const server = site.listen(config.port, config.host, () => {
    console.log(`EdTech backend listening on http://${config.host}:${config.port}`);
  });
  if (config.nodeEnv !== "production" || config.childMediaProcessingEnabled === true) {
    queue.resumeQueued();
  }

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
