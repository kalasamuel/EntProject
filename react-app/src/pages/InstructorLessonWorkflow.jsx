import { useCallback, useEffect, useState } from "react";
import lessonWorkflowStyles from "../styles/instructor-lesson-workflow.css?inline";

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
  translating: "Translating to Luganda",
  published: "Published",
  unpublished: "Unpublished",
  failed: "Processing failed",
};

const FAILED_STAGE_LABELS = {
  transcribing: "transcription",
  generating: "lesson generation",
  translating: "Luganda translation",
};

async function readResponse(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status}).`);
  }
  return payload;
}

function csrfHeaders(headers = {}) {
  const csrfCookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith("edtech_csrf="));
  return csrfCookie
    ? { ...headers, "X-CSRF-Token": decodeURIComponent(csrfCookie.split("=")[1]) }
    : headers;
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

export default function InstructorLessonWorkflow() {
  const [lessons, setLessons] = useState([]);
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
    setError("");
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/instructor/lessons", { credentials: "include" })
      .then(readResponse)
      .then((payload) => {
        if (active) {
          setLessons(payload.lessons);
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
      const response = await fetch("/api/instructor/lessons", {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders(),
        body: formData,
      });
      const payload = await readResponse(response);
      setNotice(`"${payload.lesson.title}" was uploaded and is being processed.`);
      form.reset();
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

  async function changePublishStatus(lesson) {
    setError("");
    setNotice("");
    try {
      const nextStatus = lesson.status === "published" ? "unpublished" : "published";
      const endpoint = nextStatus === "published"
        ? `/api/v1/lessons/${lesson.id}/publish`
        : `/api/v1/lessons/${lesson.id}/unpublish`;
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders({ "Content-Type": "application/json" }),
      });
      await readResponse(response);
      setNotice(nextStatus === "published" ? "Lesson published." : "Lesson unpublished.");
      await refreshLessons();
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
            creates lesson sections and a quiz, translates the content into
            Luganda, and publishes when processing succeeds.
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
            <span className="form-label">Course or class ID (optional)</span>
            <input
              className="form-control"
              name="courseId"
              type="text"
              maxLength={200}
              placeholder="Link this lesson to a course"
            />
          </label>
          <label className="form-field">
            <span className="form-label">Module ID</span>
            <input
              className="form-control"
              name="moduleId"
              type="text"
              maxLength={200}
              required
              placeholder="Select an authorised module"
            />
          </label>
          <label className="form-field lesson-upload-form__wide">
            <span className="form-label">Description (optional)</span>
            <textarea
              className="form-control lesson-upload-form__description"
              name="description"
              maxLength={2000}
              placeholder="Briefly describe what learners will study"
            />
          </label>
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
            <span role="status">Uploading video to the backend…</span>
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
          {error.includes("Failed to fetch")
            ? " Check that the backend is running and the instructor token is configured."
            : ""}
        </p>
      )}

      <div className="lesson-workflow__list-heading">
        <h3>Your uploaded lessons</h3>
        {hasProcessingLessons && <span className="lesson-workflow__hint">Status refreshes automatically.</span>}
      </div>

      {loading ? (
        <p role="status">Loading lessons…</p>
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
            const hasMeasuredProgress = isProcessing
              && lesson.status !== "generating"
              && Number.isFinite(lesson.progress)
              && lesson.progress > 0;
            return (
              <article className="lesson-workflow__item card" key={lesson.id}>
                <div className="lesson-workflow__item-head">
                  <div>
                    <span className={`lesson-workflow__status lesson-workflow__status--${lesson.status}`}>
                      {STATUS_LABELS[lesson.status] || lesson.status}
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
                    {["published", "unpublished"].includes(lesson.status) && (
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => changePublishStatus(lesson)}
                      >
                        {lesson.status === "published" ? "Unpublish" : "Publish"}
                      </button>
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
                        <option value="en">English</option>
                        <option value="lg" disabled={!lesson.content?.lg}>Luganda</option>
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
                            ? ` (${formatOffset(section.startTime)}–${formatOffset(section.endTime)})`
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
                        <summary>View {previewLanguage === "en" ? "English" : "Luganda"} transcript</summary>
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
