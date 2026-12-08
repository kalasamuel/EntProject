import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CopyLinkField from "../components/CopyLinkField.jsx";
import { apiRequest, formatDate, organisationsWithRole, useApi, useSession } from "../lib/api.js";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { InstructorHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import InstructorLessonWorkflow from "./InstructorLessonWorkflow.jsx";
import { SKILL_STATUS_LABELS, evidenceLabel } from "../lib/skills.js";
import instructorStyles from "../styles/legacy/pages/instructor.css?inline";
import instructorClassesStyles from "../styles/instructor-classes.css?inline";

function InstructorLayout({ currentPath, children }) {
  return (
    <LocalizedContent page={currentPath}>
      <>
        <style>{instructorStyles}</style>
        <PageFontLoader
          includeCaveat={currentPath === "/pages/instructor/dashboard.html"}
        />
        <InstructorHeader currentPath={currentPath} />
        {children}
      </>
    </LocalizedContent>
  );
}

// Values are worked out at render time, so they are translated here.
function SummaryCard({ title, value, tone }) {
  const { t } = useLanguage();
  const toneClass = {
    purple: "summary-purple",
    yellow: "summary-yellow",
    blue: "summary-blue",
    orange: "summary-orange",
  }[tone];

  return (
    <article className={`summary-card ${toneClass}`}>
      <p>{title}</p>
      <h2>{t(String(value))}</h2>
    </article>
  );
}

const PASS_MARK = 70;

function average(values) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function bestScores(result) {
  return result.students.flatMap((student) =>
    Object.values(student.scores).filter(Boolean).map((score) => score.bestPercentage));
}

function percentLabel(value) {
  return value === null ? "No scores yet" : `${value}%`;
}

// The instructor's active classes with the quiz results of each.
function useTeachingResults() {
  const [state, setState] = useState({ status: "loading", classes: [], error: "" });
  useEffect(() => {
    let active = true;
    apiRequest("/api/v1/classes")
      .then(async (payload) => {
        const classes = payload.classes || [];
        const results = await Promise.all(classes.map((item) =>
          apiRequest(`/api/v1/classes/${encodeURIComponent(item.id)}/results`)
            .catch(() => ({ lessons: [], students: [] }))));
        if (active) {
          setState({
            status: "ready",
            classes: classes.map((item, index) => ({ ...item, results: results[index] })),
            error: "",
          });
        }
      })
      .catch((error) => active && setState({ status: "error", classes: [], error: error.message }));
    return () => { active = false; };
  }, []);
  return state;
}

// Students with a lesson not taken yet or a best score under the pass mark.
function studentsNeedingAttention(classes, limit = 5) {
  const list = [];
  for (const item of classes) {
    for (const student of item.results.students) {
      const lessons = item.results.lessons;
      const missing = lessons.filter((lesson) => !student.scores[lesson.id]).length;
      const low = lessons.filter((lesson) => {
        const score = student.scores[lesson.id];
        return score && score.bestPercentage < PASS_MARK;
      });
      if (!missing && !low.length) continue;
      const reasons = [];
      if (low.length) reasons.push(`${low.length} lesson${low.length === 1 ? "" : "s"} below ${PASS_MARK}%`);
      if (missing) reasons.push(`${missing} lesson${missing === 1 ? "" : "s"} not taken`);
      list.push({
        key: `${item.id}:${student.id}`,
        classId: item.id,
        className: item.title,
        studentId: student.id,
        name: student.name || student.email,
        reason: reasons.join(", "),
      });
    }
  }
  return list.slice(0, limit);
}

function countOf(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function learnerDetailPath(classId, studentId) {
  return `/pages/instructor/learner-detail.html?class=${encodeURIComponent(classId)}&student=${encodeURIComponent(studentId)}`;
}

export function DashboardPage({ currentPath }) {
  const session = useSession();
  const teaching = useTeachingResults();
  const firstName = session.user?.name?.trim().split(/\s+/)[0] || "Teacher";
  const classes = teaching.classes;
  const ready = teaching.status === "ready";
  const sum = (key) => classes.reduce((total, item) => total + item[key], 0);
  const overall = average(classes.flatMap((item) => bestScores(item.results)));
  const attention = studentsNeedingAttention(classes);
  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Instructor space</span>
            <h1>
              Good Morning, <span className="text-purple">{firstName}</span>
            </h1>
            <p>Here is a quick view of your teaching responsibilities.</p>
          </div>
          <div className="cluster">
            <Link className="btn btn-secondary" to="/pages/instructor/classes.html#lesson-upload">
              Add video lesson
            </Link>
            <Link className="btn btn-primary" to="/pages/instructor/classes.html">
              View my classes
            </Link>
          </div>
        </div>

        {teaching.status === "error" && <p className="card" role="alert">{teaching.error}</p>}

        <section className="summary-grid">
          <SummaryCard title="Active classes" value={ready ? String(classes.length) : "-"} tone="purple" />
          <SummaryCard title="Students" value={ready ? String(sum("studentCount")) : "-"} tone="yellow" />
          <SummaryCard title="Lessons assigned" value={ready ? String(sum("lessonCount")) : "-"} tone="blue" />
          <SummaryCard title="Average best score" value={ready ? percentLabel(overall) : "-"} tone="orange" />
        </section>

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Class overview</span>
            <h2>Your classes</h2>
          </div>
          {teaching.status === "loading" && <p role="status">Loading classes...</p>}
          {ready && !classes.length && (
            <p className="card">
              You have no active classes yet. <Link to="/pages/instructor/classes.html">Create a class</Link> to invite students.
            </p>
          )}
          <div className="instructor-grid">
            {classes.map((item, index) => {
              const score = average(bestScores(item.results));
              return (
                <article key={item.id} className={`card class-card${index % 3 === 0 ? " card-yellow" : index % 3 === 1 ? " card-blue" : ""}`}>
                  <span className="tag">Active</span>
                  <h2 data-preserve-language>{item.title}</h2>
                  <p>{`${countOf(item.studentCount, "student")} · ${countOf(item.lessonCount, "lesson")}`}</p>
                  <div className="progress">
                    <div className="progress-value" style={{ width: `${score || 0}%` }} />
                  </div>
                  <p>{score === null ? "No quiz scores yet" : `${score}% average best score`}</p>
                  <Link className="btn btn-primary" to={`/pages/instructor/class-detail.html?id=${encodeURIComponent(item.id)}`}>
                    View class
                  </Link>
                </article>
              );
            })}
          </div>
        </section>

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Instructional attention</span>
            <h2>Learners to check in with</h2>
          </div>
          {ready && !attention.length && (
            <p className="card">No one needs a check in right now. Students who miss a lesson or score under {PASS_MARK}% show here.</p>
          )}
          {attention.length > 0 && (
            <div className="attention-list">
              {attention.map((item) => (
                <div className="attention-item" key={item.key}>
                  <span>
                    <strong data-preserve-language>{item.name}</strong>
                    <br />
                    <small><span data-preserve-language>{item.className}</span>: {item.reason}</small>
                  </span>
                  <Link className="btn btn-secondary" to={learnerDetailPath(item.classId, item.studentId)}>
                    View
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </InstructorLayout>
  );
}

export function ClassesPage({ currentPath }) {
  const session = useSession();
  const [filter, setFilter] = useState("active");
  const [classes, setClasses] = useState([]);
  const [cohorts, setCohorts] = useState([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [courseOptions, setCourseOptions] = useState([]);
  const [organisationId, setOrganisationId] = useState("");
  const reload = () => setVersion((current) => current + 1);

  useEffect(() => {
    let active = true;
    apiRequest("/api/v1/classes?includeArchived=true")
      .then((payload) => active && setClasses(payload.classes || []))
      .catch((requestError) => active && requestError.status !== 401 && setError(requestError.message));
    return () => { active = false; };
  }, [version]);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/analytics/instructor/cohorts", { credentials: "include" })
      .then((response) => response.ok ? response.json() : { cohorts: [] })
      .then((payload) => {
        if (active) setCohorts(payload.cohorts || []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const organisations = organisationsWithRole(session.memberships, ["instructor", "organisation_admin"]);
  const chosenOrganisation = organisationId || organisations[0]?.id || "";

  useEffect(() => {
    if (!chosenOrganisation) return undefined;
    let active = true;
    apiRequest(`/api/v1/classes/course-options?organisationId=${encodeURIComponent(chosenOrganisation)}`)
      .then((payload) => active && setCourseOptions(payload.courses || []))
      .catch(() => active && setCourseOptions([]));
    return () => { active = false; };
  }, [chosenOrganisation]);

  async function createClass(event) {
    event.preventDefault();
    setError("");
    setCreating(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await apiRequest("/api/v1/classes", {
        method: "POST",
        body: {
          title: form.get("title"),
          description: form.get("description"),
          courseId: form.get("courseId"),
          organisationId: form.get("organisationId") || undefined,
        },
      });
      formElement.reset();
      reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCreating(false);
    }
  }

  const activeClasses = classes.filter((item) => item.status === "active");
  const visibleClasses = filter ? classes.filter((item) => item.status === filter) : classes;

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <style>{instructorClassesStyles}</style>
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Teaching groups</span>
            <h1>
              My <span className="text-purple">Classes</span>
            </h1>
            <p>Create a class for a course, invite students and follow their progress.</p>
          </div>
          <select
            className="select-control instructor-class-filter"
            aria-label="Filter classes"
            data-class-filter
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">All classes</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {session.status === "signed-out" && (
          <p className="card" role="alert">
            Please <Link to="/pages/auth/login.html">sign in</Link> to manage your classes.
          </p>
        )}

        <section className="card class-create-card" aria-labelledby="new-class-heading">
          <h2 id="new-class-heading">Create a class</h2>
          <form className="class-create-form" onSubmit={createClass}>
            <div className="form-field">
              <label className="form-label" htmlFor="class-title">Class name</label>
              <input className="form-control" id="class-title" name="title" minLength="2" maxLength="120" required />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="class-description">Description (optional)</label>
              <textarea className="form-control" id="class-description" name="description" rows={3} maxLength="2000" />
            </div>
            {organisations.length > 1 && (
              <div className="form-field">
                <label className="form-label" htmlFor="class-organisation">Organisation</label>
                <select
                  className="select-control"
                  id="class-organisation"
                  name="organisationId"
                  required
                  value={chosenOrganisation}
                  onChange={(event) => setOrganisationId(event.target.value)}
                >
                  {organisations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
            <div className="form-field">
              <label className="form-label" htmlFor="class-course">Course</label>
              <select className="select-control" id="class-course" name="courseId" required defaultValue="">
                <option value="" disabled>Choose the course this class will take</option>
                {courseOptions.map((course) => (
                  <option key={course.id} value={course.id} data-preserve-language>
                    {course.ownership === "platform" ? course.title : `${course.title} (your organisation)`}
                  </option>
                ))}
              </select>
              <p className="form-note">Students who join the class are enrolled in this course and see all of its published lessons.</p>
            </div>
            {error && <p className="form-status" role="alert">{error}</p>}
            <button className="btn btn-primary" type="submit" disabled={creating}>
              {creating ? "Creating..." : "Create class"}
            </button>
          </form>
        </section>

        <div className="instructor-grid">
          {visibleClasses.map((item, index) => (
            <article
              key={item.id}
              className={`card class-card ${index % 2 === 0 ? "card-yellow" : "card-blue"}`}
              data-class-card
              data-status={item.status}
            >
              <span className="tag">{item.status === "active" ? "Active" : "Archived"}</span>
              <h2>{item.title}</h2>
              <p data-preserve-language>{item.courseTitle || "No course chosen yet"}</p>
              <p>
                {item.studentCount} student{item.studentCount === 1 ? "" : "s"}
                {item.invitedCount > 0 ? `, ${item.invitedCount} invited` : ""}
              </p>
              <p>{item.lessonCount} lesson{item.lessonCount === 1 ? "" : "s"}</p>
              <Link className="btn btn-primary" to={`/pages/instructor/class-detail.html?id=${encodeURIComponent(item.id)}`}>
                View details
              </Link>
            </article>
          ))}
          {session.status === "signed-in" && visibleClasses.length === 0 && (
            <p className="card">No classes here yet. Create one above to start inviting students.</p>
          )}
        </div>

        <InstructorLessonWorkflow classes={activeClasses} onAssigned={reload} />

        {cohorts.length > 0 && (
          <section className="section">
            <div className="section-title">
              <span className="eyebrow">Programmes</span>
              <h2>Programme cohorts</h2>
            </div>
            <div className="instructor-grid">
              {cohorts.map((cohort) => (
                <article key={cohort.id} className="card class-card" data-status={cohort.status}>
                  <span className="tag">{cohort.status}</span>
                  <h2>{cohort.title}</h2>
                  <p>{cohort.programme_title || "Programme"}, {cohort.learner_count || 0} learners</p>
                  <div className="progress">
                    <div className="progress-value" style={{ width: `${Number(cohort.average_progress || 0)}%` }} />
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </InstructorLayout>
  );
}

function averageScore(students, lessonId) {
  const scores = students
    .map((student) => (lessonId ? student.scores[lessonId] : null) ?? null)
    .filter(Boolean)
    .map((score) => score.bestPercentage);
  return scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
}

export function ClassDetailPage({ currentPath }) {
  const [searchParams] = useSearchParams();
  const classId = searchParams.get("id");
  const [detail, setDetail] = useState(null);
  const [results, setResults] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [courseOptions, setCourseOptions] = useState([]);
  const [inviteResults, setInviteResults] = useState([]);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [version, setVersion] = useState(0);
  const [sending, setSending] = useState(false);
  const reload = () => setVersion((current) => current + 1);

  useEffect(() => {
    if (!classId) return undefined;
    let active = true;
    Promise.all([
      apiRequest(`/api/v1/classes/${encodeURIComponent(classId)}`),
      apiRequest(`/api/v1/classes/${encodeURIComponent(classId)}/results`),
      apiRequest("/api/instructor/lessons"),
    ]).then(([classPayload, resultPayload, lessonPayload]) => {
      if (!active) return;
      setDetail(classPayload.class);
      setResults(resultPayload);
      setLessons(lessonPayload.lessons || []);
      if (!classPayload.class.course) {
        apiRequest(`/api/v1/classes/course-options?organisationId=${encodeURIComponent(classPayload.class.organisationId)}`)
          .then((payload) => active && setCourseOptions(payload.courses || []))
          .catch(() => {});
      }
    }).catch((requestError) => active && setMessage({ type: "error", text: requestError.message }));
    return () => { active = false; };
  }, [classId, version]);

  async function run(action, success) {
    setMessage({ type: "", text: "" });
    try {
      await action();
      if (success) setMessage({ type: "status", text: success });
      reload();
    } catch (requestError) {
      setMessage({ type: "error", text: requestError.message });
    }
  }

  async function addStudents(event) {
    event.preventDefault();
    setSending(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setMessage({ type: "", text: "" });
    try {
      const payload = await apiRequest(`/api/v1/classes/${classId}/students`, {
        method: "POST",
        body: { emails: [form.get("emails")] },
      });
      setInviteResults(payload.results);
      formElement.reset();
    } catch (requestError) {
      if (requestError.payload?.results) setInviteResults(requestError.payload.results);
      else setMessage({ type: "error", text: requestError.message });
    } finally {
      setSending(false);
      reload();
    }
  }

  function exportResults() {
    if (!results) return;
    const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const header = ["Student", "Email", ...results.lessons.map((lesson) => lesson.title)];
    const rows = results.students.map((student) => [
      student.name,
      student.email,
      ...results.lessons.map((lesson) => {
        const score = student.scores[lesson.id];
        return score ? `${score.bestPercentage}%` : "";
      }),
    ]);
    const csv = [header, ...rows].map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${detail.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-results.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!classId) {
    return (
      <InstructorLayout currentPath={currentPath}>
        <main className="page-main">
          <h1>Class details</h1>
          <p>Choose a class from <Link to="/pages/instructor/classes.html">My Classes</Link> to see its students and lessons.</p>
        </main>
      </InstructorLayout>
    );
  }

  const assignedIds = new Set(detail?.lessons.map((lesson) => lesson.id));
  // Lecturer uploads in the Class lessons course can be added as extra lessons.
  const assignable = lessons.filter((lesson) =>
    !assignedIds.has(lesson.id)
    && lesson.course_id === detail?.uploadCourseId
    && ["processing_complete", "published", "unpublished"].includes(lesson.status));
  const saveSettings = (lesson, change) => run(
    () => apiRequest(`/api/v1/classes/${classId}/lessons/${lesson.id}/settings`, {
      method: "PATCH",
      body: { hidden: lesson.hidden, opensAt: lesson.opensAt, ...change },
    }),
    "Lesson settings saved.",
  );
  const students = results?.students || [];
  const classAverage = (() => {
    const values = students.flatMap((student) => Object.values(student.scores).filter(Boolean).map((score) => score.bestPercentage));
    return values.length ? `${Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)}%` : "No scores yet";
  })();

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        {message.text && (
          <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
        )}
        {!detail ? (
          !message.text && <p role="status">Loading class...</p>
        ) : (
          <>
            <div className="instructor-top">
              <div>
                <span className="eyebrow">{detail.status === "active" ? "Active class" : "Archived class"}</span>
                <h1>{detail.title}</h1>
                {detail.course && <p data-preserve-language>{detail.course.title}</p>}
                {detail.description && <p>{detail.description}</p>}
              </div>
              <div className="cluster">
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => run(
                    () => apiRequest(`/api/v1/classes/${classId}`, {
                      method: "PATCH",
                      body: { status: detail.status === "active" ? "archived" : "active" },
                    }),
                    detail.status === "active" ? "Class archived." : "Class restored.",
                  )}
                >
                  {detail.status === "active" ? "Archive class" : "Restore class"}
                </button>
                <button className="btn btn-primary" type="button" onClick={exportResults} disabled={!students.length}>
                  Export results
                </button>
              </div>
            </div>

            <section className="summary-grid">
              <SummaryCard title="Students" value={String(detail.studentCount)} tone="purple" />
              <SummaryCard title="Waiting to join" value={String(detail.invitedCount)} tone="yellow" />
              <SummaryCard title="Lessons" value={String(detail.lessonCount)} tone="blue" />
              <SummaryCard title="Average best score" value={classAverage} tone="orange" />
            </section>

            <section className="section two-column">
              <div className="card" aria-labelledby="add-students-heading">
                <h2 id="add-students-heading">Add students</h2>
                <p>Enter email addresses. Students who already belong to your organisation join straight away; everyone else gets an invitation.</p>
                <form onSubmit={addStudents}>
                  <div className="form-field">
                    <label className="form-label" htmlFor="student-emails">Student emails</label>
                    <textarea
                      className="form-control"
                      id="student-emails"
                      name="emails"
                      placeholder="amina@example.org, peter@example.org"
                      required
                      disabled={detail.status !== "active"}
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" disabled={sending || detail.status !== "active"}>
                    {sending ? "Adding..." : "Add students"}
                  </button>
                </form>
                {inviteResults.length > 0 && (
                  <div className="activity-list" aria-label="Student invitation results">
                    {inviteResults.map((result) => (
                      <div className="activity-item" key={result.email} style={{ display: "block" }}>
                        <strong>{result.email}</strong>{" "}
                        {result.error && <span role="alert">{result.error}</span>}
                        {result.status === "active" && <span>Added to the class.</span>}
                        {result.status === "invited" && (
                          <>
                            <span>{result.delivery?.sent ? "Invitation emailed." : "Email could not be sent. Share the link instead."}</span>
                            <CopyLinkField url={result.inviteUrl} label={`Invitation link for ${result.email}`} />
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card card-blue" aria-labelledby="class-lessons-heading">
                <h2 id="class-lessons-heading">Lessons</h2>
                {!detail.course && (
                  <form
                    className="stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const courseId = new FormData(event.currentTarget).get("courseId");
                      run(
                        () => apiRequest(`/api/v1/classes/${classId}`, { method: "PATCH", body: { courseId } }),
                        "Course saved. The students are now enrolled in it.",
                      );
                    }}
                  >
                    <p>This class was made before classes had a course. Choose the course it takes so its students are enrolled and can be assessed.</p>
                    <div className="form-field">
                      <label className="form-label" htmlFor="class-course-choice">Course</label>
                      <select className="select-control" id="class-course-choice" name="courseId" required defaultValue="">
                        <option value="" disabled>Choose a course</option>
                        {courseOptions.map((course) => (
                          <option key={course.id} value={course.id} data-preserve-language>{course.title}</option>
                        ))}
                      </select>
                    </div>
                    <button className="btn btn-primary" type="submit">Save course</button>
                  </form>
                )}
                {detail.course && (
                  <>
                    <p>Students see every published lesson in this course. Hide a lesson or choose the day it opens.</p>
                    <div className="activity-list" aria-label="Course lessons">
                      {detail.courseLessons.map((lesson) => (
                        <div className="activity-item" key={lesson.id} data-course-lesson>
                          <span>
                            <strong data-preserve-language>{lesson.title}</strong>
                            {lesson.moduleTitle && <><br /><small data-preserve-language>{lesson.moduleTitle}</small></>}
                          </span>
                          <span className="tag">
                            {lesson.hidden
                              ? "Hidden"
                              : lesson.opensAt && new Date(lesson.opensAt) > new Date()
                                ? `Opens ${formatDate(lesson.opensAt)}`
                                : "Visible to students"}
                          </span>
                          {detail.status === "active" && (
                            <span className="cluster">
                              <button className="btn btn-secondary" type="button" onClick={() => saveSettings(lesson, { hidden: !lesson.hidden })}>
                                {lesson.hidden ? "Show" : "Hide"}
                              </button>
                              <input
                                className="form-control"
                                type="date"
                                style={{ maxWidth: "11rem" }}
                                aria-label={`Opening date for ${lesson.title}`}
                                value={lesson.opensAt ? lesson.opensAt.slice(0, 10) : ""}
                                onChange={(event) => saveSettings(lesson, { opensAt: event.target.value || null })}
                              />
                            </span>
                          )}
                        </div>
                      ))}
                      {!detail.courseLessons.length && (
                        <div className="activity-item"><span>No lessons in this course are published yet.</span></div>
                      )}
                    </div>
                  </>
                )}
                <h3>Extra lessons</h3>
                <div className="activity-list" aria-label="Extra lessons">
                  {detail.extraLessons.map((lesson) => (
                    <div className="activity-item" key={lesson.id}>
                      <span data-preserve-language>{lesson.title}</span>
                      <span className="tag">{lesson.published ? "Visible to students" : "Not published yet"}</span>
                      <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={() => run(
                          () => apiRequest(`/api/v1/classes/${classId}/lessons/${lesson.id}`, { method: "DELETE" }),
                          `"${lesson.title}" removed from the class.`,
                        )}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  {!detail.extraLessons.length && (
                    <div className="activity-item"><span>Lessons you upload for this class appear here.</span></div>
                  )}
                </div>
                {assignable.length > 0 && detail.status === "active" && (
                  <div className="form-field">
                    <label className="form-label" htmlFor="assign-lesson">Add one of your lessons</label>
                    <select
                      className="select-control"
                      id="assign-lesson"
                      value=""
                      onChange={(event) => event.target.value && run(
                        () => apiRequest(`/api/v1/classes/${classId}/lessons/${event.target.value}`, { method: "PUT" }),
                        "Lesson added to the class.",
                      )}
                    >
                      <option value="">Choose a lesson</option>
                      {assignable.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
                    </select>
                  </div>
                )}
                <Link className="btn btn-secondary" to="/pages/instructor/classes.html#lesson-upload">Upload a new lesson</Link>
              </div>
            </section>

            <section className="section">
              <h2>Students and quiz results</h2>
              <div className="table-wrap">
                <table className="data-table instructor-table">
                  <caption className="sr-only">Students in {detail.title}</caption>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Status</th>
                      {results?.lessons.map((lesson) => <th key={lesson.id}>{lesson.title}</th>)}
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.students.map((student) => {
                      const row = students.find((item) => item.id === student.userId);
                      return (
                        <tr key={student.id}>
                          <td>
                            {student.status === "active" && student.userId ? (
                              <Link to={learnerDetailPath(classId, student.userId)}>{student.name || student.email}</Link>
                            ) : (student.name || student.email)}
                            <br /><small>{student.email}</small>
                          </td>
                          <td><span className="tag">{student.status === "active" ? "Joined" : "Invited"}</span></td>
                          {results?.lessons.map((lesson) => {
                            const score = row?.scores[lesson.id];
                            return (
                              <td key={lesson.id}>
                                {score ? `${score.bestPercentage}% (${score.attempts} attempt${score.attempts === 1 ? "" : "s"})` : "Not taken"}
                              </td>
                            );
                          })}
                          <td>
                            <button
                              className="btn btn-secondary"
                              type="button"
                              onClick={() => run(
                                () => apiRequest(`/api/v1/classes/${classId}/students/${student.id}`, { method: "DELETE" }),
                                `${student.email} removed from the class.`,
                              )}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {!detail.students.length && (
                      <tr><td colSpan={3 + (results?.lessons.length || 0)}>No students yet. Add some above.</td></tr>
                    )}
                  </tbody>
                  {students.length > 0 && results?.lessons.length > 0 && (
                    <tfoot>
                      <tr>
                        <th scope="row" colSpan={2}>Average best score</th>
                        {results.lessons.map((lesson) => {
                          const average = averageScore(students, lesson.id);
                          return <td key={lesson.id}>{average === null ? "" : `${average}%`}</td>;
                        })}
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </InstructorLayout>
  );
}

function LearnerSkills({ learnerId, courseId }) {
  const [skills, setSkills] = useState(null);
  const [options, setOptions] = useState([]);
  const [message, setMessage] = useState({ type: "", text: "" });
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/v1/learners/${encodeURIComponent(learnerId)}/competencies`)
      .then((payload) => active && setSkills(payload.competencies || []))
      .catch(() => active && setSkills([]));
    return () => { active = false; };
  }, [learnerId, version]);

  useEffect(() => {
    let active = true;
    async function load() {
      const forCourse = courseId
        ? (await apiRequest(`/api/v1/competencies?courseId=${encodeURIComponent(courseId)}`)).competencies || []
        : [];
      const list = forCourse.length ? forCourse : (await apiRequest("/api/v1/competencies")).competencies || [];
      if (active) setOptions(list);
    }
    load().catch(() => active && setOptions([]));
    return () => { active = false; };
  }, [courseId]);

  async function record(event) {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    setSaving(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await apiRequest(`/api/v1/competencies/${form.get("competencyId")}/learner/${encodeURIComponent(learnerId)}/evidence`, {
        method: "POST",
        body: {
          status: form.get("status"),
          level: Number(form.get("level")),
          evidenceType: "observation",
          evidence: { note: form.get("note") },
        },
      });
      formElement.reset();
      setMessage({ type: "status", text: "Skill recorded." });
      setVersion((current) => current + 1);
    } catch (requestError) {
      setMessage({ type: "error", text: requestError.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="section two-column" aria-labelledby="learner-skills-heading">
      <div className="card">
        <h2 id="learner-skills-heading">Skills</h2>
        {!skills && <p role="status">Loading skills...</p>}
        {skills && !skills.length && <p>No skills are recorded for this student yet.</p>}
        <div className="activity-list">
          {(skills || []).map((skill) => (
            <div className="activity-item activity-item--stacked" key={skill.competencyId} data-skill>
              <strong data-preserve-language>{skill.code}: {skill.title}</strong>
              <span>
                {SKILL_STATUS_LABELS[skill.status] || skill.status}, level {skill.level} of 5.
                {" "}{evidenceLabel(skill.evidenceType)}, {formatDate(skill.demonstratedAt || skill.updatedAt)}.
              </span>
              {skill.note && <span data-preserve-language>{skill.note}</span>}
            </div>
          ))}
        </div>
      </div>
      <form className="card stack" onSubmit={record} aria-labelledby="record-skill-heading">
        <h2 id="record-skill-heading">Record a skill</h2>
        <p>Record a skill you saw the student use in class.</p>
        <label className="form-field">
          <span className="form-label">Skill</span>
          <select className="select-control" name="competencyId" required defaultValue="">
            <option value="" disabled>Choose a skill</option>
            {options.map((option) => (
              <option key={option.id} value={option.id} data-preserve-language>{option.code}: {option.title}</option>
            ))}
          </select>
        </label>
        <div className="cluster">
          <label className="form-field">
            <span className="form-label">Result</span>
            <select className="select-control" name="status" defaultValue="demonstrated">
              {Object.entries(SKILL_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Level (0 to 5)</span>
            <select className="select-control" name="level" defaultValue="3">
              {[0, 1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}</option>)}
            </select>
          </label>
        </div>
        <label className="form-field">
          <span className="form-label">What did they do?</span>
          <textarea className="form-control" name="note" rows="3" maxLength="1000" />
        </label>
        {message.text && (
          <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
        )}
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Record skill"}</button>
      </form>
    </section>
  );
}

export function LearnerDetailPage({ currentPath }) {
  const [searchParams] = useSearchParams();
  const classId = searchParams.get("class");
  const studentId = searchParams.get("student");
  const path = classId && studentId
    ? `/api/v1/classes/${encodeURIComponent(classId)}/students/${encodeURIComponent(studentId)}`
    : null;
  const detail = useApi(path);
  const data = detail.data;
  const lastAttempt = data?.lessons
    .map((lesson) => lesson.lastAttemptAt)
    .filter(Boolean)
    .sort()
    .at(-1);

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        {!path && (
          <>
            <h1>Learner details</h1>
            <p>Open a student from a class in <Link to="/pages/instructor/classes.html">My Classes</Link> to see their scores.</p>
          </>
        )}
        {path && detail.status === "loading" && <p role="status">Loading learner...</p>}
        {path && detail.status === "error" && <p className="card" role="alert">{detail.error}</p>}
        {data && (
          <>
            <div className="instructor-top">
              <div>
                <span className="eyebrow">Learner in <span data-preserve-language>{data.class.title}</span></span>
                <h1>
                  <span className="text-purple" data-preserve-language>{data.student.name || data.student.email}</span>
                </h1>
                <p data-preserve-language>{data.student.email}</p>
              </div>
              <Link className="btn btn-secondary" to={`/pages/instructor/class-detail.html?id=${encodeURIComponent(data.class.id)}`}>
                Back to class
              </Link>
            </div>

            <section className="summary-grid">
              <SummaryCard title="Lessons taken" value={`${data.lessonsAttempted}/${data.lessons.length}`} tone="purple" />
              <SummaryCard title="Average best score" value={percentLabel(data.averagePercentage)} tone="yellow" />
              <SummaryCard
                title={`Passed (${PASS_MARK}% or more)`}
                value={String(data.lessons.filter((lesson) => lesson.bestPercentage !== null && lesson.bestPercentage >= PASS_MARK).length)}
                tone="blue"
              />
              <SummaryCard title="Last quiz" value={lastAttempt ? formatDate(lastAttempt) : "None yet"} tone="orange" />
            </section>

            <section className="section">
              <h2>Lesson scores</h2>
              <div className="table-wrap">
                <table className="data-table instructor-table">
                  <thead>
                    <tr>
                      <th>Lesson</th>
                      <th>Best score</th>
                      <th>Attempts</th>
                      <th>Last attempt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lessons.map((lesson) => (
                      <tr key={lesson.id}>
                        <td data-preserve-language>{lesson.title}</td>
                        <td>{lesson.bestPercentage === null ? "Not taken" : `${lesson.bestPercentage}%`}</td>
                        <td>{lesson.attempts}</td>
                        <td>{formatDate(lesson.lastAttemptAt)}</td>
                      </tr>
                    ))}
                    {!data.lessons.length && <tr><td colSpan={4}>No lessons are assigned to this class yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <LearnerSkills learnerId={data.student.id} courseId={data.class.courseId} />
          </>
        )}
      </main>
    </InstructorLayout>
  );
}

export function ReportsPage({ currentPath }) {
  const teaching = useTeachingResults();
  const [classId, setClassId] = useState("all");
  const classes = teaching.classes.filter((item) => classId === "all" || item.id === classId);
  const lessonRows = classes.flatMap((item) => item.results.lessons.map((lesson) => {
    const scores = item.results.students
      .map((student) => student.scores[lesson.id])
      .filter(Boolean)
      .map((score) => score.bestPercentage);
    return {
      key: `${item.id}:${lesson.id}`,
      title: classId === "all" ? `${item.title}: ${lesson.title}` : lesson.title,
      average: average(scores),
      taken: scores.length,
      students: item.results.students.length,
    };
  }));
  const students = classes.flatMap((item) => item.results.students);
  const participating = students.filter((student) => Object.values(student.scores).some(Boolean)).length;
  const attempts = students.reduce((total, student) =>
    total + Object.values(student.scores).filter(Boolean).reduce((sum, score) => sum + score.attempts, 0), 0);

  function handleExport() {
    const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = [["Class", "Student", "Email", "Lesson", "Best score", "Attempts"]];
    for (const item of classes) {
      for (const student of item.results.students) {
        for (const lesson of item.results.lessons) {
          const score = student.scores[lesson.id];
          rows.push([item.title, student.name, student.email, lesson.title, score ? `${score.bestPercentage}%` : "", score ? score.attempts : 0]);
        }
      }
    }
    const csv = rows.map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    const name = classId === "all" ? "all-classes" : classes[0]?.title || "class";
    link.download = `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Instructor insights</span>
            <h1>
              Teaching <span className="text-purple">Reports</span>
            </h1>
            <p>Quiz scores and participation across your classes.</p>
          </div>
          <button className="btn btn-primary" type="button" onClick={handleExport} disabled={!students.length}>
            Export CSV
          </button>
        </div>

        <div className="filter-row">
          <select className="select-control" aria-label="Class" value={classId} onChange={(event) => setClassId(event.target.value)}>
            <option value="all">All classes</option>
            {teaching.classes.map((item) => <option key={item.id} value={item.id} data-preserve-language>{item.title}</option>)}
          </select>
        </div>

        {teaching.status === "loading" && <p role="status">Loading reports...</p>}
        {teaching.status === "error" && <p className="card" role="alert">{teaching.error}</p>}
        {teaching.status === "ready" && !teaching.classes.length && (
          <p className="card">Reports appear once you have a class with students and lessons.</p>
        )}

        {classes.length > 0 && (
          <section className="report-grid">
            <article className="card report-card card-yellow">
              <span className="eyebrow">Class results</span>
              <h2>Average best score by class</h2>
              {classes.map((item) => {
                const score = average(bestScores(item.results));
                return (
                  <div key={item.id}>
                    <div className="metric-row">
                      <span data-preserve-language>{item.title}</span>
                      <strong>{percentLabel(score)}</strong>
                    </div>
                    <div className="progress">
                      <div className="progress-value" style={{ width: `${score || 0}%` }} />
                    </div>
                  </div>
                );
              })}
            </article>

            <article className="card report-card card-blue">
              <span className="eyebrow">Lesson quizzes</span>
              <h2>Average best score by lesson</h2>
              {!lessonRows.length && <p>No lessons are assigned yet.</p>}
              {lessonRows.map((row) => (
                <div key={row.key}>
                  <div className="metric-row">
                    <span data-preserve-language>{row.title}</span>
                    <strong>{percentLabel(row.average)}</strong>
                  </div>
                  <div className="progress">
                    <div className="progress-value" style={{ width: `${row.average || 0}%` }} />
                  </div>
                  <small>{`Taken by ${row.taken}/${row.students} students`}</small>
                </div>
              ))}
            </article>

            <article className="card report-card">
              <span className="eyebrow">Participation</span>
              <h2>Students taking quizzes</h2>
              <div className="metric-row">
                <span>Students with at least one quiz</span>
                <strong>{participating}/{students.length}</strong>
              </div>
              <div className="progress">
                <div className="progress-value" style={{ width: `${students.length ? Math.round((participating / students.length) * 100) : 0}%` }} />
              </div>
              <div className="metric-row">
                <span>Quiz attempts</span>
                <strong>{attempts}</strong>
              </div>
            </article>
          </section>
        )}
      </main>
    </InstructorLayout>
  );
}

const OUTCOME_LABELS = {
  achieved: "Skill shown",
  partially_achieved: "Partly shown",
  not_achieved: "Not shown yet",
};

function MarkForm({ submission, competencies, onSaved }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/api/v1/practical-submissions/${submission.id}/review`, {
        method: "PATCH",
        body: {
          score: Number(form.get("score")),
          competenceOutcome: form.get("outcome"),
          comments: form.get("comments"),
          competencyIds: form.getAll("competencyIds"),
        },
      });
      onSaved(submission);
    } catch (requestError) {
      setError(requestError.message);
      setSaving(false);
    }
  }

  return (
    <form className="stack" onSubmit={save} aria-label={`Mark the work of ${submission.learner.name}`}>
      <div className="cluster">
        <label className="form-field">
          <span className="form-label">Score (out of 100)</span>
          <input className="form-control" name="score" type="number" min="0" max="100" step="1" required />
        </label>
        <label className="form-field">
          <span className="form-label">Result</span>
          <select className="select-control" name="outcome" defaultValue="achieved">
            {Object.entries(OUTCOME_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <label className="form-field">
        <span className="form-label">Feedback for the student</span>
        <textarea className="form-control" name="comments" rows="3" maxLength="4000" />
      </label>
      {competencies.length > 0 && (
        <fieldset className="form-field">
          <legend className="form-label">Skills this work shows</legend>
          <div className="stack">
            {competencies.map((competency) => (
              <label key={competency.id}>
                <input type="checkbox" name="competencyIds" value={competency.id} />{" "}
                <span data-preserve-language>{competency.code}: {competency.title}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p className="form-status" role="alert">{error}</p>}
      <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Save mark"}</button>
    </form>
  );
}

export function PracticalWorkPage({ currentPath }) {
  const [status, setStatus] = useState("submitted");
  const [submissions, setSubmissions] = useState(null);
  const [competencies, setCompetencies] = useState({});
  const [marking, setMarking] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setSubmissions(null);
    apiRequest(`/api/v1/practical-submissions?status=${status}`)
      .then((payload) => active && setSubmissions(payload.submissions || []))
      .catch((requestError) => {
        if (!active) return;
        setSubmissions([]);
        if (requestError.status !== 401) setMessage({ type: "error", text: requestError.message });
      });
    return () => { active = false; };
  }, [status, version]);

  async function openMarking(submission) {
    setMarking(submission.id);
    const courseId = submission.course.id;
    if (!courseId || competencies[courseId]) return;
    try {
      const payload = await apiRequest(`/api/v1/competencies?courseId=${encodeURIComponent(courseId)}`);
      setCompetencies((current) => ({ ...current, [courseId]: payload.competencies || [] }));
    } catch {
      setCompetencies((current) => ({ ...current, [courseId]: [] }));
    }
  }

  function saved(submission) {
    setMarking("");
    setMessage({ type: "status", text: `Mark saved for ${submission.learner.name}.` });
    setVersion((current) => current + 1);
  }

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Marking</span>
            <h1>
              Practical <span className="text-purple">Work</span>
            </h1>
            <p>Read your students' practical answers, give a score and feedback, and record the skills they showed.</p>
          </div>
        </div>

        <div className="cluster" role="group" aria-label="Which work to show" style={{ marginBottom: "var(--space-5)" }}>
          {[["submitted", "Waiting to be marked"], ["reviewed", "Marked"]].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`btn ${status === value ? "btn-primary" : "btn-secondary"}`}
              aria-pressed={status === value}
              onClick={() => { setStatus(value); setMarking(""); }}
            >
              {label}
            </button>
          ))}
        </div>

        {message.text && (
          <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
        )}
        {!submissions && <p role="status">Loading practical work...</p>}
        {submissions && !submissions.length && (
          <p className="card">{status === "submitted" ? "Nothing is waiting to be marked." : "No marked work yet."}</p>
        )}

        <section className="stack section">
          {(submissions || []).map((submission) => (
            <article className="card" key={submission.id} data-practical-submission>
              <span className="eyebrow" data-preserve-language>
                {submission.course.title}, {submission.assessment.title}
              </span>
              <h2>{submission.learner.name}</h2>
              <p>{submission.learner.email}. Sent {formatDate(submission.submittedAt)}</p>
              {submission.question && (
                <p data-preserve-language><strong>Task:</strong> {submission.question.prompt}</p>
              )}
              {submission.answer.text && (
                <p className="practical-answer" data-preserve-language>{submission.answer.text}</p>
              )}
              {submission.answer.link && (
                <p>
                  <a href={submission.answer.link} target="_blank" rel="noreferrer">Open their work</a>
                </p>
              )}
              {submission.review ? (
                <div className="activity-item">
                  <span>
                    {OUTCOME_LABELS[submission.review.outcome] || "Marked"}, {submission.review.score}%.
                    {" "}Marked by {submission.review.reviewerName} on {formatDate(submission.review.reviewedAt)}.
                  </span>
                  {submission.review.comments && <span data-preserve-language>{submission.review.comments}</span>}
                </div>
              ) : marking === submission.id ? (
                <MarkForm
                  submission={submission}
                  competencies={competencies[submission.course.id] || []}
                  onSaved={saved}
                />
              ) : (
                <button className="btn btn-primary" type="button" onClick={() => openMarking(submission)}>
                  Mark this work
                </button>
              )}
            </article>
          ))}
        </section>
      </main>
    </InstructorLayout>
  );
}
