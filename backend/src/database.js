import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

function mapLesson(row) {
  if (!row) {
    return null;
  }

  const {
    content_json: contentJson,
    transcript_json: transcriptJson,
    subtitles_json: subtitlesJson,
    ...fields
  } = row;
  return {
    ...fields,
    content: contentJson ? JSON.parse(contentJson) : null,
    transcript: transcriptJson ? JSON.parse(transcriptJson) : null,
    subtitles: subtitlesJson ? JSON.parse(subtitlesJson) : null,
  };
}

export function createDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const connection = new Database(databasePath);
  connection.pragma("journal_mode = WAL");
  connection.exec(`
    CREATE TABLE IF NOT EXISTS lessons (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      course_id TEXT NOT NULL DEFAULT '',
      video_path TEXT NOT NULL,
      status TEXT NOT NULL,
      content_json TEXT,
      transcript_json TEXT,
      subtitles_json TEXT,
      error TEXT,
      failed_stage TEXT,
      editorial_status TEXT NOT NULL DEFAULT 'draft',
      progress INTEGER NOT NULL DEFAULT 0,
      progress_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lessons_status_updated
      ON lessons(status, updated_at);
  `);
  const lessonColumns = connection.prepare("PRAGMA table_info(lessons)").all();
  if (!lessonColumns.some((column) => column.name === "progress")) {
    connection.exec("ALTER TABLE lessons ADD COLUMN progress INTEGER NOT NULL DEFAULT 0");
  }
  if (!lessonColumns.some((column) => column.name === "progress_message")) {
    connection.exec("ALTER TABLE lessons ADD COLUMN progress_message TEXT NOT NULL DEFAULT ''");
  }
  if (!lessonColumns.some((column) => column.name === "failed_stage")) {
    connection.exec("ALTER TABLE lessons ADD COLUMN failed_stage TEXT");
  }
  if (!lessonColumns.some((column) => column.name === "editorial_status")) {
    connection.exec("ALTER TABLE lessons ADD COLUMN editorial_status TEXT NOT NULL DEFAULT 'draft'");
  }

  const insert = connection.prepare(`
    INSERT INTO lessons
      (id, title, description, course_id, video_path, status, progress_message, created_at, updated_at)
    VALUES
      (@id, @title, @description, @courseId, @videoPath, @status, @progressMessage, @createdAt, @updatedAt)
  `);
  const selectById = connection.prepare("SELECT * FROM lessons WHERE id = ?");
  const selectAll = connection.prepare("SELECT * FROM lessons ORDER BY created_at DESC");
  const selectPublished = connection.prepare(
    "SELECT * FROM lessons WHERE status = 'published' ORDER BY created_at DESC",
  );
  const updateStatus = connection.prepare(`
    UPDATE lessons
    SET status = ?, error = ?, progress = 0, progress_message = ?,
        failed_stage = CASE
          WHEN ? = 'failed' THEN ?
          WHEN ? = 'queued' THEN failed_stage
          ELSE NULL
        END,
        updated_at = ?
    WHERE id = ?
  `);
  const saveTranscript = connection.prepare(`
    UPDATE lessons SET transcript_json = ?, updated_at = ? WHERE id = ?
  `);
  const saveEnglishLesson = connection.prepare(`
    UPDATE lessons SET content_json = ?, updated_at = ? WHERE id = ?
  `);
  const complete = connection.prepare(`
    UPDATE lessons
    SET status = 'processing_complete', editorial_status = 'pending_educational_review',
        content_json = ?, transcript_json = ?,
        subtitles_json = ?, error = NULL, failed_stage = NULL, progress = 100,
        progress_message = 'Processing complete', updated_at = ?
    WHERE id = ?
  `);
  const updateDetails = connection.prepare(`
    UPDATE lessons
    SET title = ?, description = ?, content_json = ?, status = ?, updated_at = ?
    WHERE id = ?
  `);

  return {
    createLesson(lesson) {
      insert.run({ ...lesson, progressMessage: "Queued for processing" });
      return mapLesson(selectById.get(lesson.id));
    },
    getLesson(id) {
      return mapLesson(selectById.get(id));
    },
    getPublishedLesson(id) {
      const lesson = selectById.get(id);
      if (!lesson || lesson.status !== "published") {
        return null;
      }
      return mapLesson(lesson);
    },
    listLessons() {
      return selectAll.all().map(mapLesson);
    },
    listPublishedLessons() {
      return selectPublished.all().map(mapLesson);
    },
    listQueuedLessons() {
      return connection.prepare("SELECT id FROM lessons WHERE status = 'queued'").all();
    },
    requeueInterruptedLessons() {
      connection.prepare(`
        UPDATE lessons
        SET status = 'queued', error = NULL, progress = 0,
            progress_message = 'Queued for processing', updated_at = ?
        WHERE status IN ('transcribing', 'generating', 'translating')
      `).run(new Date().toISOString());
    },
    setStatus(id, status, error = null, failedStage = null) {
      const progressMessages = {
        queued: "Queued for processing",
        transcribing: "Loading Whisper and transcribing audio",
        generating: "Generating lesson sections and quiz",
        translating: "Translating lesson and transcript to Luganda",
        failed: error || "Processing failed",
      };
      updateStatus.run(
        status,
        error,
        progressMessages[status] || status,
        status,
        failedStage,
        status,
        new Date().toISOString(),
        id,
      );
    },
    setProgress(id, progress, message) {
      connection.prepare(`
        UPDATE lessons
        SET progress = ?, progress_message = ?, updated_at = ?
        WHERE id = ?
      `).run(progress, message, new Date().toISOString(), id);
    },
    saveEnglishTranscript(id, segments) {
      saveTranscript.run(
        JSON.stringify({ en: segments }),
        new Date().toISOString(),
        id,
      );
    },
    saveEnglishLesson(id, lesson) {
      saveEnglishLesson.run(
        JSON.stringify({ en: lesson }),
        new Date().toISOString(),
        id,
      );
    },
    completeLesson(id, content, transcript, subtitles) {
      complete.run(
        JSON.stringify(content),
        JSON.stringify(transcript),
        JSON.stringify(subtitles),
        new Date().toISOString(),
        id,
      );
    },
    updateLesson(id, lesson) {
      updateDetails.run(
        lesson.title,
        lesson.description,
        JSON.stringify(lesson.content),
        lesson.status,
        new Date().toISOString(),
        id,
      );
      return mapLesson(selectById.get(id));
    },
    close() {
      connection.close();
    },
  };
}
