import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "../context/LanguageContext.jsx";
import { apiRequest } from "../lib/api.js";
import { lessonLanguageName } from "../lib/lesson-languages.js";

const LANGUAGES = [
  { code: "en", name: "English", reviewType: "educational", approvedKey: "englishApproved" },
  { code: "translations", name: "translations", reviewType: "language", approvedKey: "translationsApproved" },
];

// Languages approved one by one (not Luganda), as [code, approved] pairs.
function languageApprovals(review) {
  return Object.entries(review.languageApprovals || {});
}

function reviewSummary(review) {
  const translationsApproved = review.translationsApproved ?? review.lugandaApproved;
  const waitingLanguages = languageApprovals(review)
    .filter(([, approved]) => !approved)
    .map(([code]) => lessonLanguageName(code));
  if (review.englishApproved && translationsApproved && waitingLanguages.length) {
    return `English and translations approved, waiting for ${waitingLanguages.join(", ")}`;
  }
  if (review.englishApproved && translationsApproved) return "English and translations approved, ready to publish";
  if (review.englishApproved) return "English approved, translations waiting";
  if (translationsApproved) return "Translations approved, English waiting";
  return "Waiting for review";
}

function LessonLanguage({ code, name, content }) {
  if (!content) {
    return (
      <div>
        <h4>{name}</h4>
        <p>No {name} version yet.</p>
      </div>
    );
  }
  return (
    <div lang={code}>
      <h4>{name}: {content.title}</h4>
      {content.objectives?.length > 0 && (
        <>
          <h5>Objectives</h5>
          <ul>{content.objectives.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </>
      )}
      {content.sections?.map((section, index) => (
        <div key={index}>
          <h5>{section.heading}</h5>
          <p>{section.content}</p>
        </div>
      ))}
      {content.keyPoints?.length > 0 && (
        <>
          <h5>Key points</h5>
          <ul>{content.keyPoints.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </>
      )}
      {content.quiz?.length > 0 && (
        <>
          <h5>Quiz</h5>
          <ol>
            {content.quiz.map((item, index) => (
              <li key={index}>
                {item.question}
                <ul>
                  {item.options.map((option, optionIndex) => (
                    <li key={optionIndex}>
                      {option}
                      {optionIndex === item.correctAnswerIndex ? " (correct answer)" : ""}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

const INTRO = "Instructors send lessons here once they have checked the AI draft. Read the English version and the translations, approve them or ask for changes, then publish the lesson.";

// A queue of lessons waiting for review. Organisation admins see their
// organisation's lessons; platform admins pass the platform queue endpoint.
export default function LessonReview({ organisationId, endpoint, intro = INTRO }) {
  const queuePath = endpoint || `/api/v1/organisations/${organisationId}/lessons/review`;
  const [queue, setQueue] = useState({ waiting: [], published: [] });
  const [loading, setLoading] = useState(true);
  const [openLesson, setOpenLesson] = useState(null);
  const [comments, setComments] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const { t } = useLanguage();

  const load = useCallback(async () => {
    const payload = await apiRequest(queuePath);
    setQueue({ waiting: payload.waiting || [], published: payload.published || [] });
  }, [queuePath]);

  useEffect(() => {
    let active = true;
    load()
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 403) setForbidden(true);
        else setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load]);

  async function act(path, body, message) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(path, { method: "POST", body });
      setNotice(message);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  function approve(lesson, language) {
    const message = language.code === "en"
      ? `The English version of "${lesson.title}" is approved.`
      : `The translations of "${lesson.title}" are approved.`;
    return act(
      `/api/v1/lessons/${lesson.id}/reviews`,
      { reviewType: language.reviewType, decision: "approved", comments: comments[lesson.id] || "" },
      message,
    );
  }

  function approveLanguage(lesson, code) {
    return act(
      `/api/v1/lessons/${lesson.id}/languages/${code}/approval`,
      { comments: comments[lesson.id] || "" },
      `The ${lessonLanguageName(code)} version of "${lesson.title}" is approved.`,
    );
  }

  function requestChanges(lesson) {
    const comment = (comments[lesson.id] || "").trim();
    if (!comment) {
      setNotice("");
      setError("Write a comment so the instructor knows what to change.");
      return undefined;
    }
    const reviewType = lesson.review.englishApproved ? "language" : "educational";
    return act(
      `/api/v1/lessons/${lesson.id}/reviews`,
      { reviewType, decision: "changes_requested", comments: comment },
      `"${lesson.title}" was sent back to the instructor.`,
    );
  }

  if (forbidden) return null;

  return (
    <section className="section" aria-labelledby="lesson-review-heading">
      <div className="section-title">
        <span className="eyebrow">{t("Lesson review")}</span>
        <h2 id="lesson-review-heading">{t("Lessons awaiting review")}</h2>
        <p>{t(intro)}</p>
      </div>

      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}

      {loading ? (
        <p role="status">{t("Loading lessons...")}</p>
      ) : queue.waiting.length === 0 ? (
        <p>{t("No lessons are waiting for review.")}</p>
      ) : (
        <div className="stack">
          {queue.waiting.map((lesson) => {
            const open = openLesson === lesson.id;
            const translationsApproved = lesson.review.translationsApproved
              ?? lesson.review.lugandaApproved;
            const ownLanguages = languageApprovals(lesson.review);
            const bothApproved = lesson.review.englishApproved && translationsApproved
              && ownLanguages.every(([, approved]) => approved);
            return (
              <article className="card" key={lesson.id}>
                <span className="tag">{t(reviewSummary(lesson.review))}</span>
                <h3 data-preserve-language>{lesson.title}</h3>
                {lesson.courseTitle && (
                  <p>{lesson.moduleTitle ? `${lesson.courseTitle}, ${lesson.moduleTitle}` : lesson.courseTitle}</p>
                )}
                {lesson.instructorName && <p>From {lesson.instructorName}</p>}
                {lesson.description && <p>{lesson.description}</p>}
                <div className="cluster">
                  <button
                    className="btn btn-secondary"
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenLesson(open ? null : lesson.id)}
                  >
                    {t(open ? "Hide lesson" : "Read lesson")}
                  </button>
                  {bothApproved && (
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={busy}
                      onClick={() => act(
                        `/api/v1/lessons/${lesson.id}/publish`,
                        {},
                        `"${lesson.title}" is published. Students in assigned classes can open it.`,
                      )}
                    >
                      {t("Publish")}
                    </button>
                  )}
                </div>
                {open && (
                  <>
                    <div className="two-column">
                      {Object.keys(lesson.content || {}).map((code) => (
                        <LessonLanguage
                          key={code}
                          code={code}
                          name={lessonLanguageName(code)}
                          content={lesson.content[code]}
                        />
                      ))}
                    </div>
                    <label className="form-field">
                      <span className="form-label">Comment for the instructor (optional when approving)</span>
                      <textarea
                        className="form-control"
                        maxLength={4000}
                        value={comments[lesson.id] || ""}
                        onChange={(event) => setComments({ ...comments, [lesson.id]: event.target.value })}
                      />
                    </label>
                    <div className="cluster">
                      {LANGUAGES.map((language) => {
                        const approved = language.code === "translations"
                          ? translationsApproved
                          : lesson.review[language.approvedKey];
                        return (
                        <button
                          key={language.code}
                          className="btn btn-primary"
                          type="button"
                          disabled={busy || approved}
                          onClick={() => approve(lesson, language)}
                        >
                          {approved
                            ? `${language.code === "en" ? "English" : "Translations"} approved`
                            : `Approve ${language.name}`}
                        </button>
                        );
                      })}
                      {ownLanguages.map(([code, approved]) => (
                        <button
                          key={code}
                          className="btn btn-primary"
                          type="button"
                          disabled={busy || approved}
                          onClick={() => approveLanguage(lesson, code)}
                        >
                          {approved
                            ? `${lessonLanguageName(code)} approved`
                            : `Approve ${lessonLanguageName(code)}`}
                        </button>
                      ))}
                      <button
                        className="btn btn-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => requestChanges(lesson)}
                      >
                        {t("Request changes")}
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {queue.published.length > 0 && (
        <>
          <h3>{t("Published lessons")}</h3>
          <ul className="stack">
            {queue.published.map((lesson) => (
              <li className="cluster" key={lesson.id}>
                <span>
                  {lesson.title}
                  {lesson.instructorName ? `, from ${lesson.instructorName}` : ""}
                </span>
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={busy}
                  aria-label={`Unpublish ${lesson.title}`}
                  onClick={() => act(
                    `/api/v1/lessons/${lesson.id}/unpublish`,
                    {},
                    `"${lesson.title}" is unpublished. Students can no longer open it.`,
                  )}
                >
                  {t("Unpublish")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
