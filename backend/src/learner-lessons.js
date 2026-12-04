import { canTeachLesson } from "./class-lessons.js";

// A learner reaches a published lesson through an active class it is assigned to,
// an active enrolment in its course, or because it belongs to a platform course.
export async function canOpenLesson(pool, session, lesson) {
  if (canTeachLesson(session, lesson)) return true;
  const viaClass = await pool.query(`
    SELECT 1 FROM class_lessons cl
    JOIN classes c ON c.id=cl.class_id AND c.status='active'
    JOIN class_members m ON m.class_id=c.id AND m.status='active'
    WHERE cl.lesson_id=$1 AND m.learner_id=$2
    LIMIT 1
  `, [lesson.id, session.user_id]);
  if (viaClass.rows.length) return true;

  const course = await pool.query(`
    SELECT c.id, c.ownership_type, c.organisation_id
    FROM lessons l
    LEFT JOIN courses c ON c.id=l.course_id
    WHERE l.id=$1
  `, [lesson.id]);
  const row = course.rows[0];
  if (!row?.id) return false;
  if (row.ownership_type === "platform") return true;
  const enrolled = await pool.query(`
    SELECT 1
    FROM enrolments e
    LEFT JOIN cohort_courses cc
      ON cc.cohort_id=e.cohort_id AND cc.course_id=$3
    LEFT JOIN programme_courses pc
      ON pc.programme_id=e.programme_id AND pc.course_id=$3
    WHERE e.learner_id=$1 AND e.organisation_id=$2 AND e.status='active'
      AND (e.course_id=$3 OR cc.course_id IS NOT NULL OR pc.course_id IS NOT NULL)
    LIMIT 1
  `, [session.user_id, row.organisation_id, row.id]);
  return enrolled.rows.length > 0;
}

// Quiz answers and explanations stay on the server until the learner submits.
export function hideQuizAnswers(content) {
  if (!content || typeof content !== "object") return content;
  const hidden = {};
  for (const [language, lesson] of Object.entries(content)) {
    hidden[language] = lesson && Array.isArray(lesson.quiz)
      ? {
        ...lesson,
        quiz: lesson.quiz.map(({ question, options }) => ({ question, options })),
      }
      : lesson;
  }
  return hidden;
}

export function scoreQuiz(quiz, answers) {
  const results = quiz.map((question, index) => {
    const answer = Number.isInteger(answers[index]) ? answers[index] : null;
    return {
      answer,
      correct: answer === question.correctAnswerIndex,
      correctAnswerIndex: question.correctAnswerIndex,
      explanation: question.explanation || "",
    };
  });
  const score = results.filter((result) => result.correct).length;
  return {
    results,
    score,
    total: quiz.length,
    percentage: quiz.length ? Math.round((score / quiz.length) * 100) : 0,
  };
}

function mapAttempt(row) {
  return {
    id: row.id,
    score: Number(row.score),
    total: Number(row.total),
    percentage: Number(row.percentage),
    language: row.language,
    createdAt: row.created_at,
  };
}

export function createQuizAttempts(pool) {
  async function record({ lessonId, versionId, learnerId, language, answers, scored }) {
    const result = await pool.query(`
      INSERT INTO lesson_quiz_attempts
        (lesson_id, lesson_version_id, learner_id, language, answers_json, score, total, percentage)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
      RETURNING *
    `, [lessonId, versionId, learnerId, language, JSON.stringify(answers), scored.score, scored.total, scored.percentage]);
    return mapAttempt(result.rows[0]);
  }

  async function summary(lessonId, learnerId) {
    const result = await pool.query(`
      SELECT * FROM lesson_quiz_attempts
      WHERE lesson_id=$1 AND learner_id=$2
      ORDER BY created_at DESC
    `, [lessonId, learnerId]);
    const attempts = result.rows.map(mapAttempt);
    const best = attempts.reduce((top, attempt) =>
      (!top || attempt.percentage > top.percentage ? attempt : top), null);
    return { attempts, best };
  }

  // Best percentage and attempt count per learner and lesson.
  async function bestScores(lessonIds, learnerIds) {
    if (!lessonIds.length || !learnerIds.length) return [];
    const lessonParams = lessonIds.map((_id, index) => `$${index + 1}`).join(",");
    const learnerParams = learnerIds.map((_id, index) => `$${lessonIds.length + index + 1}`).join(",");
    const result = await pool.query(`
      SELECT lesson_id, learner_id, max(percentage) AS best, count(*) AS attempts, max(created_at) AS last_attempt_at
      FROM lesson_quiz_attempts
      WHERE lesson_id IN (${lessonParams}) AND learner_id IN (${learnerParams})
      GROUP BY lesson_id, learner_id
    `, [...lessonIds, ...learnerIds]);
    return result.rows.map((row) => ({
      lessonId: row.lesson_id,
      learnerId: row.learner_id,
      bestPercentage: Number(row.best),
      attempts: Number(row.attempts),
      lastAttemptAt: row.last_attempt_at,
    }));
  }

  return { record, summary, bestScores };
}
