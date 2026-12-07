// Practical answers are marked by a lecturer after the attempt is submitted.
// Each mark is added to the attempt's score here, so the pass decision and the
// certificate check see the full result once marking is done.

function parseJson(value, fallback) {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export const OUTCOME_TO_STATUS = {
  achieved: "demonstrated",
  partially_achieved: "partially_demonstrated",
  not_achieved: "not_demonstrated",
};

// Returns the updated result, or null when the attempt has not been submitted.
export async function recalculateAttemptResult(queryable, attemptId) {
  const result = await queryable.query(`
    SELECT ar.id, ar.feedback_json, aa.learner_id, aa.assessment_version_id,
           COALESCE(av.pass_mark, a.pass_mark) AS pass_mark,
           a.organisation_id, a.course_id
    FROM assessment_results ar
    JOIN assessment_attempts aa ON aa.id=ar.attempt_id
    JOIN assessment_versions av ON av.id=aa.assessment_version_id
    JOIN assessments a ON a.id=av.assessment_id
    WHERE ar.attempt_id=$1
  `, [attemptId]);
  const row = result.rows[0];
  if (!row) return null;

  const questions = await queryable.query(
    "SELECT id, question_type, points FROM questions WHERE assessment_version_id=$1",
    [row.assessment_version_id],
  );
  const practicalQuestions = questions.rows.filter((question) => question.question_type === "practical");
  if (!practicalQuestions.length) return null;

  const submissions = await queryable.query(`
    SELECT ps.id, ps.submission_json, ps.submitted_at,
           (SELECT pr.score FROM practical_reviews pr
            WHERE pr.submission_id=ps.id ORDER BY pr.reviewed_at DESC LIMIT 1) AS review_score
    FROM practical_submissions ps
    WHERE ps.attempt_id=$1
    ORDER BY ps.submitted_at DESC
  `, [attemptId]);
  const latestFor = (questionId) => submissions.rows.find((submission) => {
    const answer = parseJson(submission.submission_json, {});
    return !answer.questionId || answer.questionId === questionId;
  });

  const feedback = parseJson(row.feedback_json, []);
  const byQuestion = new Map((Array.isArray(feedback) ? feedback : []).map((item) => [item.questionId, item]));
  let score = 0;
  let maxScore = 0;
  let pending = false;
  for (const question of questions.rows) {
    const points = Number(question.points);
    maxScore += points;
    if (question.question_type !== "practical") {
      const item = byQuestion.get(question.id);
      if (item?.correct) score += points;
      continue;
    }
    const submission = latestFor(question.id);
    if (submission?.review_score === null || submission?.review_score === undefined) {
      pending = true;
      byQuestion.set(question.id, { questionId: question.id, status: "pending_practical_review" });
      continue;
    }
    const earned = Number(((points * Number(submission.review_score)) / 100).toFixed(2));
    score += earned;
    byQuestion.set(question.id, {
      questionId: question.id,
      status: "reviewed",
      points: earned,
      maxPoints: points,
      submissionId: submission.id,
    });
  }
  const percentage = maxScore > 0 ? Number(((score / maxScore) * 100).toFixed(2)) : 0;
  const passed = !pending && percentage >= Number(row.pass_mark || 0);
  const reviewStatus = pending ? "pending" : "reviewed";
  await queryable.query(`
    UPDATE assessment_results
    SET score=$2, max_score=$3, percentage=$4, passed=$5, review_status=$6,
        feedback_json=$7::jsonb, calculated_at=now()
    WHERE attempt_id=$1
  `, [attemptId, score, maxScore, percentage, passed, reviewStatus, JSON.stringify([...byQuestion.values()])]);
  if (passed) {
    await queryable.query(`
      INSERT INTO learning_events
        (learner_id, organisation_id, course_id, assessment_attempt_id, event_type, dedupe_key, payload_json)
      VALUES ($1, $2, $3, $4, 'assessment_passed', $5, $6::jsonb)
      ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    `, [
      row.learner_id,
      row.organisation_id,
      row.course_id,
      attemptId,
      `assessment-passed:${attemptId}`,
      JSON.stringify({ percentage, score, maxScore }),
    ]);
  }
  return { score, maxScore, percentage, passed, reviewStatus };
}

// Competencies a practical mark can record: global ones, and ones from a
// framework of the assessment's organisation or of one the learner belongs to.
export async function recordPracticalCompetencies(queryable, {
  learnerId,
  organisationId,
  competencyIds,
  outcome,
  score,
  submissionId,
  attemptId,
}) {
  const ids = [...new Set((Array.isArray(competencyIds) ? competencyIds : []).filter((id) => typeof id === "string"))];
  if (!ids.length) return [];
  const allowed = await queryable.query(`
    SELECT c.id FROM competencies c
    JOIN competency_frameworks f ON f.id=c.framework_id
    WHERE c.id IN (${ids.map((_id, index) => `$${index + 3}`).join(",")})
      AND (
        f.organisation_id IS NULL
        OR f.organisation_id=$1
        OR f.organisation_id IN (
          SELECT organisation_id FROM organisation_memberships WHERE user_id=$2 AND status='active'
        )
      )
  `, [organisationId, learnerId, ...ids]);
  if (allowed.rows.length !== ids.length) {
    throw Object.assign(new Error("One of the chosen skills cannot be recorded for this learner."), { status: 400 });
  }
  const status = OUTCOME_TO_STATUS[outcome] || "partially_demonstrated";
  const level = Math.max(0, Math.min(5, Math.round(Number(score) / 20)));
  for (const competencyId of ids) {
    await queryable.query(`
      INSERT INTO learner_competencies
        (learner_id, competency_id, level, evidence_json, evidence_type, evidence_reference,
         demonstrated_at, status, verified_at, assessment_attempt_id)
      VALUES ($1, $2, $3, $4::jsonb, 'practical', $5,
              CASE WHEN $6='demonstrated' THEN now() ELSE NULL END, $6,
              CASE WHEN $6='demonstrated' THEN now() ELSE NULL END, $7)
      ON CONFLICT (learner_id, competency_id) DO UPDATE SET
        level=EXCLUDED.level,
        evidence_json=EXCLUDED.evidence_json,
        evidence_type=EXCLUDED.evidence_type,
        evidence_reference=EXCLUDED.evidence_reference,
        demonstrated_at=EXCLUDED.demonstrated_at,
        status=EXCLUDED.status,
        verified_at=EXCLUDED.verified_at,
        assessment_attempt_id=EXCLUDED.assessment_attempt_id,
        updated_at=now()
    `, [learnerId, competencyId, level, JSON.stringify({ submissionId, outcome, score }), submissionId, status, attemptId]);
  }
  return ids;
}
