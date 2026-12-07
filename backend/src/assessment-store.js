const QUESTION_TYPES = ["single_choice", "multiple_choice", "true_false", "ordering", "practical"];

// Same rule as the routes: trimmed text, or null when it is too long.
function clean(value, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= maxLength ? text : null;
}

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function points(question) {
  return Number.isFinite(Number(question.points)) ? Number(question.points) : 1;
}

// Inserts a draft assessment, its first version and its questions inside the
// caller's transaction. Invalid questions throw an error with status 400.
export async function insertDraftAssessment(client, {
  organisationId = null,
  courseId = null,
  moduleId = null,
  title,
  passMark,
  attemptLimit = null,
  timeLimitMinutes = null,
  eligibility = {},
  questions,
  content,
  createdBy = null,
}) {
  const assessment = await client.query(`
    INSERT INTO assessments
      (organisation_id,course_id,module_id,title,status,pass_mark,
       attempt_limit,time_limit_minutes,eligibility_json)
    VALUES ($1,$2,$3,$4,'draft',$5,$6,$7,$8::jsonb)
    RETURNING *
  `, [organisationId, courseId, moduleId, title, passMark, attemptLimit, timeLimitMinutes, JSON.stringify(eligibility)]);
  const version = await client.query(`
    INSERT INTO assessment_versions
      (assessment_id,version,status,pass_mark,attempt_limit,
       time_limit_minutes,eligibility_json,content_json,created_by)
    VALUES ($1,1,'draft',$2,$3,$4,$5::jsonb,$6::jsonb,$7)
    RETURNING *
  `, [
    assessment.rows[0].id,
    passMark,
    attemptLimit,
    timeLimitMinutes,
    JSON.stringify(eligibility),
    JSON.stringify(content || {}),
    createdBy,
  ]);

  for (let position = 0; position < questions.length; position += 1) {
    const question = questions[position];
    const prompt = clean(question.prompt, 2000);
    const questionType = QUESTION_TYPES.includes(question.type) ? question.type : null;
    if (!prompt || !questionType) {
      throw invalid("Each question needs a prompt and supported type.");
    }
    if (questionType === "practical") {
      await client.query(`
        INSERT INTO questions
          (assessment_version_id,prompt,question_type,position,points,explanation,metadata_json)
        VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
      `, [
        version.rows[0].id, prompt, questionType, position, points(question),
        clean(question.explanation, 4000) || "", JSON.stringify(question.rubric || {}),
      ]);
      continue;
    }
    if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 20) {
      throw invalid("Choice questions require 2 to 20 options.");
    }
    const correctCount = question.options.filter((option) => option.correct === true).length;
    if ((questionType === "single_choice" || questionType === "true_false") && correctCount !== 1) {
      throw invalid("Single-choice and true/false questions require exactly one correct option.");
    }
    if (questionType === "multiple_choice" && correctCount < 1) {
      throw invalid("Multiple-choice questions require at least one correct option.");
    }
    const questionResult = await client.query(`
      INSERT INTO questions
        (assessment_version_id,prompt,question_type,position,points,explanation,metadata_json)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
      RETURNING *
    `, [
      version.rows[0].id, prompt, questionType, position, points(question),
      clean(question.explanation, 4000) || "", JSON.stringify(question.metadata || {}),
    ]);
    for (let optionPosition = 0; optionPosition < question.options.length; optionPosition += 1) {
      const option = question.options[optionPosition];
      await client.query(`
        INSERT INTO question_options
          (question_id,text,is_correct,position)
        VALUES ($1,$2,$3,$4)
      `, [questionResult.rows[0].id, clean(option.text, 1000) || "", option.correct === true, optionPosition]);
    }
  }
  return { assessment: assessment.rows[0], version: version.rows[0] };
}
