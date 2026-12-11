import { canTeachLesson } from "../class-lessons.js";
import { canOpenLesson, hideQuizAnswers, scoreQuiz } from "../learner-lessons.js";
import { SUNBIRD_TARGET_LANGUAGES } from "../providers/sunbird-translate.js";
import { createSessionGuard, handleRouteError, httpError } from "./access.js";

const LUGANDA_COMPUTER_VIDEO_FILES = Object.freeze({
  "fc61a3e1-03a9-43d0-989f-361178e2f299": "Computer-01_Wasswa_Luganda_DRAFT.mp4",
  "15e63ba8-dff9-4fc7-9841-4dbe9b579cf7": "Computer-02_Wasswa_Luganda_DRAFT.mp4",
  "2364a517-7777-41d6-aa51-c320ee7c471f": "Computer-03_Wasswa_Luganda_DRAFT.mp4",
  "8ba56f4f-7470-42f4-bbc7-6dafb3c08f82": "Computer-04_Wasswa_Luganda_DRAFT.mp4",
  "c930a2ad-67d7-40a8-858e-e4c7b3e435f5": "Computer-05_Wasswa_Luganda_DRAFT.mp4",
  "895f09e0-7d3b-4511-aa56-e232273297d8": "Computer-06_Wasswa_Luganda_DRAFT.mp4",
  "fc6fa80a-4aa7-4fdb-8a65-c3808ae9876b": "Computer-07_Wasswa_Luganda_DRAFT.mp4",
  "27c873d3-8550-4fbd-956d-0eb2453a9bd0": "Computer-08_Wasswa_Luganda_DRAFT.mp4",
  "d211ca3e-5e58-496b-936e-f26fb2906b24": "Computer-09_Wasswa_Luganda_DRAFT.mp4",
});
const LUGANDA_COMPUTER_VIDEO_BASE_URL =
  "https://pub-735aa787016c48c6ae2320879efeac28.r2.dev/r2-video-upload/computer%20fundamentals/";

function lugandaComputerVideoUrl(lessonId) {
  const filename = LUGANDA_COMPUTER_VIDEO_FILES[lessonId];
  return filename ? `${LUGANDA_COMPUTER_VIDEO_BASE_URL}${encodeURIComponent(filename)}` : null;
}

function pipeMedia(stream, response, next) {
  stream.once("error", (error) => {
    if (response.headersSent) response.destroy(error);
    else next(error);
  });
  stream.pipe(response);
}

