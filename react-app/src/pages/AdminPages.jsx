import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import LessonReview from "../components/LessonReview.jsx";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { AdminHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import { ROLE_LABELS, apiRequest, formatDate, useApi } from "../lib/api.js";
import { lessonLanguageName } from "../lib/lesson-languages.js";
import { isPaidPlan, subscriptionStatusLabel } from "../lib/subscription.js";
import adminStyles from "../styles/legacy/pages/admin.css?inline";

function AdminLayout({ currentPath, children }) {
  return (
    <LocalizedContent page={currentPath}>
      <>
        <style>{adminStyles}</style>
        <PageFontLoader includeCaveat />
        <AdminHeader currentPath={currentPath} />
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

const ORGANISATION_TYPES = {
  school: "School",
  ngo: "NGO",
  training_centre: "Training centre",
  other: "Other",
};

function titleCase(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ") : "";
}

function LoadState({ state, text, isEmpty }) {
  const { t } = useLanguage();
  if (state.status === "loading") return <p className="card" role="status">{t("Loading...")}</p>;
  if (state.status === "error") return <p className="card" role="alert">{state.error}</p>;
  if (isEmpty) return <p className="card">{text}</p>;
  return null;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function DashboardPage({ currentPath }) {
  const summary = useApi("/api/v1/admin/summary");
  const register = useApi("/api/v1/admin/organisations");
  const figures = summary.data;
  const value = (number) => (figures ? number.toLocaleString("en-GB") : "-");
  const recent = (register.data?.organisations || []).slice(0, 5);

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Platform administration</span>
            <h1>
              Platform <span className="text-purple">Overview</span>
            </h1>
          </div>
          <div className="cluster">
            <Link className="btn btn-secondary" to="/pages/admin/translations.html">
              Review translations
            </Link>
            <Link className="btn btn-primary" to="/pages/admin/organisations.html">
              View organisations
            </Link>
          </div>
        </div>

        {summary.status === "error" && <p className="card" role="alert">{summary.error}</p>}

        <section className="summary-grid">
          <SummaryCard title="Organisations" value={value(figures?.organisations)} tone="purple" />
          <SummaryCard title="Learners" value={value(figures?.usersByRole.learner)} tone="yellow" />
          <SummaryCard title="Published courses" value={value(figures?.publishedCourses)} tone="blue" />
          <SummaryCard title="Issued certificates" value={value(figures?.certificates)} tone="orange" />
        </section>

        <section className="section">
          <div className="admin-grid">
            <article className="card admin-card card-yellow">
              <span className="eyebrow">Content overview</span>
              <h2>{figures ? `${plural(figures.courses, "course")} · ${plural(figures.modules, "module")}` : "-"}</h2>
              <p>
                {figures
                  ? `${plural(figures.lessons, "lesson")}, ${figures.publishedLessons} published, in English and Luganda.`
                  : "Loading content figures."}
              </p>
              <Link className="btn btn-primary" to="/pages/admin/content-library.html">
                Manage content
              </Link>
            </article>

            <article className="card admin-card card-blue">
              <span className="eyebrow">Translation status</span>
              <h2>{figures ? `${plural(figures.lessonsWaitingForReview, "lesson")} waiting for review` : "-"}</h2>
              <p>Review language and educational quality before publishing.</p>
              <Link className="btn btn-primary" to="/pages/admin/translations.html">
                Review queue
              </Link>
            </article>

            <article className="card admin-card">
              <span className="eyebrow">People</span>
              <h2>{figures ? plural(figures.users, "user") : "-"}</h2>
              <p>
                {figures
                  ? `${plural(figures.usersByRole.instructor, "instructor")} · ${plural(figures.usersByRole.organisation_admin, "organisation admin")}`
                  : "Loading user figures."}
              </p>
              <Link className="btn btn-secondary" to="/pages/admin/users.html">
                View users
              </Link>
            </article>
          </div>
        </section>

        <section className="section">
          <span className="eyebrow">Recent organisations</span>
          <h2>Register snapshot</h2>
          <LoadState state={register} isEmpty={!recent.length} text="No organisations have signed up yet." />
          {recent.length > 0 && (
            <div className="table-wrap">
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th>Organisation</th>
                    <th>Type</th>
                    <th>Learners</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((row) => (
                    <tr key={row.id}>
                      <td data-preserve-language>{row.name}</td>
                      <td>{ORGANISATION_TYPES[row.type] || titleCase(row.type)}</td>
                      <td>{row.learnerCount}</td>
                      <td><span className="tag">{titleCase(row.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </AdminLayout>
  );
}

export function OrganisationsPage({ currentPath }) {
  const register = useApi("/api/v1/admin/organisations");
  const rows = register.data?.organisations || [];
  const statuses = [...new Set(rows.map((row) => row.status))];
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const visibleRows = rows.filter((row) =>
    row.name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!type || row.type === type) &&
    (!status || row.status === status),
  );

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Platform register</span>
            <h1>
              <span className="text-purple">Organisations</span>
            </h1>
            <p>Organisations that have signed up, with their learners, instructors and programmes.</p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search organisations" aria-label="Search organisations" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" aria-label="Organisation type" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All types</option>
            {Object.entries(ORGANISATION_TYPES).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <select className="select-control" aria-label="Organisation status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All status</option>
            {statuses.map((item) => <option key={item} value={item}>{titleCase(item)}</option>)}
          </select>
        </div>

        <LoadState
          state={register}
          isEmpty={!visibleRows.length}
          text={rows.length ? "No organisations match these filters." : "No organisations have signed up yet."}
        />
        {visibleRows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th>Organisation</th>
                  <th>Type</th>
                  <th>Plan</th>
                  <th>Learners</th>
                  <th>Instructors</th>
                  <th>Programmes</th>
                  <th>Classes</th>
                  <th>Status</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} data-admin-row>
                    <td data-preserve-language>{row.name}</td>
                    <td>{ORGANISATION_TYPES[row.type] || titleCase(row.type)}</td>
                    <td>{row.planName || "None"}</td>
                    <td>{row.learnerCount}</td>
                    <td>{row.instructorCount}</td>
                    <td>{row.programmeCount}</td>
                    <td>{row.classCount}</td>
                    <td><span className="tag">{titleCase(row.status)}</span></td>
                    <td>{formatDate(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </AdminLayout>
  );
}

export function UsersPage({ currentPath }) {
  const [role, setRole] = useState("");
  const users = useApi(`/api/v1/admin/users?limit=200${role ? `&role=${role}` : ""}`);
  const rows = users.data?.users || [];
  const [query, setQuery] = useState("");
  const visibleRows = rows.filter((row) =>
    `${row.name} ${row.email} ${row.memberships.map((item) => item.organisationName || "").join(" ")}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Platform access</span>
            <h1>
              User <span className="text-purple">Management</span>
            </h1>
            <p>
              {users.data
                ? `${plural(users.data.total, "account")}${role ? ` with the ${ROLE_LABELS[role].toLowerCase()} role` : ""}.`
                : "Accounts, their roles and organisations."}
            </p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search users" aria-label="Search users" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" data-role-filter aria-label="Role" value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>

        <LoadState
          state={users}
          isEmpty={!visibleRows.length}
          text={rows.length ? "No users match this search." : "No users have this role yet."}
        />
        {visibleRows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Organisation</th>
                  <th>Status</th>
                  <th>Registration date</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} data-admin-row>
                    <td data-preserve-language>{row.name}</td>
                    <td data-preserve-language>{row.email}</td>
                    <td>{[...new Set(row.memberships.map((item) => ROLE_LABELS[item.role] || item.role))].join(", ") || "None"}</td>
                    <td>{row.memberships.some((item) => item.organisationName)
                      ? <span data-preserve-language>{row.memberships.map((item) => item.organisationName).filter(Boolean).join(", ")}</span>
                      : "Platform"}</td>
                    <td><span className="tag">{titleCase(row.status)}</span></td>
                    <td>{formatDate(row.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </AdminLayout>
  );
}

// Seeded assessments start as drafts. Learners can take one once it is published.
function CourseAssessments() {
  const assessments = useApi("/api/v1/admin/assessments");
  const rows = assessments.data?.assessments || [];
  const [message, setMessage] = useState({ type: "", text: "" });

  async function publish(assessment) {
    setMessage({ type: "", text: "" });
    try {
      await apiRequest(`/api/v1/assessments/${assessment.id}/publish`, { method: "PATCH" });
      setMessage({ type: "status", text: `"${assessment.title}" is published. Enrolled learners can take it now.` });
      assessments.reload();
    } catch (requestError) {
      setMessage({ type: "error", text: requestError.message });
    }
  }

  return (
    <section className="section" aria-labelledby="course-assessments-heading">
      <h2 id="course-assessments-heading">Course assessments</h2>
      <p>Check each assessment before you publish it. Practical questions are marked by the learner's lecturer.</p>
      {message.text && (
        <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
      )}
      <LoadState state={assessments} text="No assessments yet." isEmpty={!rows.length} />
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Course</th>
                <th>Assessment</th>
                <th>Questions</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-assessment-row>
                  <td data-preserve-language>{row.courseTitle || "No course"}</td>
                  <td data-preserve-language>{row.title}</td>
                  <td>
                    {row.questionCount}
                    {row.practicalCount ? `, ${row.practicalCount} practical` : ""}
                  </td>
                  <td>{row.status === "published" ? "Published" : "Draft"}</td>
                  <td>
                    {row.status !== "published" && (
                      <button className="btn btn-secondary" type="button" onClick={() => publish(row)} aria-label={`Publish ${row.title}`}>
                        Publish
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ContentLibraryPage({ currentPath }) {
  const library = useApi("/api/v1/courses/manage");
  const courses = library.data?.courses || [];

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Content management</span>
            <h1>
              Learning <span className="text-purple">Content</span>
            </h1>
            <p>Manage courses, modules and lessons before publishing.</p>
          </div>
          <Link className="btn btn-primary" to="/pages/admin/lesson-editor.html">
            Create course
          </Link>
        </div>

        <LoadState state={library} text="No courses yet. Create the first one." isEmpty={!courses.length} />
        <div className="admin-grid">
          {courses.map((course, index) => (
            <article
              key={course.id}
              className={`card admin-card${index % 3 === 0 ? " card-yellow" : index % 3 === 1 ? " card-blue" : ""}`}
            >
              <span className="tag">{titleCase(course.status)}</span>
              <h2 data-preserve-language>{course.title}</h2>
              <p>{`${plural(Number(course.module_count || 0), "module")} · ${plural(Number(course.lesson_count || 0), "lesson")}`}</p>
              <Link className="btn btn-secondary" to={`/pages/admin/lesson-editor.html?course=${course.id}`}>
                Edit
              </Link>
            </article>
          ))}
        </div>

        <CourseAssessments />
      </main>
    </AdminLayout>
  );
}

const REVIEW_STATUS = {
  draft: "Draft",
  pending_educational_review: "Waiting for English review",
  pending_language_review: "Waiting for Luganda review",
  changes_requested: "Changes requested",
  approved: "Approved, ready to publish",
  published: "Published",
};

function NewCourseForm({ onCreated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const payload = await apiRequest("/api/v1/courses", {
        method: "POST",
        body: {
          title: form.get("course-title"),
          description: form.get("course-description"),
          difficulty: form.get("course-level"),
          languages: ["en", "lg"],
          status: "draft",
        },
      });
      onCreated(payload.course.id);
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <form className="editor-form" onSubmit={create}>
      <h2>New course</h2>
      <div className="form-field">
        <label className="form-label" htmlFor="course-title">Course title</label>
        <input className="form-control" id="course-title" name="course-title" required maxLength={200} placeholder="For example: Using a smartphone for business" />
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="course-description">Who it is for and what they will be able to do</label>
        <textarea className="form-control" id="course-description" name="course-description" maxLength={4000} />
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="course-level">Level</label>
        <select className="form-control" id="course-level" name="course-level" defaultValue="beginner">
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
      </div>
      <p>The course starts as a draft. Learners see it once it is published.</p>
      <button className="btn btn-primary" type="submit" disabled={busy}>Create course</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function LessonText({ language, content, code }) {
  if (!content) return <p>{`No ${language} version yet.`}</p>;
  return (
    <div lang={code || (language === "Luganda" ? "lg" : "en")} data-preserve-language>
      <h3>{`${language}: ${content.title || ""}`}</h3>
      {content.sections?.map((section, index) => (
        <div key={index}>
          <h4>{section.heading}</h4>
          <p>{section.content}</p>
        </div>
      ))}
      {content.quiz?.length > 0 && <p>{`Quiz: ${content.quiz.length} questions`}</p>}
    </div>
  );
}

export function LessonEditorPage({ currentPath }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const courseId = searchParams.get("course");
  const lessonId = searchParams.get("lesson") || "";
  const library = useApi(courseId ? null : "/api/v1/courses/manage");
  const [state, setState] = useState({ status: courseId ? "loading" : "idle", error: "" });
  const [course, setCourse] = useState(null);
  const [modules, setModules] = useState([]);
  const [statuses, setStatuses] = useState({});
  const [queue, setQueue] = useState({ waiting: [], published: [] });
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!courseId) return undefined;
    let active = true;
    setState({ status: "loading", error: "" });
    apiRequest(`/api/v1/courses/${courseId}/content`)
      .then(async (payload) => {
        const queuePath = payload.course.ownership_type === "platform"
          ? "/api/v1/platform/lessons/review"
          : `/api/v1/organisations/${payload.course.organisation_id}/lessons/review`;
        const [lessonList, reviewQueue] = await Promise.all([
          apiRequest("/api/v1/lessons").catch(() => ({ lessons: [] })),
          apiRequest(queuePath).catch(() => ({ waiting: [], published: [] })),
        ]);
        if (!active) return;
        setCourse(payload.course);
        setModules(payload.modules || []);
        setStatuses(Object.fromEntries((lessonList.lessons || []).map((row) => [row.id, row])));
        setQueue({ waiting: reviewQueue.waiting || [], published: reviewQueue.published || [] });
        setState({ status: "ready", error: "" });
      })
      .catch((error) => active && setState({ status: "error", error: error.message }));
    return () => { active = false; };
  }, [courseId, reload]);

  const lessons = modules.flatMap((module) => (module.lessons || []).map((lesson) => ({ ...lesson, moduleId: module.module_id })));
  const lesson = lessons.find((item) => item.id === lessonId) || null;
  const status = lesson ? statuses[lesson.id] : null;
  const waiting = lesson ? queue.waiting.find((item) => item.id === lesson.id) : null;
  const published = lesson ? queue.published.some((item) => item.id === lesson.id) : false;

  function choose(next) {
    setMessage("");
    const params = {};
    if (next.course) params.course = next.course;
    if (next.lesson) params.lesson = next.lesson;
    setSearchParams(params);
  }

  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      title: form.get("lesson-title"),
      description: form.get("lesson-description"),
      objective: form.get("lesson-objective"),
    };
    setSaving(true);
    setMessage("");
    try {
      if (lesson) {
        await apiRequest(`/api/v1/lessons/${lesson.id}`, { method: "PATCH", body });
        setMessage("Lesson saved.");
      } else {
        const created = await apiRequest(`/api/v1/modules/${form.get("lesson-module")}/lessons`, { method: "POST", body });
        choose({ course: courseId, lesson: created.lesson.id });
        setMessage("Lesson created as a draft.");
      }
      setReload((value) => value + 1);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  const heading = (
    <div className="admin-top">
      <div>
        <span className="eyebrow">Content editor</span>
        <h1>
          {lesson ? "Edit" : "Add"} <span className="text-purple">Lesson</span>
        </h1>
        <p data-preserve-language>
          {course ? (lesson ? `${course.title} · ${lesson.title}` : course.title) : "Choose a course to work on."}
        </p>
      </div>
      <div className="cluster">
        <Link className="btn btn-secondary" to="/pages/admin/content-library.html">All courses</Link>
        <Link className="btn btn-primary" to="/pages/admin/translations.html">Review and publish</Link>
      </div>
    </div>
  );

  if (!courseId) {
    const courses = library.data?.courses || [];
    return (
      <AdminLayout currentPath={currentPath}>
        <main className="page-main">
          {heading}
          <div className="content-editor">
            <section className="card">
              <h2>Choose a course</h2>
              <LoadState state={library} text="No courses yet. Create one with the form." isEmpty={!courses.length} />
              <ul className="stack">
                {courses.map((item) => (
                  <li key={item.id}>
                    <Link to={`/pages/admin/lesson-editor.html?course=${item.id}`} data-preserve-language>{item.title}</Link>
                  </li>
                ))}
              </ul>
            </section>
            <aside className="card card-blue">
              <NewCourseForm onCreated={(id) => choose({ course: id })} />
            </aside>
          </div>
        </main>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        {heading}
        {state.status === "loading" && <p role="status">Loading the course...</p>}
        {state.status === "error" && <p role="alert">{state.error}</p>}
        {state.status === "ready" && (
          <div className="content-editor">
            <section className="card">
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-picker">Lesson</label>
                <select
                  className="form-control"
                  id="lesson-picker"
                  value={lesson ? lesson.id : ""}
                  onChange={(event) => choose({ course: courseId, lesson: event.target.value })}
                >
                  <option value="">New lesson</option>
                  {modules.map((module) => (
                    <optgroup key={module.module_id} label={module.module_title}>
                      {(module.lessons || []).map((item) => (
                        <option key={item.id} value={item.id}>{item.title}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <form className="editor-form" key={lesson ? lesson.id : "new"} onSubmit={save}>
                {!lesson && (
                  <div className="form-field">
                    <label className="form-label" htmlFor="lesson-module">Module</label>
                    <select className="form-control" id="lesson-module" name="lesson-module" required defaultValue={modules[0]?.module_id || ""}>
                      {modules.map((module) => (
                        <option key={module.module_id} value={module.module_id}>{module.module_title}</option>
                      ))}
                    </select>
                    {!modules.length && <p>This course has no modules yet, so lessons cannot be added.</p>}
                  </div>
                )}
                <div className="form-field">
                  <label className="form-label" htmlFor="lesson-title">Lesson title</label>
                  <input
                    className="form-control"
                    id="lesson-title"
                    name="lesson-title"
                    required
                    maxLength={200}
                    defaultValue={lesson?.title || ""}
                    placeholder="For example: Sending money safely"
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="lesson-description">Short description</label>
                  <textarea
                    className="form-control"
                    id="lesson-description"
                    name="lesson-description"
                    maxLength={2000}
                    defaultValue={lesson?.description || ""}
                    placeholder="One or two sentences a learner reads before opening the lesson."
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="lesson-objective">Learning objective</label>
                  <textarea
                    className="form-control"
                    id="lesson-objective"
                    name="lesson-objective"
                    maxLength={1000}
                    defaultValue={lesson?.objective || ""}
                    placeholder="What the learner can do at the end, for example: send mobile money to the right number and check the confirmation SMS."
                  />
                </div>
                <div className="cluster">
                  <button className="btn btn-primary" type="submit" disabled={saving || (!lesson && !modules.length)}>
                    {lesson ? "Save lesson" : "Create lesson"}
                  </button>
                </div>
              </form>
              {message && <p role="status" className="form-status">{message}</p>}

              {lesson && (
                <section aria-labelledby="lesson-text-heading">
                  <h2 id="lesson-text-heading">Lesson text</h2>
                  {waiting ? (
                    <div className="two-column">
                      <LessonText language="English" content={waiting.content?.en} />
                      <LessonText language="Luganda" content={waiting.content?.lg} />
                      {Object.keys(waiting.content || {})
                        .filter((code) => !["en", "lg"].includes(code))
                        .map((code) => (
                          <LessonText key={code} code={code} language={lessonLanguageName(code)} content={waiting.content[code]} />
                        ))}
                    </div>
                  ) : published ? (
                    <p>
                      This lesson is live.{" "}
                      <Link to={`/pages/learner/lesson.html?id=${lesson.id}`}>Open it as a learner sees it</Link>.
                    </p>
                  ) : (
                    <p>This lesson has no reviewed text yet. Instructors add text by uploading a video or writing the lesson.</p>
                  )}
                  <p>The lesson text is changed by the instructor who wrote it and checked again in review, so it cannot be edited here.</p>
                </section>
              )}
            </section>

            <aside className="card card-blue">
              <span className="eyebrow">Content status</span>
              {lesson ? (
                <div className="status-list">
                  <div className="status-item">
                    <span>Review</span>
                    <span className="tag">{REVIEW_STATUS[status?.version_editorial_status || status?.editorial_status] || titleCase(status?.editorial_status || lesson.status)}</span>
                  </div>
                  <div className="status-item">
                    <span>English approved</span>
                    <strong>{formatDate(status?.english_approved_at) || "Not yet"}</strong>
                  </div>
                  <div className="status-item">
                    <span>Luganda approved</span>
                    <strong>{formatDate(status?.luganda_approved_at) || "Not yet"}</strong>
                  </div>
                  {Object.entries(waiting?.review?.languageApprovals || {}).map(([code, approved]) => (
                    <div className="status-item" key={code}>
                      <span>{`${lessonLanguageName(code)} approved`}</span>
                      <strong>{approved ? "Yes" : "Not yet"}</strong>
                    </div>
                  ))}
                  <div className="status-item">
                    <span>Content version</span>
                    <strong>{status?.version ? `v${status.version}` : "None yet"}</strong>
                  </div>
                  <div className="status-item">
                    <span>Learners can open it</span>
                    <span className="tag">{published ? "Yes" : "No"}</span>
                  </div>
                </div>
              ) : (
                <p>
                  {`${plural(lessons.length, "lesson")} in ${plural(modules.length, "module")}. A new lesson starts as a draft and is published from the review page once English and every translation are approved.`}
                </p>
              )}
            </aside>
          </div>
        )}
      </main>
    </AdminLayout>
  );
}

export function TranslationsPage({ currentPath }) {
  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Language quality</span>
            <h1>
              Translation <span className="text-purple">Management</span>
            </h1>
            <p>Review platform course lessons in English and in every language they are translated into before learners can open them.</p>
          </div>
        </div>
        <LessonReview
          endpoint="/api/v1/platform/lessons/review"
          intro="Lessons for the platform courses wait here. Read the English version and the translations, approve them or ask for changes, then publish. Instructors can then add published lessons to their classes."
        />
      </main>
    </AdminLayout>
  );
}

export function CertificatesPage({ currentPath }) {
  const registry = useApi("/api/v1/admin/certificates?limit=200");
  const rows = registry.data?.certificates || [];
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const visibleRows = rows.filter((row) =>
    `${row.certificateNumber || ""} ${row.verificationCode} ${row.learnerName || ""} ${row.organisationName || ""} ${row.courseTitle || ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()) &&
    (!status || row.status === status),
  );

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Transparent records</span>
            <h1>
              Certificate <span className="text-purple">Registry</span>
            </h1>
            <p>Completion certificates issued by organisations. They are not a claim of national accreditation.</p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search certificate number or learner" aria-label="Search certificates" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" data-certificate-status aria-label="Certificate status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="valid">Valid</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>

        <LoadState
          state={registry}
          isEmpty={!visibleRows.length}
          text={rows.length ? "No certificates match these filters." : "No certificates have been issued yet."}
        />
        {visibleRows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th>Certificate</th>
                  <th>Learner</th>
                  <th>Organisation</th>
                  <th>Course</th>
                  <th>Issue date</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.id} data-admin-row data-status={row.status}>
                    <td data-preserve-language>{row.certificateNumber || row.verificationCode}</td>
                    <td data-preserve-language>{row.learnerName}</td>
                    <td>{row.organisationName ? <span data-preserve-language>{row.organisationName}</span> : "Platform"}</td>
                    <td data-preserve-language>{row.courseTitle || row.programmeTitle || ""}</td>
                    <td>{formatDate(row.issuedAt)}</td>
                    <td><span className="tag">{titleCase(row.status)}</span></td>
                    <td>
                      <a className="btn btn-secondary" href={`/verify-certificate/${encodeURIComponent(row.verificationCode)}`}>
                        Verify
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </AdminLayout>
  );
}

const PAYMENT_METHODS = {
  mobile_money: "Mobile money",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  other: "Other",
};

function formatShillings(amount) {
  return `UGX ${Number(amount || 0).toLocaleString("en-GB")}`;
}

function RecordPaymentForm({ organisations, plans, onSaved }) {
  const paidPlans = plans.filter(isPaidPlan);
  const [organisationId, setOrganisationId] = useState("");
  const [planId, setPlanId] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("mobile_money");
  const [reference, setReference] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });

  function choosePlan(value) {
    setPlanId(value);
    const plan = plans.find((item) => item.id === value);
    if (plan?.annualPriceUgx) setAmount(String(plan.annualPriceUgx));
  }

  async function save(event) {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    try {
      const payload = await apiRequest(`/api/v1/admin/organisations/${organisationId}/payments`, {
        method: "POST",
        body: {
          planId,
          amountUgx: Number(amount),
          method,
          reference,
          ...(periodEnd ? { periodEnd: `${periodEnd}T23:59:59Z` } : {}),
        },
      });
      const name = organisations.find((item) => item.organisationId === organisationId)?.organisationName || "";
      setMessage({
        type: "status",
        text: `Payment recorded. ${name} is on the ${payload.subscription.plan.name} plan until ${formatDate(payload.subscription.currentPeriodEnd)}.`,
      });
      setReference("");
      setPeriodEnd("");
      onSaved();
    } catch (requestError) {
      setMessage({ type: "error", text: requestError.message });
    }
  }

  return (
    <form className="editor-form" aria-label="Record a payment" onSubmit={save}>
      <h2>Record a payment</h2>
      <p>Use this once the money has arrived. The plan starts straight away and lasts one year unless you set a date.</p>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-organisation">Organisation</label>
        <select className="form-control" id="payment-organisation" value={organisationId} onChange={(event) => setOrganisationId(event.target.value)} required>
          <option value="">Choose an organisation</option>
          {organisations.map((row) => <option key={row.organisationId} value={row.organisationId}>{row.organisationName}</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-plan">Plan</label>
        <select className="form-control" id="payment-plan" value={planId} onChange={(event) => choosePlan(event.target.value)} required>
          <option value="">Choose a plan</option>
          {paidPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} ({plan.priceLabel})</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-amount">Amount paid (UGX)</label>
        <input className="form-control" id="payment-amount" type="number" min="0" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required />
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-method">How they paid</label>
        <select className="form-control" id="payment-method" value={method} onChange={(event) => setMethod(event.target.value)}>
          {Object.entries(PAYMENT_METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-reference">Receipt or transaction number</label>
        <input className="form-control" id="payment-reference" maxLength={200} value={reference} onChange={(event) => setReference(event.target.value)} />
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="payment-period-end">Paid until (optional)</label>
        <input className="form-control" id="payment-period-end" type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} />
      </div>
      <button className="btn btn-primary" type="submit">Record payment</button>
      {message.text && (
        <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
      )}
    </form>
  );
}

function DemoAccessForm({ organisations, plans, onSaved }) {
  const paidPlans = plans.filter(isPaidPlan);
  const [organisationId, setOrganisationId] = useState("");
  const [planId, setPlanId] = useState("");
  const [days, setDays] = useState("30");
  const [message, setMessage] = useState({ type: "", text: "" });

  async function save(event) {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    try {
      const payload = await apiRequest(`/api/v1/admin/organisations/${organisationId}/demo`, {
        method: "POST",
        body: { planId, days: Number(days) },
      });
      const name = organisations.find((item) => item.organisationId === organisationId)?.organisationName || "";
      setMessage({
        type: "status",
        text: `${name} can use the ${payload.subscription.plan.name} plan until ${formatDate(payload.subscription.currentPeriodEnd)}.`,
      });
      onSaved();
    } catch (requestError) {
      setMessage({ type: "error", text: requestError.message });
    }
  }

  return (
    <form className="editor-form" aria-label="Give demo access" onSubmit={save}>
      <h2>Give demo access</h2>
      <p>Lets an organisation try a paid plan without paying. When the days run out it goes back to the Free trial limits.</p>
      <div className="form-field">
        <label className="form-label" htmlFor="demo-organisation">Organisation</label>
        <select className="form-control" id="demo-organisation" value={organisationId} onChange={(event) => setOrganisationId(event.target.value)} required>
          <option value="">Choose an organisation</option>
          {organisations.map((row) => <option key={row.organisationId} value={row.organisationId}>{row.organisationName}</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="demo-plan">Plan</label>
        <select className="form-control" id="demo-plan" value={planId} onChange={(event) => setPlanId(event.target.value)} required>
          <option value="">Choose a plan</option>
          {paidPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-label" htmlFor="demo-days">Number of days (1 to 90)</label>
        <input className="form-control" id="demo-days" type="number" min="1" max="90" step="1" value={days} onChange={(event) => setDays(event.target.value)} required />
      </div>
      <button className="btn btn-secondary" type="submit">Give demo access</button>
      {message.text && (
        <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
      )}
    </form>
  );
}

export function SubscriptionsPage({ currentPath }) {
  const register = useApi("/api/v1/admin/subscriptions");
  const rows = register.data?.subscriptions || [];
  const plans = register.data?.plans || [];
  const [status, setStatus] = useState("");
  const visibleRows = rows.filter((row) => !status || (row.subscription?.status || "none") === status);

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Plans and payments</span>
            <h1>
              <span className="text-purple">Subscriptions</span>
            </h1>
            <p>Record payments made by mobile money, bank or cash, and give demo access to organisations trying the platform.</p>
          </div>
        </div>

        <div className="filter-row">
          <select className="select-control" aria-label="Subscription status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All status</option>
            <option value="active">Active</option>
            <option value="pending_payment">Waiting for payment</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        <LoadState
          state={register}
          isEmpty={!visibleRows.length}
          text={rows.length ? "No organisations match this status." : "No organisations have signed up yet."}
        />
        {visibleRows.length > 0 && (
          <div className="table-wrap">
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th>Organisation</th>
                  <th>Plan</th>
                  <th>Status</th>
                  <th>Paid until</th>
                  <th>Last payment</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const subscription = row.subscription;
                  return (
                    <tr key={row.organisationId} data-subscription-row>
                      <td data-preserve-language>{row.organisationName}</td>
                      <td>
                        {subscription?.plan.name || "None"}
                        {subscription?.requestedPlan && <><br /><small>Asked for {subscription.requestedPlan.name}</small></>}
                      </td>
                      <td><span className="tag">{subscriptionStatusLabel(subscription)}</span></td>
                      <td>{subscription?.kind === "standard" ? formatDate(subscription.currentPeriodEnd) : ""}</td>
                      <td>
                        {row.lastPayment
                          ? `${formatShillings(row.lastPayment.amountUgx)}, ${PAYMENT_METHODS[row.lastPayment.method] || row.lastPayment.method}, ${formatDate(row.lastPayment.paidAt)}`
                          : "None"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 0 && (
          <div className="subscription-forms">
            <RecordPaymentForm organisations={rows} plans={plans} onSaved={register.reload} />
            <DemoAccessForm organisations={rows} plans={plans} onSaved={register.reload} />
          </div>
        )}
      </main>
    </AdminLayout>
  );
}
