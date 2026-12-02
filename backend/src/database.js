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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS lessons_status_updated
      ON lessons(status, updated_at);
  `);

  const insert = connection.prepare(`
    INSERT INTO lessons
      (id, title, description, course_id, video_path, status, created_at, updated_at)
    VALUES
      (@id, @title, @description, @courseId, @videoPath, @status, @createdAt, @updatedAt)
  `);
  const selectById = connection.prepare("SELECT * FROM lessons WHERE id = ?");
  const selectAll = connection.prepare("SELECT * FROM lessons ORDER BY created_at DESC");
  const updateStatus = connection.prepare(`
    UPDATE lessons SET status = ?, error = ?, updated_at = ? WHERE id = ?
  `);
  const complete = connection.prepare(`
    UPDATE lessons
    SET status = 'published', content_json = ?, transcript_json = ?,
        subtitles_json = ?, error = NULL, updated_at = ?
    WHERE id = ?
  `);
  const updateDetails = connection.prepare(`
    UPDATE lessons
    SET title = ?, description = ?, content_json = ?, status = ?, updated_at = ?
    WHERE id = ?
  `);

  return {
    createLesson(lesson) {
      insert.run(lesson);
      return mapLesson(selectById.get(lesson.id));
    },
    getLesson(id) {
      return mapLesson(selectById.get(id));
    },
    listLessons() {
      return selectAll.all().map(mapLesson);
    },
    listQueuedLessons() {
      return connection.prepare("SELECT id FROM lessons WHERE status = 'queued'").all();
    },
    requeueInterruptedLessons() {
      connection.prepare(`
        UPDATE lessons
        SET status = 'queued', error = NULL, updated_at = ?
        WHERE status IN ('transcribing', 'generating', 'translating')
      `).run(new Date().toISOString());
    },
    setStatus(id, status, error = null) {
      updateStatus.run(status, error, new Date().toISOString(), id);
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
