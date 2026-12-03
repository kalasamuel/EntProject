import pg from "pg";

const { Pool } = pg;

function mapLesson(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    course_id: row.course_id,
    video_path: row.video_path,
    status: row.status,
    content: row.content_json,
    transcript: row.transcript_json,
    subtitles: row.subtitles_json,
    error: row.error,
    failed_stage: row.failed_stage,
    progress: row.progress,
    progress_message: row.progress_message,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createPostgresDatabase(databaseUrl) {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required for PostgreSQL mode.");
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    max: Number(process.env.DB_POOL_MAX || 10),
  });

  return {
    pool,
    async createLesson(lesson) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await client.query(`
        INSERT INTO lessons
          (id, organisation_id, module_id, course_id, title, description, status, progress,
           progress_message, created_at, updated_at)
        VALUES ($1, NULL, NULLIF($2::text,'')::uuid, $3, $4, $5, 'queued', 0, 'Queued for processing', $6, $6)
        ON CONFLICT (id) DO NOTHING
        RETURNING *
      `, [lesson.id, lesson.moduleId || "", lesson.courseId || "", lesson.title, lesson.description || "", lesson.createdAt]);
        await client.query(`
          INSERT INTO processing_jobs
            (lesson_id, status, stage, progress, progress_message, job_type, idempotency_key)
          VALUES ($1, 'queued', 'queued', 0, 'Queued for processing',
                  'lesson_generation', $2)
        `, [lesson.id, `lesson-generation:${lesson.id}`]);
        await client.query("COMMIT");
        return mapLesson(result.rows[0]);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async getLesson(id) {
      const result = await pool.query(`
        SELECT l.*, lv.content_json,
               gv.transcript_json, gv.subtitles_json,
               lm.storage_key AS video_path
        FROM lessons l
        LEFT JOIN LATERAL (
          SELECT content_json
          FROM lesson_versions WHERE lesson_id = l.id ORDER BY version DESC LIMIT 1
        ) lv ON true
        LEFT JOIN LATERAL (
          SELECT transcript_json, subtitles_json
          FROM generation_versions gv
          JOIN processing_jobs pj ON pj.id = gv.job_id
          WHERE pj.lesson_id = l.id
          ORDER BY gv.created_at DESC LIMIT 1
        ) gv ON true
        LEFT JOIN LATERAL (
          SELECT storage_key FROM lesson_media
          WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
        ) lm ON true
        WHERE l.id = $1
      `, [id]);
      return mapLesson(result.rows[0]);
    },
    async listLessons() {
      const result = await pool.query("SELECT * FROM lessons ORDER BY created_at DESC");
      return result.rows.map(mapLesson);
    },
    async listPublishedLessons() {
      const result = await pool.query(
        "SELECT * FROM lessons WHERE status = 'published' ORDER BY created_at DESC",
      );
      return result.rows.map(mapLesson);
    },
    async listQueuedLessons() {
      const result = await pool.query("SELECT id FROM lessons WHERE status = 'queued'");
      return result.rows;
    },
    async requeueInterruptedLessons() {
      await pool.query(`
        UPDATE lessons
        SET status = 'queued', error = NULL, progress = 0,
            progress_message = 'Queued for processing', updated_at = now()
        WHERE status IN ('transcribing', 'generating', 'translating')
      `);
    },
    async setStatus(id, status, error = null, failedStage = null) {
      const messages = {
        queued: "Queued for processing",
        transcribing: "Loading Whisper and transcribing audio",
        generating: "Generating lesson sections and quiz",
        translating: "Translating lesson and transcript to Luganda",
        failed: error || "Processing failed",
      };
      await pool.query(`
        UPDATE lessons
        SET status = $2, error = $3,
            failed_stage = CASE WHEN $2 = 'failed' THEN $4 ELSE failed_stage END,
            progress = CASE WHEN $2 = 'failed' THEN progress ELSE 0 END,
            progress_message = $5, updated_at = now()
        WHERE id = $1
      `, [id, status, error, failedStage, messages[status] || status]);
      await pool.query(`
        UPDATE processing_jobs
        SET status=$2,stage=$3,progress=CASE WHEN $2='failed' THEN progress ELSE 0 END,
            progress_message=$4,error=$5,failed_stage=$6,last_error=$5,
            attempts=attempts+CASE WHEN $2='failed' THEN 1 ELSE 0 END,
            retry_eligible=CASE WHEN $2='failed' THEN true ELSE retry_eligible END,
            started_at=COALESCE(started_at,now()),
            completed_at=CASE WHEN $2 IN ('failed','processing_complete') THEN now() ELSE completed_at END,
            updated_at=now()
        WHERE lesson_id=$1
      `, [id,status,failedStage || status,messages[status] || status,error,failedStage]);
    },
    async setProgress(id, progress, message) {
      await pool.query(
        "UPDATE lessons SET progress=$2, progress_message=$3, updated_at=now() WHERE id=$1",
        [id, progress, message],
      );
      await pool.query(
        "UPDATE processing_jobs SET progress=$2,progress_message=$3,updated_at=now() WHERE lesson_id=$1",
        [id,progress,message],
      );
    },
    async saveEnglishTranscript(id, segments) {
      await pool.query(`
        INSERT INTO lesson_versions (lesson_id, version, content_json)
        VALUES ($1, 1, $2::jsonb)
        ON CONFLICT (lesson_id, version) DO UPDATE SET content_json = EXCLUDED.content_json
      `, [id, JSON.stringify({ en: { transcript: segments } })]);
    },
    async saveEnglishLesson(id, lesson) {
      await pool.query(`
        INSERT INTO lesson_versions (lesson_id, version, content_json)
        VALUES ($1, 1, $2::jsonb)
        ON CONFLICT (lesson_id, version) DO UPDATE SET content_json = EXCLUDED.content_json
      `, [id, JSON.stringify({ en: lesson })]);
    },
    async completeLesson(id, content, transcript, subtitles) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`
          INSERT INTO lesson_versions
            (lesson_id, version, status, editorial_status, content_json, provenance_json)
          VALUES ($1, 1, 'draft', 'pending_educational_review', $2::jsonb,
                  $3::jsonb)
          ON CONFLICT (lesson_id, version) DO UPDATE SET
            content_json = EXCLUDED.content_json,
            editorial_status = 'pending_educational_review',
            provenance_json = EXCLUDED.provenance_json
        `, [id, JSON.stringify(content), JSON.stringify({
          transcript,
          subtitles,
          source: "gemini-whisper-pipeline",
          generatedAt: new Date().toISOString(),
        })]);
        await client.query(`
          UPDATE lessons
          SET status='processing_complete', editorial_status='pending_educational_review',
              error=NULL, failed_stage=NULL, progress=100,
              progress_message='AI processing complete; pending human review',
              updated_at=now()
          WHERE id=$1
        `, [id]);
        await client.query(`
          UPDATE processing_jobs
          SET status='processing_complete',stage='processing_complete',progress=100,
              progress_message='AI processing complete; pending human review',
              completed_at=now(),retry_eligible=false,updated_at=now()
          WHERE lesson_id=$1
        `, [id]);
        await client.query(`
          INSERT INTO generation_versions
            (job_id, content_json, transcript_json, subtitles_json)
          SELECT id, $2::jsonb, $3::jsonb, $4::jsonb
          FROM processing_jobs WHERE lesson_id=$1
        `, [id, JSON.stringify(content), JSON.stringify(transcript), JSON.stringify(subtitles)]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async updateLesson(id, lesson) {
      await pool.query(`
        UPDATE lessons
        SET title=$2, description=$3, status=$4, updated_at=now()
        WHERE id=$1
      `, [id, lesson.title, lesson.description, lesson.status]);
      await pool.query(`
        INSERT INTO lesson_versions (lesson_id, version, content_json)
        VALUES ($1, 1, $2::jsonb)
        ON CONFLICT (lesson_id, version) DO UPDATE SET content_json = EXCLUDED.content_json
      `, [id, JSON.stringify(lesson.content)]);
      return this.getLesson(id);
    },
    async close() {
      await pool.end();
    },
  };
}