export function registerLearnerLessonRoutes(app, { db, auth, quizAttempts, mediaStorage }) {
  const requireSession = createSessionGuard(auth);

  // Sends 401/404 itself and returns null when the learner cannot open the lesson.
  async function openLesson(request, response) {
    const session = await requireSession(request, response);
    if (!session) return null;
    const lesson = await db.getPublishedLesson(request.params.id);
    if (!lesson || !await canOpenLesson(db.pool, session, lesson)) {
      response.status(404).json({ error: "Published lesson not found." });
      return null;
    }
    return { session, lesson };
  }

  // The published lessons either side of this one in its module that the learner can also open.
  async function neighbours(session, lesson) {
    const siblings = await db.pool.query(`
      SELECT l.id,l.title,l.position
      FROM lessons l
      JOIN lessons current_lesson ON current_lesson.id=$1
      WHERE l.module_id=current_lesson.module_id
        AND l.status='published'
        AND l.published_lesson_version_id IS NOT NULL
      ORDER BY l.position, l.created_at
    `, [lesson.id]);
    const visible = [];
    for (const row of siblings.rows) {
      const sibling = row.id === lesson.id ? lesson : await db.getPublishedLesson(row.id);
      if (sibling && (row.id === lesson.id || await canOpenLesson(db.pool, session, sibling))) {
        visible.push({ id: row.id, title: row.title, position: row.position });
      }
    }
    const index = visible.findIndex((row) => row.id === lesson.id);
    return {
      previousLesson: index > 0 ? visible[index - 1] : null,
      nextLesson: index >= 0 && index + 1 < visible.length ? visible[index + 1] : null,
    };
  }

  app.get("/api/learner/lessons", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      // The class's course lessons in course order, then extra lessons the
      // lecturer added, newest first.
      const [courseLessons, extraLessons] = await Promise.all([
        db.pool.query(`
          SELECT l.id, l.title, l.description, l.course_id, l.created_at, l.updated_at,
                 c.id AS class_id, c.title AS class_title, s.opens_at AS assigned_at
          FROM class_members m
          JOIN classes c ON c.id=m.class_id AND c.status='active'
          JOIN modules mo ON mo.course_id=c.course_id
          JOIN lessons l ON l.module_id=mo.id
          LEFT JOIN class_lesson_settings s ON s.class_id=c.id AND s.lesson_id=l.id
          WHERE m.learner_id=$1 AND m.status='active'
            AND l.status='published' AND l.published_lesson_version_id IS NOT NULL
            AND s.hidden IS NOT TRUE AND (s.opens_at IS NULL OR s.opens_at <= now())
          ORDER BY c.title, mo.position, l.position, l.created_at
        `, [session.user_id]),
        db.pool.query(`
          SELECT l.id, l.title, l.description, l.course_id, l.created_at, l.updated_at,
                 c.id AS class_id, c.title AS class_title, cl.assigned_at
          FROM class_members m
          JOIN classes c ON c.id=m.class_id AND c.status='active'
          JOIN class_lessons cl ON cl.class_id=c.id
          JOIN lessons l ON l.id=cl.lesson_id
          WHERE m.learner_id=$1 AND m.status='active'
            AND l.status='published' AND l.published_lesson_version_id IS NOT NULL
          ORDER BY cl.assigned_at DESC
        `, [session.user_id]),
      ]);
      const lessons = new Map();
      for (const row of [...courseLessons.rows, ...extraLessons.rows]) {
        if (!lessons.has(row.id)) {
          lessons.set(row.id, {
            id: row.id,
            title: row.title,
            description: row.description,
            courseId: row.course_id,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            assignedAt: row.assigned_at,
            classes: [],
            bestScore: null,
          });
        }
        const entry = lessons.get(row.id);
        if (!entry.classes.some((item) => item.id === row.class_id)) {
          entry.classes.push({ id: row.class_id, title: row.class_title });
        }
      }
      const scores = await quizAttempts.bestScores([...lessons.keys()], [session.user_id]);
      for (const score of scores) {
        lessons.get(score.lessonId).bestScore = { percentage: score.bestPercentage, attempts: score.attempts };
      }
      response.json({ lessons: [...lessons.values()] });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/learner/lessons/:id", async (request, response, next) => {
    try {
      const opened = await openLesson(request, response);
      if (!opened) return;
      const { session, lesson } = opened;
      const { best, attempts } = await quizAttempts.summary(lesson.id, session.user_id);
      const { previousLesson, nextLesson } = await neighbours(session, lesson);
      const videoRows = await db.pool.query(`
        SELECT language,storage_key FROM lesson_media
        WHERE lesson_id=$1 AND role='video' AND approved_at IS NOT NULL
        ORDER BY language
      `, [lesson.id]);
      // Resolve every approved language track through this authenticated route. It
      // can stream private app media or redirect public R2 URLs, and gives the
      // browser a stable same-origin URL on hosted deployments.
      const videoUrls = Object.fromEntries(videoRows.rows.map((row) => [
        row.language,
        `/api/learner/lessons/${encodeURIComponent(lesson.id)}/video?language=${encodeURIComponent(row.language)}`,
      ]));
      if (lugandaComputerVideoUrl(lesson.id)) {
        videoUrls.lg = `/api/learner/lessons/${encodeURIComponent(lesson.id)}/video?language=lg`;
      }
      const version = await db.pool.query(
        "SELECT version FROM lesson_versions WHERE id=$1",
        [lesson.published_lesson_version_id],
      );
      response.json({
        lesson: {
          id: lesson.id,
          title: lesson.title,
          description: lesson.description,
          courseId: lesson.course_id,
          content: hideQuizAnswers(lesson.content),
          transcript: lesson.transcript,
          subtitles: lesson.subtitles,
          videoUrls,
          contentVersion: String(version.rows[0]?.version || "0"),
          videoUrl: lesson.video_storage_key || lesson.video_path
            ? `/api/learner/lessons/${lesson.id}/video`
            : videoUrls.en || Object.values(videoUrls)[0] || null,
          quiz: { bestScore: best, attemptCount: attempts.length },
          previousLesson,
          nextLesson,
        },
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/learner/lessons/:id/quiz-attempts", async (request, response, next) => {
    try {
      const opened = await openLesson(request, response);
      if (!opened) return;
      const { session, lesson } = opened;
      const language = request.body?.language ?? "en";
      if (typeof language !== "string"
          || (language !== "en" && !Object.hasOwn(SUNBIRD_TARGET_LANGUAGES, language))
          || !Object.hasOwn(lesson.content || {}, language)) {
        throw httpError(400, "Choose a language included in this lesson.", "INVALID_LANGUAGE");
      }
      const quiz = lesson.content?.[language]?.quiz;
      if (!Array.isArray(quiz) || !quiz.length) throw httpError(409, "This lesson has no quiz.", "NO_QUIZ");
      const answers = request.body?.answers;
      if (!Array.isArray(answers) || answers.length !== quiz.length
          || answers.some((answer, index) => answer !== null
            && (!Number.isInteger(answer) || answer < 0 || answer >= quiz[index].options.length))) {
        throw httpError(400, `Send one answer index (or null) for each of the ${quiz.length} questions.`, "INVALID_ANSWERS");
      }
      const scored = scoreQuiz(quiz, answers);
      const attempt = await quizAttempts.record({
        lessonId: lesson.id,
        versionId: lesson.published_lesson_version_id,
        learnerId: session.user_id,
        language,
        answers,
        scored,
      });
      const { best, attempts } = await quizAttempts.summary(lesson.id, session.user_id);
      response.status(201).json({ attempt, results: scored.results, bestScore: best, attemptCount: attempts.length });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/learner/lessons/:id/quiz-attempts", async (request, response, next) => {
    try {
      const opened = await openLesson(request, response);
      if (!opened) return;
      const { best, attempts } = await quizAttempts.summary(opened.lesson.id, opened.session.user_id);
      response.json({ attempts, bestScore: best });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/learner/lessons/:id/video", async (request, response, next) => {
    try {
      const opened = await openLesson(request, response);
      if (!opened) return;
      const language = typeof request.query.language === "string" ? request.query.language : null;
      let videoKey = opened.lesson.video_path || opened.lesson.video_storage_key;
      if (language) {
        const media = await db.pool.query(`
          SELECT storage_key FROM lesson_media
          WHERE lesson_id=$1 AND role='video' AND language=$2 AND approved_at IS NOT NULL
          LIMIT 1
        `, [opened.lesson.id, language]);
        videoKey = language === "lg"
          ? lugandaComputerVideoUrl(opened.lesson.id) || media.rows[0]?.storage_key || null
          : media.rows[0]?.storage_key || null;
      }
      if (!videoKey) {
        response.status(404).json({ error: "Published lesson media not found." });
        return;
      }
      if (typeof videoKey === "string" && /^https:\/\//i.test(videoKey)) {
        response.redirect(302, videoKey);
        return;
      }
      if (request.query.signed === "1" && opened.lesson.video_storage_key) {
        const signedUrl = await mediaStorage.createSignedReadUrl(opened.lesson.video_storage_key);
        if (signedUrl) {
          response.redirect(302, signedUrl);
          return;
        }
      }
      const properties = await mediaStorage.getProperties(videoKey);
      const size = properties.sizeBytes;
      const range = request.headers.range;
      response.setHeader("Accept-Ranges", "bytes");
      response.setHeader(
        "Content-Type",
        properties.contentType || opened.lesson.video_content_type || "video/mp4",
      );
      if (!range) {
        response.setHeader("Content-Length", size);
        const { stream } = await mediaStorage.openReadStream(videoKey);
        pipeMedia(stream, response, next);
        return;
      }
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        response.status(416).setHeader("Content-Range", `bytes */${size}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (!Number.isFinite(start) || start > end || start >= size) {
        response.status(416).setHeader("Content-Range", `bytes */${size}`).end();
        return;
      }
      response.status(206);
      response.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      response.setHeader("Content-Length", end - start + 1);
      const { stream } = await mediaStorage.openReadStream(videoKey, { start, end });
      pipeMedia(stream, response, next);
    } catch (error) {
      if (error?.statusCode === 404 || error?.code === "ENOENT") {
        response.status(404).json({ error: "Published lesson media not found." });
        return;
      }
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/learner/lessons/:id/subtitles/:language.vtt", async (request, response, next) => {
    try {
      if (request.params.language !== "en"
          && !Object.hasOwn(SUNBIRD_TARGET_LANGUAGES, request.params.language)) {
        response.status(404).json({ error: "Published subtitle track not found." });
        return;
      }
      const opened = await openLesson(request, response);
      if (!opened) return;
      const subtitle = opened.lesson.subtitles?.[request.params.language];
      if (typeof subtitle !== "string") {
        response.status(404).json({ error: "Published subtitle track not found." });
        return;
      }
      response.type("text/vtt").send(subtitle);
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/learner/lessons/:id/media/:mediaId", async (request, response, next) => {
    try {
      const opened = await openLesson(request, response);
      if (!opened) return;
      const result = await db.pool.query(`
        SELECT id,storage_key,original_path,content_type
        FROM lesson_media
        WHERE id=$1 AND lesson_id=$2 AND approved_at IS NOT NULL
          AND role IN ('image','audio','subtitles','download')
      `, [request.params.mediaId, opened.lesson.id]);
      if (!result.rows.length) {
        response.status(404).json({ error: "Approved lesson media not found." });
        return;
      }
      const sourcePath = result.rows[0].original_path || result.rows[0].storage_key;
      const properties = await mediaStorage.getProperties(sourcePath);
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Content-Disposition", `attachment; filename="${result.rows[0].id}"`);
      response.setHeader("Content-Length", properties.sizeBytes);
      response.type(result.rows[0].content_type || properties.contentType || "application/octet-stream");
      const { stream } = await mediaStorage.openReadStream(sourcePath);
      pipeMedia(stream, response, next);
    } catch (error) {
      if (error?.statusCode === 404 || error?.code === "ENOENT") {
        response.status(404).json({ error: "Approved lesson media not found." });
        return;
      }
      handleRouteError(error, response, next);
    }
  });

  // Scores for one lesson across every learner who attempted it.
  app.get("/api/instructor/lessons/:id/results", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const lesson = await db.getLesson(request.params.id);
      if (!lesson || !canTeachLesson(session, lesson)) throw httpError(404, "Lesson not found.");
      const result = await db.pool.query(`
        SELECT u.id, u.email, u.display_name,
               max(a.percentage) AS best, count(*) AS attempts, max(a.created_at) AS last_attempt_at
        FROM lesson_quiz_attempts a
        JOIN users u ON u.id=a.learner_id
        WHERE a.lesson_id=$1
        GROUP BY u.id, u.email, u.display_name
        ORDER BY u.display_name, u.email
      `, [lesson.id]);
      response.json({
        lesson: { id: lesson.id, title: lesson.title },
        learners: result.rows.map((row) => ({
          id: row.id,
          email: row.email,
          name: row.display_name,
          bestPercentage: Number(row.best),
          attempts: Number(row.attempts),
          lastAttemptAt: row.last_attempt_at,
        })),
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
