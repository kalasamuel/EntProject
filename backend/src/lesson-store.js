import { languagesNeedingOwnApproval } from "./languages.js";

// Scalar subqueries come back as JSON text on SQLite and as objects on PostgreSQL.
function parseJson(value) {
  return typeof value === "string" ? JSON.parse(value) : value ?? null;
}

function mapLesson(row) {
  if (!row) return null;
  const inputMetadata = parseJson(row.input_metadata_json) || {};
  const content = parseJson(row.content_json);
  const generationContent = parseJson(row.generation_content_json);
  const translationCheckpoints = generationContent && typeof generationContent === "object"
    ? generationContent._translationCheckpoints || {}
    : {};
  if (content && typeof content === "object") delete content._translationCheckpoints;
  const lesson = {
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
    video_storage_key: row.video_storage_key,
    video_content_type: row.video_content_type,
    video_size_bytes: row.video_size_bytes,
    has_unpublished_changes: Boolean(row.latest_version_id)
      && row.latest_version_id !== row.published_lesson_version_id,
    review: row.latest_version_id ? {
      version: row.latest_version,
      status: row.latest_editorial_status,
      live: row.latest_status === "published"
        && row.latest_version_id === row.published_lesson_version_id,
      englishApproved: Boolean(row.latest_english_approved_at),
      translationsApproved: Boolean(row.latest_luganda_approved_at),
      lugandaApproved: Boolean(row.latest_luganda_approved_at),
      // Languages approved one by one (not Luganda), keyed by code.
      languageApprovals: Object.fromEntries(languagesNeedingOwnApproval(content).map((language) => [
        language,
        (parseJson(row.latest_language_approvals) || []).includes(language),
      ])),
      changesRequested: ["changes_requested", "rejected"].includes(row.latest_editorial_status)
        ? row.latest_review_comment || ""
        : null,
    } : null,
    video_path: row.video_path,
    status: row.status,
    content,
    transcript: parseJson(row.transcript_json),
    subtitles: parseJson(row.subtitles_json),
    target_languages: Array.isArray(inputMetadata.targetLanguages)
      ? inputMetadata.targetLanguages
      : ["lg"],
    error: row.error,
    failed_stage: row.failed_stage,
    progress: row.progress,
    progress_message: row.progress_message,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  Object.defineProperty(lesson, "translationCheckpoints", {
    value: translationCheckpoints,
  });
  return lesson;
}

// The newest version's review state, joined as lv on l.
const LATEST_VERSION_JOIN = `
  LEFT JOIN lesson_versions lv ON lv.id=(
    SELECT id FROM lesson_versions WHERE lesson_id=l.id ORDER BY version DESC LIMIT 1
  )`;
const LATEST_VERSION_COLUMNS = `
  lv.id AS latest_version_id, lv.version AS latest_version,
  lv.status AS latest_status, lv.editorial_status AS latest_editorial_status,
  lv.english_approved_at AS latest_english_approved_at,
  lv.luganda_approved_at AS latest_luganda_approved_at,
  (
    SELECT json_agg(lla.language) FROM lesson_language_approvals lla
    WHERE lla.lesson_version_id=lv.id
  ) AS latest_language_approvals,
  (
    SELECT cr.comments FROM content_reviews cr
    WHERE cr.lesson_version_id=lv.id AND cr.decision IN ('changes_requested','rejected')
    ORDER BY cr.created_at DESC LIMIT 1
  ) AS latest_review_comment`;
const TARGET_LANGUAGE_COLUMN = `(
  SELECT input_metadata_json FROM processing_jobs
  WHERE lesson_id=l.id
  ORDER BY created_at DESC LIMIT 1
) AS input_metadata_json`;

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
        if (lesson.videoPath || lesson.videoStorageKey) {
          const storageKey = lesson.videoStorageKey || `lesson://${lesson.id}/source-video`;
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
            lesson.videoOriginalPath ?? lesson.videoPath ?? null,
            lesson.videoContentType || "application/octet-stream",
            lesson.videoSizeBytes ?? null,
            lesson.videoChecksumSha256 ?? null,
          ]);
          mediaId = mediaResult.rows[0].id;
        }

        await client.query(`
          INSERT INTO processing_jobs
            (lesson_id, source_media_id, status, stage, progress, progress_message, job_type,
             idempotency_key, input_metadata_json)
          VALUES ($1, $2, 'queued', 'queued', 0, 'Queued for processing',
                  'lesson_generation', $3, $4::jsonb)
        `, [
          lesson.id,
          mediaId,
          `lesson-generation:${lesson.id}`,
          JSON.stringify({ targetLanguages: lesson.targetLanguages || ["lg"] }),
        ]);
        await client.query("COMMIT");
        return mapLesson({
          ...result.rows[0],
          input_metadata_json: JSON.stringify({
            targetLanguages: lesson.targetLanguages || ["lg"],
          }),
        });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    // A written lesson with no video and no AI processing. It starts as a draft
    // or, for prepared content, already waiting for review.
    async createTextLesson({ id = crypto.randomUUID(), moduleId, title, description = "", content, createdBy = null,
      editorialStatus = "draft", provenance = {} }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const moduleResult = await client.query(`
          SELECT m.course_id,c.organisation_id,
                 (SELECT COALESCE(max(position),-1)+1 FROM lessons WHERE module_id=m.id) AS next_position
          FROM modules m
          JOIN courses c ON c.id=m.course_id
          WHERE m.id=$1
        `, [moduleId]);
        if (!moduleResult.rows.length) {
          throw new Error("A valid course module is required.");
        }
        const moduleRow = moduleResult.rows[0];
        const now = new Date().toISOString();
        await client.query(`
          INSERT INTO lessons
            (id, organisation_id, module_id, course_id, title, description, status, editorial_status,
             progress, progress_message, position, created_at, updated_at, created_by)
          VALUES ($1, $2, $3::uuid, $4::uuid, $5, $6, 'processing_complete', $7, 100, '', $8, $9, $9, $10)
        `, [id, moduleRow.organisation_id, moduleId, moduleRow.course_id, title, description,
          editorialStatus, moduleRow.next_position, now, createdBy]);
        await client.query(`
          INSERT INTO lesson_versions
            (lesson_id, version, status, editorial_status, content_json, provenance_json, created_by)
          VALUES ($1, 1, 'draft', $2, $3::jsonb, $4::jsonb, $5)
        `, [id, editorialStatus, JSON.stringify(content), JSON.stringify(provenance), createdBy]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return store.getLesson(id);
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
      // An edited version is saved without a new processing job, so for
      // learners the transcript and subtitles come from the published
      // version's job when it has one, otherwise from the newest job.
      const media = (column) => `(
          SELECT gv.${column}
          FROM generation_versions gv
          JOIN processing_jobs pj ON pj.id = gv.job_id
          WHERE pj.lesson_id = l.id
          ORDER BY CASE WHEN $2::boolean=true AND pj.lesson_version_id=l.published_lesson_version_id THEN 0 ELSE 1 END,
                   gv.created_at DESC
          LIMIT 1
        )`;
      const result = await pool.query(`
        SELECT l.*,
               COALESCE(
                 (
                   SELECT lv.content_json
                   FROM lesson_versions lv
                   WHERE lv.lesson_id=l.id
                     AND ($2::boolean=false OR lv.id=l.published_lesson_version_id)
                     AND ($2::boolean=false OR lv.status='published')
                   ORDER BY lv.version DESC
                   LIMIT 1
                 ),
                 ${generation("content_json")}
               ) AS content_json,
               ${generation("content_json")} AS generation_content_json,
               ${LATEST_VERSION_COLUMNS},
               ${TARGET_LANGUAGE_COLUMN},
               (SELECT c.title FROM courses c WHERE c.id=l.course_id) AS course_title,
               (SELECT m.title FROM modules m WHERE m.id=l.module_id) AS module_title,
               ${media("transcript_json")} AS transcript_json,
               ${media("subtitles_json")} AS subtitles_json,
               (
                 SELECT original_path FROM lesson_media
                 WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
               ) AS video_path,
               (
                 SELECT storage_key FROM lesson_media
                 WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
               ) AS video_storage_key,
               (
                 SELECT content_type FROM lesson_media
                 WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
               ) AS video_content_type,
               (
                 SELECT size_bytes FROM lesson_media
                 WHERE lesson_id = l.id AND media_type = 'video' ORDER BY created_at ASC LIMIT 1
               ) AS video_size_bytes
        FROM lessons l
        ${LATEST_VERSION_JOIN}
        WHERE l.id=$1
          AND ($2::boolean=false OR (l.status='published' AND l.published_lesson_version_id IS NOT NULL))
      `, [id, options.publishedOnly === true]);
      return mapLesson(result.rows[0]);
    },
    async getPublishedLesson(id) {
      return store.getLesson(id, { publishedOnly: true });
    },
    // organisationIds limits the list; omit it to list every lesson.
    // platformOnly lists the lessons in platform courses, in course order.
    async listLessons({ organisationIds, platformOnly = false } = {}) {
      if (organisationIds && !organisationIds.length) return [];
      const filter = platformOnly
        ? "WHERE c.ownership_type='platform'"
        : organisationIds
          ? `WHERE l.organisation_id IN (${organisationIds.map((_id, index) => `$${index + 1}`).join(",")})`
          : "";
      const result = await pool.query(`
        SELECT l.*, ${LATEST_VERSION_COLUMNS}, ${TARGET_LANGUAGE_COLUMN},
               lv.content_json,
               (
                 SELECT gv.transcript_json
                 FROM generation_versions gv
                 JOIN processing_jobs pj ON pj.id=gv.job_id
                 WHERE pj.lesson_id=l.id
                 ORDER BY gv.created_at DESC LIMIT 1
               ) AS transcript_json,
               c.title AS course_title, m.title AS module_title
        FROM lessons l
        LEFT JOIN modules m ON m.id=l.module_id
        LEFT JOIN courses c ON c.id=m.course_id
        ${LATEST_VERSION_JOIN}
        ${filter}
        ORDER BY ${platformOnly ? "c.title, m.position, l.position" : "l.created_at DESC"}
      `, platformOnly ? [] : organisationIds || []);
      return result.rows.map(mapLesson);
    },
    async listPublishedLessons() {
      const result = await pool.query(
        `SELECT l.*,lv.content_json,${TARGET_LANGUAGE_COLUMN}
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
      const result = await pool.query(`
        INSERT INTO generation_versions (job_id,content_json,transcript_json)
        VALUES (
          (SELECT id FROM processing_jobs WHERE lesson_id=$1 ORDER BY created_at DESC LIMIT 1),
          '{}'::jsonb,$2::jsonb
        )
        ON CONFLICT (job_id) DO UPDATE SET transcript_json=EXCLUDED.transcript_json
        RETURNING id
      `, [id, JSON.stringify({ en: segments })]);
      if (!result.rows.length) {
        throw new Error("The lesson processing job could not be found for transcript checkpointing.");
      }
    },
    async saveEnglishLesson(id, lesson) {
      const result = await pool.query(`
        INSERT INTO generation_versions (job_id,content_json)
        VALUES (
          (SELECT id FROM processing_jobs WHERE lesson_id=$1 ORDER BY created_at DESC LIMIT 1),
          $2::jsonb
        )
        ON CONFLICT (job_id) DO UPDATE SET content_json=EXCLUDED.content_json
        RETURNING id
      `, [id, JSON.stringify({ en: lesson })]);
      if (!result.rows.length) {
        throw new Error("The lesson processing job could not be found for lesson checkpointing.");
      }
    },
    async saveTranslationCheckpoint(id, language, index, source, translated) {
      const result = await pool.query(`
        SELECT gv.id, gv.content_json
        FROM generation_versions gv
        JOIN processing_jobs pj ON pj.id = gv.job_id
        WHERE pj.lesson_id = $1
        ORDER BY gv.created_at DESC
        LIMIT 1
      `, [id]);
      if (!result.rows.length) {
        throw new Error("The lesson processing job could not be found for translation checkpointing.");
      }

      const content = parseJson(result.rows[0].content_json) || {};
      const checkpoints = content._translationCheckpoints || {};
      const languageCheckpoints = Array.isArray(checkpoints[language])
        ? checkpoints[language]
        : [];
      languageCheckpoints[index] = { source, translated };
      checkpoints[language] = languageCheckpoints;
      content._translationCheckpoints = checkpoints;

      await pool.query(
        "UPDATE generation_versions SET content_json=$2::jsonb WHERE id=$1",
        [result.rows[0].id, JSON.stringify(content)],
      );
    },
    async completeLesson(id, content, transcript, subtitles, translationProvider = "gemini") {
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
                 'draft','draft',$2::jsonb,$3::jsonb
          FROM lesson_versions
          WHERE lesson_id=$1
          ON CONFLICT DO NOTHING
          RETURNING id
        `, [id, JSON.stringify(content), JSON.stringify({
          transcript,
          subtitles,
          source: "whisper-transcript-pipeline",
          generatedAt: new Date().toISOString(),
        })]);
        let versionId = versionResult.rows[0]?.id;
        if (!versionId) {
          const existing = await client.query(
            "SELECT id FROM lesson_versions WHERE lesson_id=$1 AND status<>'published' ORDER BY version DESC LIMIT 1",
            [id],
          );
          versionId = existing.rows[0]?.id;
          await client.query(`
            UPDATE lesson_versions
            SET content_json=$2::jsonb,provenance_json=$3::jsonb,
                status='draft',editorial_status='draft'
            WHERE id=$1
          `, [versionId, JSON.stringify(content), JSON.stringify({ transcript, subtitles, source: "whisper-transcript-pipeline", generatedAt: new Date().toISOString() })]);
        }
        await client.query(`
          UPDATE lessons
          SET status='processing_complete', editorial_status='draft',
              error=NULL, failed_stage=NULL, progress=100,
              progress_message='AI processing complete; ready for the instructor to check',
              updated_at=now()
          WHERE id=$1
        `, [id]);
        await client.query(`
          UPDATE processing_jobs
          SET status='processing_complete',stage='processing_complete',progress=100,
              progress_message='AI processing complete; ready for the instructor to check',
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
          "UPDATE processing_jobs SET lesson_version_id=$2,model_name='gemini',provider_name=$3 WHERE id=$1",
          [jobId, versionId, translationProvider],
        );
        await client.query(`
          INSERT INTO ai_generation_provenance
            (job_id,lesson_version_id,source_video_id,transcript_segment_refs,
             generation_model,generation_timestamp,translation_model,
             translation_timestamp,glossary_version,translation_provider)
          SELECT pj.id,$2,pj.source_media_id,$3::jsonb,
                 pj.model_name,now(),pj.provider_name,now(),'phase32-approved-v1',pj.provider_name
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
    // Sends the newest version to the organisation's reviewers. Approvals it
    // already holds are kept, so it goes to whichever review is still missing.
    async submitForReview(id) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const latest = await client.query(
          "SELECT id, status, editorial_status FROM lesson_versions WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1",
          [id],
        );
        const version = latest.rows[0];
        if (!version) {
          throw Object.assign(new Error("This lesson has no content to review yet."), { status: 409 });
        }
        if (version.status === "published" || version.editorial_status === "approved") {
          throw Object.assign(new Error("This version is already approved. Edit the lesson to submit changes."), { status: 409 });
        }
        if (["pending_educational_review", "pending_language_review"].includes(version.editorial_status)) {
          throw Object.assign(new Error("This lesson is already waiting for review."), { status: 409 });
        }
        const updated = await client.query(`
          UPDATE lesson_versions SET editorial_status=CASE
            WHEN english_approved_at IS NULL THEN 'pending_educational_review'
            WHEN luganda_approved_at IS NULL THEN 'pending_language_review'
            ELSE 'approved'
          END
          WHERE id=$1
          RETURNING editorial_status
        `, [version.id]);
        await client.query(
          "UPDATE lessons SET editorial_status=$2, updated_at=now() WHERE id=$1",
          [id, updated.rows[0].editorial_status],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      return store.getLesson(id);
    },
    async close() {
      await pool.end();
    },
  };
  return store;
}
