// requireTimes: video lessons need timed sections. Text lessons may leave out
// both times on every section.
export function validateLessonContent(value, transcriptSegments, { requireTimes = true } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "Lesson content must be an object.";
  }

  if (typeof value.title !== "string" || !value.title.trim()) {
    return "Lesson title is required.";
  }

  if (!Array.isArray(value.objectives) || value.objectives.length < 1 || value.objectives.length > 5
      || value.objectives.some((item) => typeof item !== "string" || !item.trim())) {
    return "Lesson must have 1 to 5 non-empty learning objectives.";
  }

  if (!Array.isArray(value.sections) || value.sections.length < 1 || value.sections.length > 12) {
    return "Lesson must have 1 to 12 sections.";
  }

  let previousSectionEnd = -1;
  for (const section of value.sections) {
    if (!section || typeof section.heading !== "string" || !section.heading.trim()
        || typeof section.content !== "string" || !section.content.trim()) {
      return "Every section needs a heading and content.";
    }
    if (!requireTimes && section.startTime == null && section.endTime == null) {
      continue;
    }
    if (!Number.isFinite(section.startTime) || !Number.isFinite(section.endTime)
        || section.startTime < 0 || section.endTime <= section.startTime
        || section.startTime < previousSectionEnd) {
      return "Every section needs valid, chronological start and end timestamps.";
    }
    previousSectionEnd = section.endTime;
  }

  if (transcriptSegments) {
    if (!Array.isArray(transcriptSegments) || transcriptSegments.length === 0
        || transcriptSegments.some((segment) => !Number.isFinite(segment.start)
          || !Number.isFinite(segment.end) || segment.start < 0 || segment.end <= segment.start)) {
      return "Transcript segments need valid start and end times.";
    }
    const transcriptStart = transcriptSegments.reduce(
      (start, segment) => Math.min(start, segment.start),
      Number.POSITIVE_INFINITY,
    );
    const transcriptEnd = transcriptSegments.reduce(
      (end, segment) => Math.max(end, segment.end),
      0,
    );
    if (value.sections.some((section) =>
      section.startTime < transcriptStart - 1 || section.endTime > transcriptEnd + 1
    )) {
      return "Section timestamps must fit within the transcript timeline.";
    }
  }

  if (!Array.isArray(value.keyPoints) || value.keyPoints.length < 1 || value.keyPoints.length > 12
      || value.keyPoints.some((item) => typeof item !== "string" || !item.trim())) {
    return "Lesson must have 1 to 12 non-empty key points.";
  }

  if (!Array.isArray(value.quiz) || value.quiz.length < 1 || value.quiz.length > 10) {
    return "Lesson must have 1 to 10 quiz questions.";
  }

  for (const question of value.quiz) {
    if (!question || typeof question.question !== "string" || !question.question.trim()
        || !Array.isArray(question.options) || question.options.length < 2
        || question.options.some((option) => typeof option !== "string" || !option.trim())
        || !Number.isInteger(question.correctAnswerIndex)
        || question.correctAnswerIndex < 0
        || question.correctAnswerIndex >= question.options.length
        || typeof question.explanation !== "string" || !question.explanation.trim()) {
      return "Every quiz question needs options, a valid answer index, and an explanation.";
    }
  }

  return null;
}

export function buildLessonSchema() {
  return {
    type: "OBJECT",
    properties: {
      title: { type: "STRING" },
      objectives: { type: "ARRAY", items: { type: "STRING" } },
      sections: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            heading: { type: "STRING" },
            content: { type: "STRING" },
            startTime: { type: "NUMBER" },
            endTime: { type: "NUMBER" },
          },
          required: ["heading", "content", "startTime", "endTime"],
        },
      },
      keyPoints: { type: "ARRAY", items: { type: "STRING" } },
      quiz: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            question: { type: "STRING" },
            options: { type: "ARRAY", items: { type: "STRING" } },
            correctAnswerIndex: { type: "INTEGER" },
            explanation: { type: "STRING" },
          },
          required: ["question", "options", "correctAnswerIndex", "explanation"],
        },
      },
    },
    required: ["title", "objectives", "sections", "keyPoints", "quiz"],
  };
}

export function translateLessonContent(lesson, translations) {
  let index = 0;
  const next = () => translations[index++];

  return {
    title: next(),
    objectives: lesson.objectives.map(() => next()),
    sections: lesson.sections.map((section) => ({
      startTime: section.startTime,
      endTime: section.endTime,
      heading: next(),
      content: next(),
    })),
    keyPoints: lesson.keyPoints.map(() => next()),
    quiz: lesson.quiz.map((question) => ({
      question: next(),
      options: question.options.map(() => next()),
      correctAnswerIndex: question.correctAnswerIndex,
      explanation: next(),
    })),
  };
}

export function lessonTextValues(lesson) {
  return [
    lesson.title,
    ...lesson.objectives,
    ...lesson.sections.flatMap(({ heading, content }) => [heading, content]),
    ...lesson.keyPoints,
    ...lesson.quiz.flatMap(({ question, options, explanation }) => [
      question,
      ...options,
      explanation,
    ]),
  ];
}

// Both languages must be valid and line up section by section and question by question.
export function validateBilingualContent(content, options = {}) {
  if (!content || typeof content !== "object" || !content.en || !content.lg) {
    return "Content must include English (en) and Luganda (lg) lessons.";
  }
  const languageError = validateLessonContent(content.en, undefined, options)
    || validateLessonContent(content.lg, undefined, options);
  if (languageError) return languageError;
  if (content.en.sections.length !== content.lg.sections.length) {
    return "English and Luganda must have the same number of sections.";
  }
  if (content.en.quiz.length !== content.lg.quiz.length) {
    return "English and Luganda must have the same number of quiz questions.";
  }
  const mismatch = content.en.quiz.findIndex((question, index) =>
    question.correctAnswerIndex !== content.lg.quiz[index].correctAnswerIndex
    || question.options.length !== content.lg.quiz[index].options.length);
  if (mismatch >= 0) {
    return `Quiz question ${mismatch + 1} must have the same options and answer in both languages.`;
  }
}
