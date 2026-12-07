import { useState } from "react";
import { lessonLanguageName } from "../lib/lesson-languages.js";

const lines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);

function copy(content) {
  return JSON.parse(JSON.stringify(content));
}

// Sections and quiz questions are added or removed in every available language.
// Section times are only shown for lessons made from a video.
export default function LessonContentEditor({
  lesson,
  onSave,
  onCancel,
  onTranslateField,
  saving = false,
}) {
  const timed = lesson.has_video !== false;
  const [draft, setDraft] = useState(() => copy(lesson.content));
  const [title, setTitle] = useState(lesson.title);
  const [description, setDescription] = useState(lesson.description || "");
  const [language, setLanguage] = useState("en");
  const [translatingFields, setTranslatingFields] = useState({});
  const [translationErrors, setTranslationErrors] = useState({});
  const languages = Object.keys(draft).map((id) => ({ id, label: lessonLanguageName(id) }));
  const current = draft[language];

  function update(change) {
    setDraft((previous) => {
      const next = copy(previous);
      change(next);
      return next;
    });
  }

  function setField(path, value) {
    update((next) => {
      let target = next[language];
      for (const key of path.slice(0, -1)) target = target[key];
      target[path[path.length - 1]] = value;
    });
  }

  function canTranslateSectionField(index, field, value) {
    const sourceText = draft.en.sections[index]?.[field];
    const savedSourceText = lesson.content.en.sections[index]?.[field];
    return typeof onTranslateField === "function"
      && language !== "en"
      && lesson.target_languages?.includes(language)
      && typeof sourceText === "string"
      && sourceText.trim()
      && sourceText === savedSourceText
      && (!value?.trim() || value === sourceText);
  }

  async function translateSectionField(index, field) {
    const targetLanguage = language;
    const key = `${targetLanguage}:${index}:${field}`;
    setTranslatingFields((previous) => ({ ...previous, [key]: true }));
    setTranslationErrors((previous) => ({ ...previous, [key]: "" }));
    try {
      const translatedText = await onTranslateField({
        language: targetLanguage,
        sectionIndex: index,
        field,
      });
      if (typeof translatedText !== "string" || !translatedText.trim()) {
        throw new Error("The translation service returned no text. Try again.");
      }
      setField(["sections", index, field], translatedText);
    } catch (error) {
      setTranslationErrors((previous) => ({ ...previous, [key]: error.message }));
    } finally {
      setTranslatingFields((previous) => ({ ...previous, [key]: false }));
    }
  }

  function addSection() {
    update((next) => {
      for (const { id } of languages) {
        const sections = next[id].sections;
        const last = sections[sections.length - 1];
        sections.push(timed
          ? { heading: "", content: "", startTime: last?.endTime ?? 0, endTime: last?.endTime ?? 0 }
          : { heading: "", content: "" });
      }
    });
  }

  function removeSection(index) {
    update((next) => languages.forEach(({ id }) => next[id].sections.splice(index, 1)));
  }

  function addQuestion() {
    update((next) => languages.forEach(({ id }) => next[id].quiz.push({
      question: "",
      options: ["", ""],
      correctAnswerIndex: 0,
      explanation: "",
    })));
  }

  function removeQuestion(index) {
    update((next) => languages.forEach(({ id }) => next[id].quiz.splice(index, 1)));
  }

  function setOptions(index, text) {
    const options = text.split("\n");
    update((next) => {
      next[language].quiz[index].options = options;
      for (const { id } of languages) {
        const question = next[id].quiz[index];
        if (question.correctAnswerIndex >= Math.max(options.length, 1)) question.correctAnswerIndex = 0;
      }
    });
  }

  function setCorrectAnswer(index, value) {
    update((next) => languages.forEach(({ id }) => { next[id].quiz[index].correctAnswerIndex = value; }));
  }

  function submit(event) {
    event.preventDefault();
    const cleaned = copy(draft);
    for (const { id } of languages) {
      cleaned[id].quiz.forEach((question) => {
        question.options = question.options.map((option) => option.trim()).filter(Boolean);
      });
    }
    onSave({ title: title.trim(), description: description.trim(), content: cleaned });
  }

  return (
    <form className="lesson-editor" onSubmit={submit} aria-label={`Edit ${lesson.title}`}>
      <div className="form-field">
        <label className="form-label" htmlFor={`edit-title-${lesson.id}`}>Lesson title</label>
        <input
          className="form-control"
          id={`edit-title-${lesson.id}`}
          value={title}
          maxLength={200}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor={`edit-description-${lesson.id}`}>Description</label>
        <textarea
          className="form-control"
          id={`edit-description-${lesson.id}`}
          rows={3}
          value={description}
          maxLength={2000}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <div role="tablist" aria-label="Lesson language" className="cluster">
        {languages.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={language === id}
            className={`btn ${language === id ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setLanguage(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={`${languages.find((item) => item.id === language).label} content`}>
        <div className="form-field">
          <label className="form-label" htmlFor={`content-title-${language}`}>Heading shown to learners</label>
          <input
            className="form-control"
            id={`content-title-${language}`}
            value={current.title}
            onChange={(event) => setField(["title"], event.target.value)}
          />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor={`objectives-${language}`}>Learning objectives (one per line)</label>
          <textarea
            className="form-control"
            id={`objectives-${language}`}
            rows={5}
            value={current.objectives.join("\n")}
            onChange={(event) => setField(["objectives"], lines(event.target.value))}
          />
        </div>

        <h5>Sections</h5>
        {current.sections.map((section, index) => (
          <fieldset key={`section-${index}`} className="card lesson-editor__group">
            <legend>Section {index + 1}</legend>
            <div className="form-field">
              <label className="form-label" htmlFor={`section-heading-${language}-${index}`}>Heading</label>
              <input
                className="form-control"
                id={`section-heading-${language}-${index}`}
                value={section.heading}
                disabled={Boolean(translatingFields[`${language}:${index}:heading`])}
                onChange={(event) => setField(["sections", index, "heading"], event.target.value)}
              />
              {canTranslateSectionField(index, "heading", section.heading) && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={Boolean(translatingFields[`${language}:${index}:heading`])}
                  aria-label={`Retry translation for section ${index + 1} heading to ${lessonLanguageName(language)}`}
                  onClick={() => translateSectionField(index, "heading")}
                >
                  {translatingFields[`${language}:${index}:heading`]
                    ? "Translating..."
                    : "Retry translation"}
                </button>
              )}
              {translationErrors[`${language}:${index}:heading`] && (
                <p className="lesson-workflow__error" role="alert">
                  {translationErrors[`${language}:${index}:heading`]}
                </p>
              )}
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`section-content-${language}-${index}`}>Content</label>
              <textarea
                className="form-control"
                id={`section-content-${language}-${index}`}
                rows={5}
                value={section.content}
                disabled={Boolean(translatingFields[`${language}:${index}:content`])}
                onChange={(event) => setField(["sections", index, "content"], event.target.value)}
              />
              {canTranslateSectionField(index, "content", section.content) && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={Boolean(translatingFields[`${language}:${index}:content`])}
                  aria-label={`Retry translation for section ${index + 1} content to ${lessonLanguageName(language)}`}
                  onClick={() => translateSectionField(index, "content")}
                >
                  {translatingFields[`${language}:${index}:content`]
                    ? "Translating..."
                    : "Retry translation"}
                </button>
              )}
              {translationErrors[`${language}:${index}:content`] && (
                <p className="lesson-workflow__error" role="alert">
                  {translationErrors[`${language}:${index}:content`]}
                </p>
              )}
            </div>
            <div className="cluster">
              {timed && (
              <label>
                Starts at (seconds){" "}
                <input
                  className="form-control"
                  type="number"
                  min="0"
                  step="0.1"
                  value={section.startTime ?? ""}
                  onChange={(event) => update((next) => languages.forEach(({ id }) => {
                    next[id].sections[index].startTime = Number(event.target.value);
                  }))}
                />
              </label>
              )}
              {timed && (
              <label>
                Ends at (seconds){" "}
                <input
                  className="form-control"
                  type="number"
                  min="0"
                  step="0.1"
                  value={section.endTime ?? ""}
                  onChange={(event) => update((next) => languages.forEach(({ id }) => {
                    next[id].sections[index].endTime = Number(event.target.value);
                  }))}
                />
              </label>
              )}
              <button
                className="btn btn-secondary"
                type="button"
                disabled={current.sections.length <= 1}
                onClick={() => removeSection(index)}
              >
                Remove section
              </button>
            </div>
          </fieldset>
        ))}
        <button className="btn btn-secondary" type="button" onClick={addSection}>Add section</button>

        <div className="form-field">
          <label className="form-label" htmlFor={`key-points-${language}`}>Key points (one per line)</label>
          <textarea
            className="form-control"
            id={`key-points-${language}`}
            rows={4}
            value={current.keyPoints.join("\n")}
            onChange={(event) => setField(["keyPoints"], lines(event.target.value))}
          />
        </div>

        <h5>Quiz</h5>
        {current.quiz.map((question, index) => (
          <fieldset key={`question-${index}`} className="card lesson-editor__group">
            <legend>Question {index + 1}</legend>
            <div className="form-field">
              <label className="form-label" htmlFor={`question-${language}-${index}`}>Question</label>
              <input
                className="form-control"
                id={`question-${language}-${index}`}
                value={question.question}
                onChange={(event) => setField(["quiz", index, "question"], event.target.value)}
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`options-${language}-${index}`}>Answer options (one per line)</label>
              <textarea
                className="form-control"
                id={`options-${language}-${index}`}
                rows={4}
                value={question.options.join("\n")}
                onChange={(event) => setOptions(index, event.target.value)}
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`correct-${language}-${index}`}>Correct answer</label>
              <select
                className="select-control"
                id={`correct-${language}-${index}`}
                value={question.correctAnswerIndex}
                onChange={(event) => setCorrectAnswer(index, Number(event.target.value))}
              >
                {question.options.map((option, optionIndex) => (
                  <option key={`${optionIndex}-${option}`} value={optionIndex}>
                    {option || `Option ${optionIndex + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor={`explanation-${language}-${index}`}>Explanation</label>
              <textarea
                className="form-control"
                id={`explanation-${language}-${index}`}
                rows={3}
                value={question.explanation}
                onChange={(event) => setField(["quiz", index, "explanation"], event.target.value)}
              />
            </div>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={current.quiz.length <= 1}
              onClick={() => removeQuestion(index)}
            >
              Remove question
            </button>
          </fieldset>
        ))}
        <button className="btn btn-secondary" type="button" onClick={addQuestion}>Add question</button>
      </div>

      <p className="lesson-workflow__hint">
        Changing the answer options in one language? Keep the same number and order in the other.
      </p>
      <div className="cluster">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </button>
        <button className="btn btn-secondary" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
