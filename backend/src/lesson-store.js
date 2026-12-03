import crypto from "node:crypto";
import fs from "node:fs";

// Scalar subqueries come back as JSON text on SQLite and as objects on PostgreSQL.
function parseJson(value) {
  return typeof value === "string" ? JSON.parse(value) : value ?? null;
}

function mapLesson(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    course_id: row.course_id,
    module_id: row.module_id,
    organisation_id: row.organisation_id,
    created_by: row.created_by,
    course_title: row.course_title,
    module_title: row.module_title,
    editorial_status: row.editorial_status,
    published_lesson_version_id: row.published_lesson_version_id,
    has_unpublished_changes: Boolean(row.latest_version_id)
      && row.latest_version_id !== row.published_lesson_version_id,
    video_path: row.video_path,
    status: row.status,
    content: parseJson(row.content_json),
    transcript: parseJson(row.transcript_json),
    subtitles: parseJson(row.subtitles_json),
    error: row.error,
    failed_stage: row.failed_stage,
    progress: row.progress,
    progress_message: row.progress_message,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// Lesson pipeline storage shared by the PostgreSQL and SQLite backends.
export function createLessonStore(pool) {
  const store = {
    async createLesson(lesson) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const moduleResult = await client.query(`
          SELECT m.id AS module_id,m.course_id,c.organisation_id,c.ownership_type
          FROM modules m
          JOIN courses c ON c.id=m.course_id
          WHERE m.id=$1
        `, [lesson.moduleId]);
        if (!moduleResult.rows.length) {
          throw new Error("A valid course module is required.");
        }
        const moduleRow = moduleResult.rows[0];
        if (lesson.courseId && lesson.courseId !== moduleRow.course_id) {
          throw new Error("The lesson course does not match the selected module.");
        }

        const result = await client.query(`
          INSERT INTO lessons
            (id, organisation_id, module_id, course_id, title, description, status, progress,
             progress_message, created_at, updated_at, created_by)
          VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, 'queued', 0, 'Queued for processing', $7, $7, $8)
          ON CONFLICT (id) DO NOTHING
          RETURNING *
        `, [
          lesson.id,
          moduleRow.ownership_type === "platform" ? (lesson.organisationId || moduleRow.organisation_id) : moduleRow.organisation_id,
          moduleRow.module_id,
          moduleRow.course_id,
          lesson.title,
          lesson.description || "",
          lesson.createdAt,
          lesson.createdBy || null,
        ]);

        let mediaId = null;
        if (lesson.videoPath) {
          const bytes = await fs.promises.readFile(lesson.videoPath);
          const storageKey = `lesson://${lesson.id}/source-video`;
          const mediaResult = await client.query(`
            INSERT INTO lesson_media
              (lesson_id,media_type,storage_key,original_path,content_type,size_bytes,checksum_sha256)
            VALUES ($1,'video',$2,$3,$4,$5,$6)
            ON CONFLICT (lesson_id,storage_key) DO UPDATE SET
              original_path=EXCLUDED.original_path,
              content_type=EXCLUDED.content_type,
              size_bytes=EXCLUDED.size_bytes,
              checksum_sha256=EXCLUDED.checksum_sha256
            RETURNING id
          `, [
            lesson.id,
            storageKey,
            lesson.videoPath,
            lesson.videoPath.toLowerCase().endsWith(".mp4") ? "video/mp4"
              : lesson.videoPath.toLowerCase().endsWith(".mov") ? "video/quicktime"
              : "video/webm",
            bytes.length,
            crypto.createHash("sha256").update(bytes).digest("hex"),
          ]);
          mediaId = mediaResult.rows[0].id;
        }

        await client.query(`
          INSERT INTO processing_jobs
            (lesson_id, source_media_id, status, stage, progress, progress_message, job_type, idempotency_key)
          VALUES ($1, $2, 'queued', 'queued', 0, 'Queued for processing',
                  'lesson_generation', $3)
        `, [lesson.id, mediaId, `lesson-generation:${lesson.id}`]);
        await client.query("COMMIT");
        return mapLesson(result.rows[0]);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async getLesson(id, options = {}) {
      const generation = (column) => `(
          SELECT gv.${column}
          FROM generation_versions gv
          JOIN processing_jobs pj ON pj.id = gv.job_id
          WHERE pj.lesson_id = l.id
            AND ($2::boolean=false OR pj.lesson_version_id=l.published_lesson_version_id)
          ORDER BY gv.created_at DESC LIMIT 1
        )`;
      const result = await pool.query(`
        SELECT l.*,
               (
                 SELECT lv.content_json
                 FROM lesson_versions lv
                 WHERE lv.lesson_id=l.id
                   AND ($2::boolean=false OR lv.id=l.published_lesson_version_id)
                   AND ($2::boolean=false OR lv.status='published')
                 ORDER BY lv.version DESC
                 LIMIT 1
               ) AS content_json,
               (SELECT lv.id FROM lesson_versions lv WHERE lv.lesson_id=l.id ORDER BY lv.version DESC LIMIT 1)
                 AS latest_version_id,
               (SELECT c.title FROM courses c WHERE c.id=l.course_id) AS course_title,
               (SELECT m.title FROM modules m WHERE m.id=l.module_id) AS module_title,
               ${generation("transcript_json")} AS transcript_json,
               ${generation("subtitles_json")} AS subtitles_json,
               (
                 SELECT original_path FROM lesson_media
                 WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
               ) AS video_path
        FROM lessons l
        WHERE l.id=$1
          AND ($2::boolean=false OR (l.status='published' AND l.published_lesson_version_id IS NOT NULL))
      `, [id, options.publishedOnly === true]);
      return mapLesson(result.rows[0]);
    },
    async getPublishedLesson(id) {
      return store.getLesson(id, { publishedOnly: true });
    },
    // organisationIds limits the list; omit it to list every lesson.
    async listLessons({ organisationIds } = {}) {
      if (organisationIds && !organisationIds.length) return [];
      const filter = organisationIds
        ? `WHERE organisation_id IN (${organisationIds.map((_id, index) => `$${index + 1}`).join(",")})`
        : "";
      const result = await pool.query(`SELECT * FROM lessons ${filter} ORDER BY created_at DESC`, organisationIds || []);
      return result.rows.map(mapLesson);
    },
    async listPublishedLessons() {
      const result = await pool.query(
        `SELECT l.*,lv.content_json
         FROM lessons l
         JOIN lesson_versions lv
           ON lv.id=l.published_lesson_version_id
          AND lv.lesson_id=l.id
          AND lv.status='published'
         WHERE l.status='published'
         ORDER BY l.updated_at DESC`,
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
        WHERE id=(SELECT id FROM processing_jobs WHERE lesson_id=$1 ORDER BY created_at DESC LIMIT 1)
      `, [id,status,failedStage || status,messages[status] || status,error,failedStage]);
    },
    async setProgress(id, progress, message) {
      await pool.query(
        "UPDATE lessons SET progress=$2, progress_message=$3, updated_at=now() WHERE id=$1",
        [id, progress, message],
      );
      await pool.query(
        `UPDATE processing_jobs
         SET progress=$2,progress_message=$3,updated_at=now()
         WHERE id=(SELECT id FROM processing_jobs WHERE lesson_id=$1 ORDER BY created_at DESC LIMIT 1)`,
        [id,progress,message],
      );
    },
    async saveEnglishTranscript(id, segments) {
      await pool.query(`
        UPDATE lesson_versions lv
        SET content_json=$2::jsonb
        WHERE lv.id=(
          SELECT id FROM lesson_versions
          WHERE lesson_id=$1 AND status<> 'published'
          ORDER BY version DESC LIMIT 1
        )
      `, [id, JSON.stringify({ en: { transcript: segments } })]);
    },
    async saveEnglishLesson(id, lesson) {
      await pool.query(`
        UPDATE lesson_versions lv
        SET content_json=$2::jsonb
        WHERE lv.id=(
          SELECT id FROM lesson_versions
          WHERE lesson_id=$1 AND status<> 'published'
          ORDER BY version DESC LIMIT 1
        )
      `, [id, JSON.stringify({ en: lesson })]);
    },
    async completeLesson(id, content, transcript, subtitles) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const jobResult = await client.query(
          "SELECT id FROM processing_jobs WHERE lesson_id=$1 ORDER BY created_at DESC LIMIT 1",
          [id],
        );
        if (!jobResult.rows.length) {
          throw new Error("The lesson processing job could not be found.");
        }
        const jobId = jobResult.rows[0].id;
        const versionResult = await client.query(`
          INSERT INTO lesson_versions
            (lesson_id, version, status, editorial_status, content_json, provenance_json)
          SELECT $1, COALESCE(max(version),0)+1,
                 'draft','pending_educational_review',$2::jsonb,$3::jsonb
          FROM lesson_versions
          WHERE lesson_id=$1
          ON CONFLICT DO NOTHING
          RETURNING id
        `, [id, JSON.stringify(content), JSON.stringify({
          transcript,
          subtitles,
          source: "gemini-whisper-pipeline",
          generatedAt: new Date().toISOString(),
        })]);
        let versionId = versionResult.rows[0]?.id;
        if (!versionId) {
          const existing = await client.query(
            "SELECT id FROM lesson_versions WHERE lesson_id=$1 AND editorial_status='pending_educational_review' ORDER BY version DESC LIMIT 1",
            [id],
          );
          versionId = existing.rows[0]?.id;
          await client.query(`
            UPDATE lesson_versions
            SET content_json=$2::jsonb,provenance_json=$3::jsonb,
                status='draft',editorial_status='pending_educational_review'
            WHERE id=$1
          `, [versionId, JSON.stringify(content), JSON.stringify({ transcript, subtitles, source: "gemini-whisper-pipeline", generatedAt: new Date().toISOString() })]);
        }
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
          WHERE id=$1
        `, [jobId]);
        await client.query(`
          INSERT INTO generation_versions
            (job_id, content_json, transcript_json, subtitles_json)
          VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb)
          ON CONFLICT (job_id) DO UPDATE SET
              content_json=EXCLUDED.content_json,
              transcript_json=EXCLUDED.transcript_json,
              subtitles_json=EXCLUDED.subtitles_json
        `, [jobId, JSON.stringify(content), JSON.stringify(transcript), JSON.stringify(subtitles)]);
        await client.query(
          "UPDATE processing_jobs SET lesson_version_id=$2,model_name='gemini',provider_name='gemini' WHERE id=$1",
          [jobId, versionId],
        );
        await client.query(`
          INSERT INTO ai_generation_provenance
            (job_id,lesson_version_id,source_video_id,transcript_segment_refs,
             generation_model,generation_timestamp,translation_model,
             translation_timestamp,glossary_version)
          SELECT pj.id,$2,pj.source_media_id,$3::jsonb,
                 pj.model_name,now(),pj.provider_name,now(),'phase32-approved-v1'
          FROM processing_jobs pj WHERE pj.id=$1
          ON CONFLICT DO NOTHING
        `, [jobId, versionId, JSON.stringify(transcript.en || [])]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    // Saves instructor edits. Content changes become a new draft version; the
    // published version stays live until the lesson is published again.
    async saveDraft(id, { title, description, content, userId }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "UPDATE lessons SET title=$2, description=$3, updated_at=now() WHERE id=$1",
          [id, title, description],
        );
        if (content !== undefined) {
          await client.query(`
            INSERT INTO lesson_versions (lesson_id, version, status, editorial_status, content_json, created_by)
            SELECT $1, COALESCE(max(version), 0)+1, 'draft', 'draft', $2::jsonb, $3
            FROM lesson_versions WHERE lesson_id=$1
          `, [id, JSON.stringify(content), userId]);
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return store.getLesson(id);
    },
    // An instructor publishing their own lesson signs off both languages.
    async publishLatest(id, userId) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const latest = await client.query(
          "SELECT id, status, content_json FROM lesson_versions WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1",
          [id],
        );
        const version = latest.rows[0];
        if (!version) {
          throw Object.assign(new Error("This lesson has no content to publish yet."), { status: 409 });
        }
        if (version.status !== "published") {
          await client.query(
            "UPDATE lesson_versions SET status='archived' WHERE lesson_id=$1 AND status='published'",
            [id],
          );
          await client.query(`
            UPDATE lesson_versions SET
              status='published', editorial_status='published',
              english_approved_at=now(), luganda_approved_at=now(),
              english_reviewer_id=$2, luganda_reviewer_id=$2,
              publisher_id=$2, published_at=now()
            WHERE id=$1
          `, [version.id, userId]);
          await client.query(`
            INSERT INTO publication_records (lesson_version_id, published_by, authorised_by, approval_snapshot)
            VALUES ($1, $2, $2, $3::jsonb)
          `, [version.id, userId, JSON.stringify({ mode: "instructor", reviewedBy: userId })]);
        }
        await client.query(`
          UPDATE lessons SET status='published', editorial_status='published',
            published_lesson_version_id=$2, updated_at=now()
          WHERE id=$1
        `, [id, version.id]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return store.getLesson(id);
    },
    async unpublish(id) {
      await pool.query("UPDATE lessons SET status='unpublished', updated_at=now() WHERE id=$1", [id]);
      return store.getLesson(id);
    },
    async close() {
      await pool.end();
    },
  };
  return store;
}
