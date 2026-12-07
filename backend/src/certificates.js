import crypto from "node:crypto";

// Certificate eligibility and issue, shared by the manual issue route and by
// automatic issue when a learner finishes a course.

async function countCompleted(queryable, learnerId, lessonIds) {
  let completed = 0;
  for (const lessonId of lessonIds) {
    const row = await queryable.query(
      "SELECT 1 FROM lesson_progress WHERE learner_id=$1 AND status='completed' AND lesson_id=$2",
      [learnerId, lessonId],
    );
    if (row.rows.length) completed++;
  }
  return completed;
}

async function hasAchievedPractical(queryable, learnerId, courseId) {
  const practical = await queryable.query(`
    SELECT 1
    FROM practical_submissions ps
    JOIN practical_reviews pr ON pr.submission_id=ps.id
    JOIN assessment_attempts aa ON aa.id=ps.attempt_id
    JOIN assessment_versions av ON av.id=aa.assessment_version_id
    JOIN assessments a ON a.id=av.assessment_id
    WHERE aa.learner_id=$1 AND a.course_id=$2 AND pr.competence_outcome='achieved'
    LIMIT 1
  `, [learnerId, courseId]);
  return practical.rows.length > 0;
}

// Returns { enrolled, eligible, progress, snapshot } for a learner, course and
// organisation. rules come from a certificate template.
export async function checkEligibility(queryable, { learnerId, organisationId, courseId, achievementType, rules = {} }) {
  const enrolment = await queryable.query(`
    SELECT e.*, cp.status AS course_status, cp.progress, cp.completed_at
    FROM enrolments e
    LEFT JOIN course_progress cp ON cp.learner_id=e.learner_id AND cp.course_id=$3
    WHERE e.learner_id=$1 AND e.organisation_id=$2
      AND e.status='active'
      AND (e.course_id=$3 OR e.cohort_id IS NOT NULL)
    LIMIT 1
  `, [learnerId, organisationId, courseId]);
  if (!enrolment.rows.length) return { enrolled: false, eligible: false };
  const progress = enrolment.rows[0];
  const courseCompleted = progress.course_status === "completed" || Number(progress.progress || 0) >= 100;
  const progressEligible = achievementType === "completion"
    ? courseCompleted
    : Number(progress.progress || 0) >= 100;

  const mandatoryLessons = Array.isArray(rules.mandatoryLessonIds) ? rules.mandatoryLessonIds : [];
  const mandatoryLessonEligible = !mandatoryLessons.length
    || await countCompleted(queryable, learnerId, mandatoryLessons) === mandatoryLessons.length;

  let assessmentEligible = true;
  const assessmentScore = Number(rules.assessmentMinimumScore);
  if (Number.isFinite(assessmentScore) && assessmentScore > 0) {
    const assessment = await queryable.query(`
      SELECT ar.percentage
      FROM assessment_results ar
      JOIN assessment_attempts aa ON aa.id=ar.attempt_id
      JOIN assessment_versions av ON av.id=aa.assessment_version_id
      JOIN assessments a ON a.id=av.assessment_id
      WHERE aa.learner_id=$1 AND a.course_id=$2 AND ar.passed=true
      ORDER BY ar.percentage DESC
      LIMIT 1
    `, [learnerId, courseId]);
    assessmentEligible = Boolean(assessment.rows[0]) && Number(assessment.rows[0].percentage) >= assessmentScore;
  }

  const practicalEligible = rules.requirePracticalExercise !== true
    || await hasAchievedPractical(queryable, learnerId, courseId);

  let competencyEligible = true;
  const requiredCompetencies = Array.isArray(rules.requiredCompetencyIds) ? rules.requiredCompetencyIds : [];
  if (requiredCompetencies.length) {
    let demonstrated = 0;
    for (const competencyId of requiredCompetencies) {
      const row = await queryable.query(
        "SELECT 1 FROM learner_competencies WHERE learner_id=$1 AND status='demonstrated' AND competency_id=$2",
        [learnerId, competencyId],
      );
      if (row.rows.length) demonstrated++;
    }
    competencyEligible = demonstrated === requiredCompetencies.length;
  }

  const snapshot = {
    achievementType,
    courseCompleted,
    mandatoryLessons,
    mandatoryLessonEligible,
    assessmentMinimumScore: Number.isFinite(assessmentScore) ? assessmentScore : null,
    assessmentEligible,
    requirePracticalExercise: rules.requirePracticalExercise === true,
    practicalEligible,
    requiredCompetencyIds: requiredCompetencies,
    competencyEligible,
  };
  return {
    enrolled: true,
    eligible: progressEligible && mandatoryLessonEligible && assessmentEligible && practicalEligible && competencyEligible,
    progress,
    snapshot,
  };
}

