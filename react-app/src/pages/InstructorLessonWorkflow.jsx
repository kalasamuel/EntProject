import { useCallback, useEffect, useState } from "react";
import lessonWorkflowStyles from "../styles/instructor-lesson-workflow.css?inline";
import LessonContentEditor from "../components/LessonContentEditor.jsx";
import { apiRequest, csrfHeaders } from "../lib/api.js";
import { LESSON_LANGUAGES, lessonLanguageName } from "../lib/lesson-languages.js";

const PROCESSING_STATUSES = new Set([
  "queued",
  "transcribing",
  "generating",
  "translating",
]);

const STATUS_LABELS = {
  queued: "Queued",
  transcribing: "Transcribing video",
  generating: "Creating lesson and quiz",
  translating: "Translating selected languages",
  processing_complete: "Ready to review",
  published: "Published",
  unpublished: "Unpublished",
  failed: "Processing failed",
};

const FAILED_STAGE_LABELS = {
  transcribing: "transcription",
  generating: "lesson generation",
  translating: "selected-language translation",
};

async function readResponse(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status}).`);
  }
  return payload;
}

const EDITABLE_STATUSES = new Set(["processing_complete", "published", "unpublished"]);

const REVIEW_LABELS = {
  draft: "Draft",
  waiting: "Waiting for review",
  changes: "Changes requested",
  approved: "Approved, waiting to be published",
  published: "Published",
};

// Where the newest version of a processed lesson is in organisation review.
function reviewState(lesson) {
  const review = lesson.review;
  if (!review || !EDITABLE_STATUSES.has(lesson.status)) return null;
  if (review.live) return "published";
  if (["changes_requested", "rejected"].includes(review.status)) return "changes";
  if (review.status === "approved") return "approved";
  if (review.status.startsWith("pending")) return "waiting";
  return "draft";
}

function openReadyDraftPreviews(lessons) {
  return lessons
    .filter((lesson) =>
      lesson.content
      && EDITABLE_STATUSES.has(lesson.status)
      && (
        (lesson.status === "processing_complete" && !lesson.review)
        || ["draft", "changes"].includes(reviewState(lesson))
      ),
    )
    .map((lesson) => lesson.id);
}

function moduleLabel(module, showOrganisation) {
  const label = `${module.courseTitle}: ${module.title}`;
  return showOrganisation && module.organisationName ? `${module.organisationName}, ${label}` : label;
}

function formatDate(value) {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function formatOffset(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

// classes: the instructor's active classes, used to assign lessons.
export default function InstructorLessonWorkflow({ classes = [], onAssigned = () => {} }) {
  const [lessons, setLessons] = useState([]);
  const [modules, setModules] = useState([]);
  const [uploadClassId, setUploadClassId] = useState("");
  const [uploadModuleId, setUploadModuleId] = useState("");
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState("en");
  const [expandedLessons, setExpandedLessons] = useState(() => new Set());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshLessons = useCallback(async () => {
    const response = await fetch("/api/instructor/lessons", { credentials: "include" });
    const payload = await readResponse(response);
    setLessons(payload.lessons);
    setExpandedLessons((current) => new Set([
      ...current,
      ...openReadyDraftPreviews(payload.lessons),
    ]));
    setError("");
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/instructor/lessons", { credentials: "include" })
      .then(readResponse)
      .then((payload) => {
        if (active) {
          setLessons(payload.lessons);
          setExpandedLessons((current) => new Set([
            ...current,
            ...openReadyDraftPreviews(payload.lessons),
          ]));
          setError("");
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/api/instructor/modules")
      .then((payload) => {
        if (active) setModules(payload.modules || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const showModuleOrganisation = new Set(modules.map((module) => module.organisationId)).size > 1;
  // A lesson uploaded for a class goes into that class's course, or into the
  // Class lessons module as an extra lesson for the class.
  const uploadClass = classes.find((item) => item.id === uploadClassId);
  const uploadModules = uploadClass
    ? modules.filter((module) => module.classLessons || module.courseId === uploadClass.courseId)
    : modules;

  const hasProcessingLessons = lessons.some((lesson) =>
    PROCESSING_STATUSES.has(lesson.status),
  );

  useEffect(() => {
    if (!hasProcessingLessons) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      refreshLessons().catch((requestError) => setError(requestError.message));
    }, 3000);
    return () => window.clearInterval(intervalId);
  }, [hasProcessingLessons, refreshLessons]);

  async function handleUpload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    setNotice("");
    setUploading(true);

    try {
      const formData = new FormData(form);
      if (formData.getAll("targetLanguages").length === 0) {
        throw new Error("Choose at least one local language for translation.");
      }
      const classId = formData.get("classId");
      formData.delete("classId");
      const response = await fetch("/api/instructor/lessons", {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders(),
        body: formData,
      });
      const payload = await readResponse(response);
      if (classId) {
        await apiRequest(`/api/v1/classes/${classId}/lessons/${payload.lesson.id}`, { method: "PUT" });
        onAssigned();
      }
      setNotice(`"${payload.lesson.title}" was uploaded and is being processed.`);
      form.reset();
      setUploadClassId("");
      setUploadModuleId("");
      await refreshLessons();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUploading(false);
    }
  }

  async function retryLesson(lessonId) {
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/instructor/lessons/${lessonId}/retry`, {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders(),
      });
      const payload = await readResponse(response);
      const failedStage = FAILED_STAGE_LABELS[payload.lesson.failed_stage];
      setNotice(
        failedStage
          ? `Retrying ${failedStage}; completed earlier stages will be reused.`
          : "Retrying lesson processing.",
      );
      await refreshLessons();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function regenerateTimedSections(lessonId) {
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/instructor/lessons/${lessonId}/regenerate`, {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders(),
      });
      await readResponse(response);
      setNotice("Regenerating timed sections from the saved transcript; the video will not be transcribed again.");
      await refreshLessons();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function submitForReview(lesson) {
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/instructor/lessons/${lesson.id}/submit`, { method: "POST" });
      setNotice(`"${lesson.title}" was sent for review. An organisation admin will check the English and selected-language versions before publishing.`);
      await refreshLessons();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function saveEdits(lesson, changes) {
    setError("");
    setNotice("");
    setSaving(true);
    try {
      await apiRequest(`/api/instructor/lessons/${lesson.id}`, { method: "PATCH", body: changes });
      setEditing(null);
      setNotice(lesson.status === "published"
        ? "Changes saved. Submit them for review; students see the published version until they are approved."
        : "Changes saved. Submit the lesson for review when it is ready.");
      await refreshLessons();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function translateSectionField(lesson, request) {
    const result = await apiRequest(
      `/api/instructor/lessons/${lesson.id}/translate-field`,
      { method: "POST", body: request },
    );
    return result.translation;
  }

  async function assignToClass(lesson, classId) {
    if (!classId) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/v1/classes/${classId}/lessons/${lesson.id}`, { method: "PUT" });
      const className = classes.find((item) => item.id === classId)?.title || "the class";
      setNotice(lesson.status === "published"
        ? `"${lesson.title}" is now assigned to ${className}.`
        : `"${lesson.title}" is assigned to ${className}. Students will see it once it is published.`);
      onAssigned();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function toggleExpanded(lessonId) {
    setExpandedLessons((current) => {
      const next = new Set(current);
      if (next.has(lessonId)) {
        next.delete(lessonId);
      } else {
        next.add(lessonId);
      }
      return next;
    });
  }

  return (
    <section className="lesson-workflow section" id="lesson-upload">
      <style>{lessonWorkflowStyles}</style>
      <div className="lesson-workflow__intro">
        <div>
          <span className="eyebrow">AI lesson studio</span>
          <h2>Turn a video into a lesson</h2>
          <p>
            Upload an English teaching video. The system transcribes it,
            splits it into lesson sections, writes a quiz and translates
            everything into the local languages you select. Check and edit the
            result, then submit it for review. An organisation admin approves
            the English and translated versions before publishing.
          </p>
        </div>
      </div>

      <form className="lesson-upload-form card" onSubmit={handleUpload}>
        <div className="lesson-upload-form__fields">
          <label className="form-field">
            <span className="form-label">Lesson title</span>
            <input
              className="form-control"
              name="title"
              type="text"
              maxLength={200}
              required
              placeholder="For example, Staying safe online"
            />
          </label>
          <label className="form-field">
            <span className="form-label">Class (optional)</span>
            <select
              className="select-control"
              name="classId"
              value={uploadClassId}
              onChange={(event) => setUploadClassId(event.target.value)}
            >
              <option value="">Assign later</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Module</span>
            <select
              className="select-control"
              name="moduleId"
              required
              value={uploadModules.some((module) => module.id === uploadModuleId) ? uploadModuleId : ""}
              onChange={(event) => setUploadModuleId(event.target.value)}
            >
              <option value="" disabled>Choose a module</option>
              {uploadModules.map((module) => (
                <option key={module.id} value={module.id}>{moduleLabel(module, showModuleOrganisation)}</option>
              ))}
            </select>
          </label>
          <label className="form-field lesson-upload-form__wide">
            <span className="form-label">What is this video about? (optional)</span>
            <textarea
              className="form-control lesson-upload-form__description"
              name="description"
              maxLength={2000}
              placeholder="For example: show learners how to spot fake links in SMS messages. The AI uses this to shape the lesson."
            />
          </label>
          <fieldset className="form-field lesson-upload-form__wide">
            <legend className="form-label">Translate into local languages</legend>
            <span className="lesson-workflow__hint">
              Choose one or more languages. Luganda is selected by default.
            </span>
            <div className="cluster">
              {LESSON_LANGUAGES.filter(({ code }) => code !== "en").map(({ code, name }) => (
                <label key={code}>
                  <input
                    type="checkbox"
                    name="targetLanguages"
                    value={code}
                    defaultChecked={code === "lg"}
                  />{" "}
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-field lesson-upload-form__wide">
            <label className="form-label" htmlFor="instructor-lesson-video">
              English video
            </label>
            <input
              className="form-control lesson-upload-form__file"
              id="instructor-lesson-video"
              name="video"
              type="file"
              accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
              required
            />
            <span className="lesson-workflow__hint">
              MP4, MOV, or WebM. Maximum upload size: 500 MB.
            </span>
          </div>
        </div>
        <button className="btn btn-primary" type="submit" disabled={uploading}>
          {uploading ? "Uploading video..." : "Upload and create lesson"}
        </button>
      </form>

      {uploading && (
        <div className="lesson-workflow__progress">
          <div className="lesson-workflow__progress-copy">
            <span role="status">Uploading video...</span>
          </div>
          <div
            className="lesson-workflow__progress-track lesson-workflow__progress-track--indeterminate"
            role="progressbar"
            aria-label="Video upload progress"
            aria-valuetext="Uploading video"
          >
            <span className="lesson-workflow__progress-fill" />
          </div>
        </div>
      )}

      {notice && <p className="lesson-workflow__notice" role="status">{notice}</p>}
      {error && (
        <p className="lesson-workflow__error" role="alert">
          {error}
          {error.includes("Failed to fetch") ? " Check that the backend is running and that you are signed in." : ""}
        </p>
      )}

      <div className="lesson-workflow__list-heading">
        <h3>Your uploaded lessons</h3>
        {hasProcessingLessons && <span className="lesson-workflow__hint">Status refreshes automatically.</span>}
      </div>

      {loading ? (
        <p role="status">Loading lessons...</p>
      ) : lessons.length === 0 ? (
        <p className="lesson-workflow__empty">
          No uploaded lessons yet. Add a video above to get started.
        </p>
      ) : (
        <div className="lesson-workflow__list">
          {lessons.map((lesson) => {
            const expanded = expandedLessons.has(lesson.id);
            const previewLanguage = lesson.content?.[selectedLanguage] ? selectedLanguage : "en";
            const content = lesson.content?.[previewLanguage];
            const transcript = lesson.transcript?.[previewLanguage];
            const isProcessing = PROCESSING_STATUSES.has(lesson.status);
            const needsTimedSections = lesson.content?.en?.sections?.some((section) =>
              !Number.isFinite(section.startTime) || !Number.isFinite(section.endTime),
            ) ?? false;
            const review = reviewState(lesson);
            const hasMeasuredProgress = isProcessing
              && lesson.status !== "generating"
              && Number.isFinite(lesson.progress)
              && lesson.progress > 0;
            return (
              <article className="lesson-workflow__item card" key={lesson.id}>
                <div className="lesson-workflow__item-head">
                  <div>
                    <span className={`lesson-workflow__status lesson-workflow__status--${lesson.status}`}>
                      {review ? REVIEW_LABELS[review] : STATUS_LABELS[lesson.status] || lesson.status}
                    </span>
                    <h4>{lesson.title}</h4>
                    {lesson.created_at && (
                      <p className="lesson-workflow__hint">Added {formatDate(lesson.created_at)}</p>
                    )}
                  </div>
                  <div className="lesson-workflow__actions">
                    {lesson.status === "published" && needsTimedSections && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        disabled={!lesson.transcript?.en?.length}
                        onClick={() => regenerateTimedSections(lesson.id)}
                      >
                        Regenerate lesson with section times
                      </button>
                    )}
                    {lesson.status === "failed" && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => retryLesson(lesson.id)}
                      >
                        {lesson.failed_stage
                          ? `Retry ${FAILED_STAGE_LABELS[lesson.failed_stage] || "failed stage"}`
                          : "Retry"}
                      </button>
                    )}
                    {EDITABLE_STATUSES.has(lesson.status) && lesson.content && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => setEditing(editing === lesson.id ? null : lesson.id)}
                      >
                        {editing === lesson.id ? "Close editor" : "Edit lesson"}
                      </button>
                    )}
                    {(review === "draft" || review === "changes") && (
                      <button
                        className="btn btn-primary"
                        type="button"
                        onClick={() => submitForReview(lesson)}
                      >
                        Submit for review
                      </button>
                    )}
                    {EDITABLE_STATUSES.has(lesson.status) && classes.length > 0 && (
                      <select
                        className="select-control"
                        aria-label={`Assign ${lesson.title} to a class`}
                        value=""
                        onChange={(event) => assignToClass(lesson, event.target.value)}
                      >
                        <option value="">Assign to class</option>
                        {classes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                      </select>
                    )}
                    {lesson.content && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => toggleExpanded(lesson.id)}
                      >
                        {expanded ? "Hide lesson" : "View lesson"}
                      </button>
                    )}
                  </div>
                </div>

                {lesson.description && <p>{lesson.description}</p>}
                {lesson.status === "processing_complete" && review === "draft" && (
                  <p className="lesson-workflow__hint">
                    The AI draft is ready. Check it, edit anything you want to change, then submit it for review.
                  </p>
                )}
                {review === "changes" && (
                  <p className="lesson-workflow__hint" role="note">
                    Changes requested{lesson.review.changesRequested ? `: ${lesson.review.changesRequested}` : "."}
                    {" "}Edit the lesson, then submit it again.
                  </p>
                )}
                {review === "waiting" && (
                  <p className="lesson-workflow__hint">
                    An organisation admin is checking the English and selected-language versions.
                  </p>
                )}
                {lesson.status === "published" && review !== "published" && (
                  <p className="lesson-workflow__hint">
                    Students see the published version until your changes are approved and published.
                  </p>
                )}
                {editing === lesson.id && lesson.content && (
                  <LessonContentEditor
                    lesson={lesson}
                    saving={saving}
                    onCancel={() => setEditing(null)}
                    onSave={(changes) => saveEdits(lesson, changes)}
                    onTranslateField={(request) => translateSectionField(lesson, request)}
                  />
                )}
                {lesson.status === "published" && needsTimedSections && (
                  <p className="lesson-workflow__hint">
                    {lesson.transcript?.en?.length
                      ? "Regenerating rebuilds the lesson and its timestamps from the saved transcript; the video will not be transcribed again."
                      : "This older lesson has no saved transcript; upload the video again to add timed sections."}
                  </p>
                )}
                {lesson.status === "failed" && lesson.failed_stage && (
                  <p className="lesson-workflow__hint">
                    Failed during {FAILED_STAGE_LABELS[lesson.failed_stage] || lesson.failed_stage}.
                    Completed earlier stages are saved for retry.
                  </p>
                )}
                {lesson.status === "failed" && !lesson.failed_stage && !lesson.transcript?.en && (
                  <p className="lesson-workflow__hint">
                    This older failed job has no saved transcript, so retrying it will transcribe the video again.
                    New jobs save completed stages for retry.
                  </p>
                )}
                {lesson.error && <p className="lesson-workflow__error">{lesson.error}</p>}
                {isProcessing && (
                  <div className="lesson-workflow__progress">
                    <div className="lesson-workflow__progress-copy">
                      <span role="status">
                        {lesson.progress_message || STATUS_LABELS[lesson.status]}
                      </span>
                      {hasMeasuredProgress && <span>{lesson.progress}%</span>}
                    </div>
                    <div
                      className={[
                        "lesson-workflow__progress-track",
                        hasMeasuredProgress ? "" : "lesson-workflow__progress-track--indeterminate",
                      ].filter(Boolean).join(" ")}
                      role="progressbar"
                      aria-label={`${STATUS_LABELS[lesson.status]} progress`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={hasMeasuredProgress ? lesson.progress : undefined}
                      aria-valuetext={lesson.progress_message || STATUS_LABELS[lesson.status]}
                    >
                      <span
                        className="lesson-workflow__progress-fill"
                        style={hasMeasuredProgress ? { width: `${lesson.progress}%` } : undefined}
                      />
                    </div>
                  </div>
                )}

                {expanded && content && (
                  <div className="lesson-workflow__preview">
                    <label className="lesson-workflow__language">
                      Preview language
                      <select
                        className="select-control"
                        value={previewLanguage}
                        onChange={(event) => setSelectedLanguage(event.target.value)}
                      >
                        {Object.keys(lesson.content || {}).map((code) => (
                          <option key={code} value={code}>{lessonLanguageName(code)}</option>
                        ))}
                      </select>
                    </label>
                    <h5>{content.title}</h5>
                    <h6>Learning objectives</h6>
                    <ul>{content.objectives.map((objective) => <li key={objective}>{objective}</li>)}</ul>
                    {content.sections.map((section, index) => (
                      <section key={`${section.heading}-${index}`}>
                        <h6>
                          {section.heading}
                          {Number.isFinite(section.startTime) && Number.isFinite(section.endTime)
                            ? ` (${formatOffset(section.startTime)} to ${formatOffset(section.endTime)})`
                            : ""}
                        </h6>
                        <p>{section.content}</p>
                      </section>
                    ))}
                    <h6>Key points</h6>
                    <ul>{content.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul>
                    <h6>Quiz</h6>
                    <ol>
                      {content.quiz.map((question, index) => (
                        <li key={`${question.question}-${index}`}>
                          <strong>{question.question}</strong>
                          <ul>{question.options.map((option, optionIndex) => (
                            <li key={`${option}-${optionIndex}`}>
                              {option}
                              {optionIndex === question.correctAnswerIndex ? " (correct answer)" : ""}
                            </li>
                          ))}</ul>
                          <p>{question.explanation}</p>
                        </li>
                      ))}
                    </ol>
                    {transcript?.length > 0 && (
                      <details>
                        <summary>View {lessonLanguageName(previewLanguage)} transcript</summary>
                        <ol className="lesson-workflow__transcript">
                          {transcript.map((segment, index) => (
                            <li key={`${segment.start}-${index}`}>
                              <time>{formatOffset(segment.start)}</time>
                              {" "}{segment.text}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
