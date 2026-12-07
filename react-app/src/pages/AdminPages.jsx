import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LessonReview from "../components/LessonReview.jsx";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { AdminHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import { ROLE_LABELS, formatDate, useApi } from "../lib/api.js";
import adminStyles from "../styles/legacy/pages/admin.css?inline";

function AdminLayout({ currentPath, children }) {
  return (
    <LocalizedContent>
      <>
        <style>{adminStyles}</style>
        <PageFontLoader includeCaveat />
        <AdminHeader currentPath={currentPath} />
        {children}
      </>
    </LocalizedContent>
  );
}

function contentCsrfHeaders(headers = {}) {
  const csrfCookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith("edtech_csrf="));
  return csrfCookie
    ? { ...headers, "X-CSRF-Token": decodeURIComponent(csrfCookie.split("=")[1]) }
    : headers;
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

export function ContentLibraryPage({ currentPath }) {
  const [courses, setCourses] = useState([]);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/courses/manage", { credentials: "include" })
      .then((response) => response.ok ? response.json() : { courses: [] })
      .then((payload) => {
        if (active) setCourses(payload.courses || []);
      })
      .catch(() => {
        if (active) setCourses([]);
      });
    return () => { active = false; };
  }, []);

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

        <div className="admin-grid">
          {courses.map((course, index) => (
            <article
              key={course.id}
              className={`card admin-card${index % 3 === 0 ? " card-yellow" : index % 3 === 1 ? " card-blue" : ""}`}
            >
              <span className="tag">{course.status === "published" ? "Published" : course.status}</span>
              <h2>{course.title}</h2>
              <p>{course.module_count} modules · {course.lesson_count} lessons · {(course.languages || ["en"]).join(" + ")}</p>
              <Link className="btn btn-secondary" to="/pages/admin/lesson-editor.html">
                Edit
              </Link>
            </article>
          ))}
        </div>

      </main>
    </AdminLayout>
  );
}

export function LessonEditorPage({ currentPath }) {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function saveDraft(event) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const manageResponse = await fetch("/api/v1/courses/manage", { credentials: "include" });
      const managePayload = manageResponse.ok ? await manageResponse.json() : { courses: [] };
      let course = (managePayload.courses || []).find((item) => item.title === "Digital Foundations");
      if (!course) {
        const courseResponse = await fetch("/api/v1/courses", {
          method: "POST",
          credentials: "include",
          headers: contentCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            title: "Digital Foundations",
            description: "Platform digital literacy course",
            learningObjectives: [String(form.get("lesson-objective") || "")],
            category: "Digital literacy",
            difficulty: "beginner",
            targetAudience: "Adult learners",
            estimatedDuration: "10 weeks",
            languages: ["en", "lg"],
            status: "draft",
          }),
        });
        if (!courseResponse.ok) {
          throw new Error("Unable to create or access the course.");
        }
        course = (await courseResponse.json()).course;
      }
      const contentResponse = await fetch(`/api/v1/courses/${course.id}/content`, { credentials: "include" });
      const contentPayload = contentResponse.ok ? await contentResponse.json() : { modules: [] };
      let moduleRow = (contentPayload.modules || []).find((item) =>
        item.module_title === "Introduction to Computers");
      if (!moduleRow) {
        const moduleResponse = await fetch(`/api/v1/courses/${course.id}/modules`, {
        method: "POST",
        credentials: "include",
        headers: contentCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: "Introduction to Computers",
          description: "Core lesson module",
          learningObjectives: [String(form.get("lesson-objective") || "")],
          position: 0,
        }),
        });
        if (!moduleResponse.ok) {
          throw new Error("Unable to create or access the module.");
        }
        moduleRow = (await moduleResponse.json()).module;
      }
      const moduleId = moduleRow.id || moduleRow.module_id;
      const lessonResponse = await fetch(`/api/v1/modules/${moduleId}/lessons`, {
        method: "POST",
        credentials: "include",
        headers: contentCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: form.get("lesson-title"),
          objective: form.get("lesson-objective"),
          description: "Lesson draft created in the content editor.",
          position: 0,
          content: {
            en: { text: form.get("lesson-english"), exercise: form.get("lesson-exercise") },
          },
        }),
      });
      if (!lessonResponse.ok) {
        throw new Error("Unable to save the lesson draft.");
      }
      const lesson = (await lessonResponse.json()).lesson;
      const luganda = form.get("lesson-luganda");
      if (luganda) {
        await fetch(`/api/v1/lessons/${lesson.id}/translations`, {
          method: "POST",
          credentials: "include",
          headers: contentCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            language: "lg",
            status: "draft",
            content: { text: luganda },
          }),
        });
      }
      setMessage("Draft saved to PostgreSQL.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Content editor</span>
            <h1>
              Edit <span className="text-purple">Lesson</span>
            </h1>
            <p>Introduction to Computers · Draft content</p>
          </div>
          <div className="cluster">
            <button className="btn btn-secondary" type="button">Preview</button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => document.querySelector(".editor-form")?.requestSubmit()}
            >
              Save draft
            </button>
          </div>
        </div>

        <div className="content-editor">
          <section className="card">
            <form className="editor-form" onSubmit={saveDraft}>
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-title">Lesson information</label>
                <input className="form-control" id="lesson-title" name="lesson-title" defaultValue="Introduction to Computers" />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-objective">Learning objective</label>
                <textarea className="form-control" id="lesson-objective" name="lesson-objective" defaultValue="Identify what a computer is and describe one everyday use." />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-english">English content</label>
                <textarea className="form-control" id="lesson-english" name="lesson-english" defaultValue="A computer is a tool that receives information, works with it and gives us a useful result." />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-luganda">Luganda content</label>
                <textarea className="form-control" id="lesson-luganda" name="lesson-luganda" placeholder="Translation pending approval" />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="lesson-exercise">Exercise</label>
                <textarea className="form-control" id="lesson-exercise" name="lesson-exercise" defaultValue="Which part helps you type words?" />
              </div>
              <div className="cluster">
                <button className="btn btn-primary" type="submit" disabled={saving}>Save draft</button>
                <button className="btn btn-secondary" type="button">Submit for review</button>
              </div>
            </form>
          </section>

          <aside className="card card-blue">
            <span className="eyebrow">Content status</span>
            <div className="status-list">
              <div className="status-item">
                <span>Translation</span>
                <span className="tag">Pending</span>
              </div>
              <div className="status-item">
                <span>Educational review</span>
                <span className="tag">Draft</span>
              </div>
              <div className="status-item">
                <span>Content version</span>
                <strong>v0.3</strong>
              </div>
              <div className="status-item">
                <span>Publication</span>
                <span className="tag">Unpublished</span>
              </div>
            </div>
          </aside>
        </div>
        {message && <p role="status" className="form-status">{message}</p>}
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
            <p>Review platform course lessons in English and Luganda before learners can open them.</p>
          </div>
        </div>
        <LessonReview
          endpoint="/api/v1/platform/lessons/review"
          intro="Lessons for the platform courses wait here. Read both languages, approve each one or ask for changes, then publish. Instructors can then add published lessons to their classes."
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