export async function issueCertificate(queryable, notifications, {
  organisationId,
  templateId = null,
  learnerId,
  courseId,
  programmeId = null,
  issuedBy = null,
  achievementType,
  applicableContentVersion = null,
  progress,
  snapshot,
}) {
  const verificationCode = crypto.randomBytes(24).toString("base64url");
  const certificateNumber = `EDT-${new Date().getFullYear()}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const course = await queryable.query("SELECT title FROM courses WHERE id=$1", [courseId]);
  const learner = await queryable.query("SELECT display_name FROM users WHERE id=$1", [learnerId]);
  const evidence = {
    courseStatus: progress.course_status,
    courseProgress: Number(progress.progress || 0),
    courseCompletionAt: progress.completed_at,
    achievementType,
  };
  const issuance = await queryable.query(`
    INSERT INTO certificate_issuances
      (organisation_id,template_id,learner_id,course_id,programme_id,issued_by,
       achievement_type,applicable_content_version,evidence_json,
       verification_code,certificate_number,status,eligibility_snapshot_json)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,'valid',$12::jsonb)
    RETURNING *
  `, [
    organisationId,
    templateId,
    learnerId,
    courseId,
    programmeId,
    issuedBy,
    achievementType,
    applicableContentVersion,
    JSON.stringify(evidence),
    verificationCode,
    certificateNumber,
    JSON.stringify(snapshot),
  ]);
  await queryable.query(`
    INSERT INTO audit_logs
      (organisation_id,actor_id,action,resource_type,resource_id,metadata_json)
    VALUES ($1,$2,'certificate.issued','certificate_issuance',$3,$4::jsonb)
  `, [
    organisationId,
    issuedBy,
    issuance.rows[0].id,
    JSON.stringify({ certificateNumber, learnerId, courseId, achievementType, automatic: !issuedBy }),
  ]);
  await notifications.notifyUser({
    userId: learnerId,
    organisationId,
    title: "Certificate issued",
    body: `Your ${achievementType.replaceAll("_", " ")} certificate for ${course.rows[0]?.title || "the course"} is ready.`,
    eventType: "certificate_issued",
    destination: "/pages/learner/certificates.html",
    dedupeKey: `certificate-issued:${issuance.rows[0].id}`,
  });
  return {
    ...issuance.rows[0],
    learnerName: learner.rows[0]?.display_name || "",
    courseTitle: course.rows[0]?.title || "",
  };
}

// Issues a certificate once the learner has finished every published lesson,
// passed every published assessment of the course, and, where the course has
// practical questions, had practical work marked as achieved. Returns the new
// certificate, or null when one is not due.
export async function tryAutoIssue(queryable, notifications, { learnerId, courseId }) {
  if (!learnerId || !courseId) return null;
  const existing = await queryable.query(
    "SELECT 1 FROM certificate_issuances WHERE learner_id=$1 AND course_id=$2 AND status='valid' LIMIT 1",
    [learnerId, courseId],
  );
  if (existing.rows.length) return null;

  const progress = await queryable.query(
    "SELECT progress, status FROM course_progress WHERE learner_id=$1 AND course_id=$2",
    [learnerId, courseId],
  );
  const row = progress.rows[0];
  if (!row || (row.status !== "completed" && Number(row.progress || 0) < 100)) return null;

  const assessments = await queryable.query(`
    SELECT a.id,
           EXISTS (
             SELECT 1 FROM assessment_results ar
             JOIN assessment_attempts aa ON aa.id=ar.attempt_id
             JOIN assessment_versions av ON av.id=aa.assessment_version_id
             WHERE av.assessment_id=a.id AND aa.learner_id=$1 AND ar.passed=true
           ) AS passed,
           EXISTS (
             SELECT 1 FROM questions q
             JOIN assessment_versions av ON av.id=q.assessment_version_id
             WHERE av.assessment_id=a.id AND av.status='published' AND q.question_type='practical'
           ) AS has_practical
    FROM assessments a
    WHERE a.course_id=$2 AND a.status='published'
  `, [learnerId, courseId]);
  const truthy = (value) => value === true || value === 1 || value === "1" || value === "t";
  if (assessments.rows.some((assessment) => !truthy(assessment.passed))) return null;
  const needsPractical = assessments.rows.some((assessment) => truthy(assessment.has_practical));
  const practicalAchieved = needsPractical && await hasAchievedPractical(queryable, learnerId, courseId);
  if (needsPractical && !practicalAchieved) return null;

  const enrolment = await queryable.query(`
    SELECT e.organisation_id FROM enrolments e
    LEFT JOIN cohort_courses cc ON cc.cohort_id=e.cohort_id AND cc.course_id=$2
    LEFT JOIN programme_courses pc ON pc.programme_id=e.programme_id AND pc.course_id=$2
    WHERE e.learner_id=$1 AND e.status='active'
      AND (e.course_id=$2 OR cc.course_id IS NOT NULL OR pc.course_id IS NOT NULL)
    ORDER BY e.created_at
    LIMIT 1
  `, [learnerId, courseId]);
  const organisationId = enrolment.rows[0]?.organisation_id;
  if (!organisationId) return null;

  const achievementType = practicalAchieved ? "assessed_competency" : "completion";
  const eligibility = await checkEligibility(queryable, { learnerId, organisationId, courseId, achievementType });
  if (!eligibility.eligible) return null;
  return issueCertificate(queryable, notifications, {
    organisationId,
    learnerId,
    courseId,
    achievementType,
    progress: eligibility.progress,
    snapshot: { ...eligibility.snapshot, automatic: true, assessmentsPassed: assessments.rows.length },
  });
}
