import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CopyLinkField from "../components/CopyLinkField.jsx";
import { apiRequest, organisationsWithRole, useSession } from "../lib/api.js";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { InstructorHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent } from "../context/LanguageContext.jsx";
import InstructorLessonWorkflow from "./InstructorLessonWorkflow.jsx";
import instructorStyles from "../styles/legacy/pages/instructor.css?inline";

function InstructorLayout({ currentPath, children }) {
  return (
    <LocalizedContent>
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

function SummaryCard({ title, value, tone }) {
  const toneClass = {
    purple: "summary-purple",
    yellow: "summary-yellow",
    blue: "summary-blue",
    orange: "summary-orange",
  }[tone];

  return (
    <article className={`summary-card ${toneClass}`}>
      <p>{title}</p>
      <h2>{value}</h2>
    </article>
  );
}

export function DashboardPage({ currentPath }) {
  const session = useSession();
  const firstName = session.user?.name?.trim().split(/\s+/)[0] || "Teacher";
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

        <section className="summary-grid">
          <SummaryCard title="Classes assigned" value="4" tone="purple" />
          <SummaryCard title="Total learners" value="86" tone="yellow" />
          <SummaryCard title="Active assessments" value="12" tone="blue" />
          <SummaryCard title="Completed learners" value="24" tone="orange" />
        </section>

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Class overview</span>
            <h2>Your classes</h2>
          </div>
          <div className="instructor-grid">
            <article className="card class-card card-yellow">
              <span className="tag">Active</span>
              <h2>Kasubi Digital Starters</h2>
              <p>24 learners · Digital Foundations</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "68%" }} />
              </div>
              <p>68% overall progress</p>
              <Link className="btn btn-primary" to="/pages/instructor/class-detail.html">
                View class
              </Link>
            </article>

            <article className="card class-card card-blue">
              <span className="tag">Active</span>
              <h2>Community Cohort A</h2>
              <p>31 learners · Computer Basics</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "52%" }} />
              </div>
              <p>52% overall progress</p>
              <Link className="btn btn-primary" to="/pages/instructor/class-detail.html">
                View class
              </Link>
            </article>

            <article className="card class-card">
              <span className="tag">Upcoming</span>
              <h2>New Centre Intake</h2>
              <p>18 learners · Digital Safety</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "0%" }} />
              </div>
              <p>Not started</p>
              <Link className="btn btn-secondary" to="/pages/instructor/class-detail.html">
                View class
              </Link>
            </article>
          </div>
        </section>

        <section className="section two-column">
          <div>
            <div className="section-title">
              <span className="eyebrow">Instructional attention</span>
              <h2>Learners to check in with</h2>
            </div>
            <div className="attention-list">
              <div className="attention-item">
                <span>
                  <strong>Alex N.</strong>
                  <br />
                  <small>Two lessons incomplete</small>
                </span>
                <Link className="btn btn-secondary" to="/pages/instructor/learner-detail.html">
                  View
                </Link>
              </div>
              <div className="attention-item">
                <span>
                  <strong>Demo learner B.</strong>
                  <br />
                  <small>Assessment attempts need review</small>
                </span>
                <Link className="btn btn-secondary" to="/pages/instructor/learner-detail.html">
                  View
                </Link>
              </div>
            </div>
          </div>

          <div>
            <div className="section-title">
              <span className="eyebrow">Recent activity</span>
              <h2>What changed</h2>
            </div>
            <div className="activity-list">
              <div className="activity-item">
                <i className="fas fa-user-plus" aria-hidden="true" />
                <span>New enrolment in Community Cohort A</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-check" aria-hidden="true" />
                <span>Assessment completed by Alex N.</span>
              </div>
            </div>
          </div>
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
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Teaching groups</span>
            <h1>
              My <span className="text-purple">Classes</span>
            </h1>
            <p>Create classes, invite students and share lessons with them.</p>
          </div>
          <select
            className="select-control"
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

        <section className="card section" aria-labelledby="new-class-heading">
          <h2 id="new-class-heading">Create a class</h2>
          <form onSubmit={createClass}>
            <div className="form-field">
              <label className="form-label" htmlFor="class-title">Class name</label>
              <input className="form-control" id="class-title" name="title" minLength="2" maxLength="120" required />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="class-description">Description (optional)</label>
              <textarea className="form-control" id="class-description" name="description" maxLength="2000" />
            </div>
            {organisations.length > 1 && (
              <div className="form-field">
                <label className="form-label" htmlFor="class-organisation">Organisation</label>
                <select className="select-control" id="class-organisation" name="organisationId" required>
                  {organisations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
            )}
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
              <p>
                {item.studentCount} student{item.studentCount === 1 ? "" : "s"}
                {item.invitedCount > 0 ? `, ${item.invitedCount} invited` : ""}
              </p>
              <p>{item.lessonCount} lesson{item.lessonCount === 1 ? "" : "s"} assigned</p>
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
  const [library, setLibrary] = useState([]);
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
      apiRequest("/api/instructor/library").catch(() => ({ lessons: [] })),
    ]).then(([classPayload, resultPayload, lessonPayload, libraryPayload]) => {
      if (!active) return;
      setDetail(classPayload.class);
      setResults(resultPayload);
      setLessons(lessonPayload.lessons || []);
      setLibrary(libraryPayload.lessons || []);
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
  const assignable = lessons.filter((lesson) =>
    !assignedIds.has(lesson.id) && ["processing_complete", "published", "unpublished"].includes(lesson.status));
  const assignableLibrary = library.filter((lesson) => !assignedIds.has(lesson.id));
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
                <div className="activity-list">
                  {detail.lessons.map((lesson) => (
                    <div className="activity-item" key={lesson.id}>
                      <span>{lesson.title}</span>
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
                  {!detail.lessons.length && <div className="activity-item"><span>No lessons assigned yet.</span></div>}
                </div>
                {assignable.length + assignableLibrary.length > 0 && detail.status === "active" && (
                  <div className="form-field">
                    <label className="form-label" htmlFor="assign-lesson">Assign a lesson</label>
                    <select
                      className="select-control"
                      id="assign-lesson"
                      value=""
                      onChange={(event) => event.target.value && run(
                        () => apiRequest(`/api/v1/classes/${classId}/lessons/${event.target.value}`, { method: "PUT" }),
                        "Lesson assigned.",
                      )}
                    >
                      <option value="">Choose a lesson</option>
                      {assignable.length > 0 && (
                        <optgroup label="Your lessons">
                          {assignable.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
                        </optgroup>
                      )}
                      {assignableLibrary.length > 0 && (
                        <optgroup label="Platform library">
                          {assignableLibrary.map((lesson) => (
                            <option key={lesson.id} value={lesson.id}>{lesson.courseTitle ? `${lesson.courseTitle}: ${lesson.title}` : lesson.title}</option>
                          ))}
                        </optgroup>
                      )}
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
                          <td>{student.name || student.email}<br /><small>{student.email}</small></td>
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

export function LearnerDetailPage({ currentPath }) {
  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Instructional profile</span>
            <h1>
              <span className="text-purple">Alex N.</span>
            </h1>
            <p>Demo learner profile · Kasubi Digital Starters</p>
          </div>
          <Link className="btn btn-secondary" to="/pages/instructor/class-detail.html">
            Back to class
          </Link>
        </div>

        <section className="summary-grid">
          <SummaryCard title="Course progress" value="72%" tone="purple" />
          <SummaryCard title="Lessons complete" value="16/22" tone="yellow" />
          <SummaryCard title="Assessment average" value="86%" tone="blue" />
          <SummaryCard title="Last activity" value="Today" tone="orange" />
        </section>

        <section className="section two-column">
          <div className="card">
            <span className="eyebrow">Enrolled course</span>
            <h2>Digital Foundations</h2>
            <p>English + Luganda support</p>
            <div className="progress" style={{ margin: "var(--space-4) 0" }}>
              <div className="progress-value" style={{ width: "72%" }} />
            </div>
            <h3>Demonstrated competencies</h3>
            <div className="tag-row">
              <span className="tag">Computer basics</span>
              <span className="tag">File handling</span>
              <span className="tag">Online safety</span>
            </div>
          </div>

          <div>
            <span className="eyebrow">Learning activity</span>
            <h2>Recent activity</h2>
            <div className="activity-list">
              <div className="activity-item">
                <i className="fas fa-check" aria-hidden="true" />
                <span>Completed “Files and folders”</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-star" aria-hidden="true" />
                <span>Scored 86% in checkpoint</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-headphones" aria-hidden="true" />
                <span>Listened to lesson audio</span>
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <span className="eyebrow">Instructor notes</span>
          <h2>Teaching notes</h2>
          <p>Keep notes focused on learning support and classroom follow-up.</p>
          <textarea
            className="form-control notes-area"
            aria-label="Instructor notes"
            placeholder="Add a private instructional note for this demo learner"
          />
          <button className="btn btn-primary" type="button" style={{ marginTop: "var(--space-4)" }}>
            Save note
          </button>
        </section>
      </main>
    </InstructorLayout>
  );
}

export function ReportsPage({ currentPath }) {
  const handleExport = () => {
    const csv = "Learner,Progress,Assessment\nDemo learner,64%,86%\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "edtech-demo-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <InstructorLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="instructor-top">
          <div>
            <span className="eyebrow">Instructor insights</span>
            <h1>
              Teaching <span className="text-purple">Reports</span>
            </h1>
            <p>Review participation and learning outcomes across your classes.</p>
          </div>
          <button className="btn btn-primary" type="button" onClick={handleExport}>
            Export demo CSV
          </button>
        </div>

        <div className="filter-row">
          <select className="select-control" aria-label="Class" defaultValue="all">
            <option value="all">All classes</option>
            <option>Kasubi Digital Starters</option>
            <option>Community Cohort A</option>
          </select>
          <select className="select-control" aria-label="Course" defaultValue="all">
            <option value="all">All courses</option>
            <option>Digital Foundations</option>
            <option>Computer Basics</option>
          </select>
          <select className="select-control" aria-label="Time period" defaultValue="this-term">
            <option value="this-term">This term</option>
            <option>Last 30 days</option>
          </select>
        </div>

        <section className="report-grid">
          <article className="card report-card card-yellow">
            <span className="eyebrow">Course completion</span>
            <h2>Progress by class</h2>
            <div className="metric-row">
              <span>Kasubi Digital Starters</span>
              <strong>68%</strong>
            </div>
            <div className="progress">
              <div className="progress-value" style={{ width: "68%" }} />
            </div>
            <div className="metric-row">
              <span>Community Cohort A</span>
              <strong>52%</strong>
            </div>
            <div className="progress">
              <div className="progress-value" style={{ width: "52%" }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Assessment performance</span>
            <h2>Average scores</h2>
            <div className="metric-row">
              <span>Foundations checkpoint</span>
              <strong>86%</strong>
            </div>
            <div className="progress">
              <div className="progress-value" style={{ width: "86%" }} />
            </div>
            <div className="metric-row">
              <span>Safety checkpoint</span>
              <strong>78%</strong>
            </div>
            <div className="progress">
              <div className="progress-value" style={{ width: "78%" }} />
            </div>
          </article>

          <article className="card report-card">
            <span className="eyebrow">Lesson completion</span>
            <h2>Lessons completed</h2>
            <div className="bars">
              <div className="bar" style={{ height: "45%" }} />
              <div className="bar" style={{ height: "70%" }} />
              <div className="bar" style={{ height: "55%" }} />
              <div className="bar" style={{ height: "82%" }} />
              <div className="bar" style={{ height: "65%" }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Participation</span>
            <h2>Recent activity</h2>
            <div className="activity-list">
              <div className="activity-item">
                <i className="fas fa-user-check" aria-hidden="true" />
                <span>19 learners active this week</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-book-open" aria-hidden="true" />
                <span>42 lessons completed</span>
              </div>
            </div>
          </article>
        </section>
      </main>
    </InstructorLayout>
  );
}
