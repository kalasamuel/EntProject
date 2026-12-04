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
import { createTranscriber } from "./providers/transcriber.js";
import { createAuth } from "./auth.js";
import { createEmailDelivery } from "./email.js";
import { runMigrations } from "./migrations.js";

// Tests pass `db` (a throwaway schema), `queue` and `email` (recorders) to replace the defaults.
export async function createBackend(config, { db: existingDb, queue: existingQueue, email: existingEmail } = {}) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = existingDb || (config.databaseUrl
    ? createPostgresDatabase(config.databaseUrl)
    : createDatabase(config.databasePath));
  await runMigrations(db.pool);
  const translator = config.googleTranslateApiKey
    ? createGoogleTranslateProvider(config)
    : createGeminiTranslateProvider(config);
  const pipeline = createLessonPipeline({
    db,
    transcriber: createTranscriber(config),
    generator: createGeminiProvider(config),
    translator,
    maxProcessingChars: config.maxProcessingChars,
  });
  const queue = existingQueue || createJobQueue({ db, pipeline });
  Promise.resolve(db.requeueInterruptedLessons()).catch((error) => {
    console.error(error);
  });
  const email = existingEmail || createEmailDelivery(config);
  const auth = createAuth({ config, pool: db.pool, email });
  const app = createApp({ config, db, queue, auth, email });
  return { app, db, queue, auth };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = fileURLToPath(new URL("../.env", import.meta.url));
  if (fs.existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }

  const config = loadConfig();
  const { app, db, queue } = await createBackend(config);
  const server = app.listen(config.port, config.host, () => {
    console.log(`EdTech backend listening on http://${config.host}:${config.port}`);
  });
  queue.resumeQueued();

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
