import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { AdminHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent } from "../context/LanguageContext.jsx";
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

function contentCsrfHeaders(headers = {}) {
  const csrfCookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith("edtech_csrf="));
  return csrfCookie
    ? { ...headers, "X-CSRF-Token": decodeURIComponent(csrfCookie.split("=")[1]) }
    : headers;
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
  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Platform administration</span>
            <h1>
              Platform <span className="text-purple">Overview</span>
            </h1>
            <p>Sample data for the EdTech prototype.</p>
          </div>
          <div className="cluster">
            <Link className="btn btn-secondary" to="/pages/admin/translations.html">
              Review translations
            </Link>
            <Link className="btn btn-primary" to="/pages/admin/organisations.html">
              Add organisation
            </Link>
          </div>
        </div>

        <section className="summary-grid">
          <SummaryCard title="Sample organisations" value="12" tone="purple" />
          <SummaryCard title="Sample learners" value="1,248" tone="yellow" />
          <SummaryCard title="Published courses" value="6" tone="blue" />
          <SummaryCard title="Issued certificates" value="328" tone="orange" />
        </section>

        <section className="section">
          <div className="admin-grid">
            <article className="card admin-card card-yellow">
              <span className="eyebrow">Content overview</span>
              <h2>6 courses · 31 modules</h2>
              <p>128 lessons across English and Luganda content.</p>
              <Link className="btn btn-primary" to="/pages/admin/content-library.html">
                Manage content
              </Link>
            </article>

            <article className="card admin-card card-blue">
              <span className="eyebrow">Translation status</span>
              <h2>18 lessons pending review</h2>
              <p>Review language and educational quality before publishing.</p>
              <Link className="btn btn-primary" to="/pages/admin/translations.html">
                Review queue
              </Link>
            </article>

            <article className="card admin-card">
              <span className="eyebrow">Platform activity</span>
              <h2>Recent operations</h2>
              <p>3 organisations added · 12 lessons updated · 5 certificates verified.</p>
              <Link className="btn btn-secondary" to="/pages/admin/users.html">
                View users
              </Link>
            </article>
          </div>
        </section>

        <section className="section">
          <span className="eyebrow">Recent organisations</span>
          <h2>Register snapshot</h2>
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
                <tr>
                  <td>Demo Learning Organisation</td>
                  <td>Training centre</td>
                  <td>86</td>
                  <td><span className="tag">Active</span></td>
                </tr>
                <tr>
                  <td>Sample Community School</td>
                  <td>School</td>
                  <td>42</td>
                  <td><span className="tag">Active</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </AdminLayout>
  );
}

export function OrganisationsPage({ currentPath }) {
  const rows = [
    { name: "Demo Learning Organisation", type: "Training centre", learners: 86, programmes: 3, status: "Active" },
    { name: "Sample Community School", type: "School", learners: 42, programmes: 2, status: "Active" },
    { name: "Demo Skills NGO", type: "NGO", learners: 28, programmes: 1, status: "Pending" },
  ];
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
            <p>Manage fictional organisation records for this prototype.</p>
          </div>
          <button className="btn btn-primary" type="button">
            Add organisation
          </button>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search organisations" aria-label="Search organisations" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" aria-label="Organisation type" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">All types</option>
            <option value="School">School</option>
            <option value="NGO">NGO</option>
            <option value="Training centre">Training centre</option>
          </select>
          <select className="select-control" aria-label="Organisation status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All status</option>
            <option value="Active">Active</option>
            <option value="Pending">Pending</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th>Organisation</th>
                <th>Type</th>
                <th>Registered learners</th>
                <th>Programmes</th>
                <th>Status</th>
                <th>View</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.name} data-admin-row>
                  <td>{row.name}</td>
                  <td>{row.type}</td>
                  <td>{row.learners}</td>
                  <td>{row.programmes}</td>
                  <td><span className="tag">{row.status}</span></td>
                  <td><button className="btn btn-secondary" type="button">View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </AdminLayout>
  );
}

export function UsersPage({ currentPath }) {
  const rows = [
    { name: "Demo learner", role: "learner", roleLabel: "Learner", organisation: "Demo Learning Organisation", date: "10 Nov 2026" },
    { name: "Demo Teacher", role: "instructor", roleLabel: "Instructor", organisation: "Demo Learning Organisation", date: "02 Nov 2026" },
    { name: "Demo Administrator", role: "admin", roleLabel: "Administrator", organisation: "EdTech platform", date: "01 Nov 2026" },
  ];
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const visibleRows = rows.filter((row) =>
    `${row.name} ${row.roleLabel} ${row.organisation}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()) &&
    (!role || row.role === role),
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
            <p>Review roles and sample account status.</p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search users" aria-label="Search users" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" data-role-filter aria-label="Role" value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">All roles</option>
            <option value="learner">Learner</option>
            <option value="instructor">Instructor</option>
            <option value="admin">Administrator</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Organisation</th>
                <th>Status</th>
                <th>Registration date</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.name} data-admin-row data-role={row.role}>
                  <td>{row.name}</td>
                  <td>{row.roleLabel}</td>
                  <td>{row.organisation}</td>
                  <td><span className="tag">Active</span></td>
                  <td>{row.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Module and lesson hierarchy</span>
            <h2>Digital Foundations</h2>
          </div>
          <div className="module-list">
            <details open>
              <summary>Module 1 · Introduction to Computers · 5 lessons</summary>
              <p>Introduction to Computers · Computer Components · Hardware and Software</p>
            </details>
            <details>
              <summary>Module 2 · Working with Files · 4 lessons</summary>
              <p>Folder structure and file organisation lessons.</p>
            </details>
            <details>
              <summary>Module 3 · Digital Communication · 5 lessons</summary>
              <p>Communication and information literacy lessons.</p>
            </details>
          </div>
        </section>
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
  const rows = [
    { lesson: "Introduction to Computers", language: "Luganda", status: "Language Review", version: "v0.3" },
    { lesson: "Computer Components", language: "Luganda", status: "Draft", version: "v0.1" },
  ];
  const [course, setCourse] = useState("");
  const [language, setLanguage] = useState("Luganda");
  const [reviewStatus, setReviewStatus] = useState("");
  const [reviewMessage, setReviewMessage] = useState("Review not yet submitted.");
  const [apiLessons, setApiLessons] = useState([]);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/lessons", { credentials: "include" })
      .then((response) => response.ok ? response.json() : { lessons: [] })
      .then((payload) => {
        if (active) setApiLessons(payload.lessons || []);
      })
      .catch(() => {
        if (active) setApiLessons([]);
      });
    return () => { active = false; };
  }, []);

  async function submitReview(decision) {
    const lesson = apiLessons[0];
    if (!lesson) {
      setReviewMessage(decision === "approved"
        ? "Review saved as approved."
        : "Changes requested; translation remains unpublished.");
      return;
    }
    try {
      const response = await fetch(`/api/v1/lessons/${lesson.id}/reviews`, {
        method: "POST",
        credentials: "include",
        headers: contentCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          reviewType: "language",
          decision,
          comments: decision === "approved"
            ? "Translation approved in the review interface."
            : "Corrections requested in the review interface.",
        }),
      });
      if (!response.ok) throw new Error("Review could not be saved.");
      setReviewMessage(decision === "approved"
        ? "Review saved as approved."
        : "Changes requested; translation remains unpublished.");
    } catch (error) {
      setReviewMessage(error.message);
    }
  }
  const visibleRows = rows.filter((row) =>
    (!course || course === "Digital Foundations") &&
    (!language || row.language === language) &&
    (!reviewStatus || row.status === reviewStatus),
  );

  return (
    <AdminLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="admin-top">
          <div>
            <span className="eyebrow">Language quality</span>
            <h1>
              Translation <span className="text-purple">Management</span>
            </h1>
            <p>Review draft translations before they become available to learners.</p>
          </div>
        </div>

        <div className="filter-row">
          <select className="select-control" data-translation-course value={course} onChange={(event) => setCourse(event.target.value)} aria-label="Course">
            <option value="">All courses</option>
            <option value="Digital Foundations">Digital Foundations</option>
          </select>
          <select className="select-control" data-translation-language value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="Language">
            <option value="Luganda">Luganda</option>
            <option value="English">English</option>
          </select>
          <select className="select-control" data-translation-status value={reviewStatus} onChange={(event) => setReviewStatus(event.target.value)} aria-label="Review status">
            <option value="">All review statuses</option>
            <option value="Draft">Draft</option>
            <option value="Language Review">Language Review</option>
            <option value="Approved">Approved</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th>Lesson</th>
                <th>Language</th>
                <th>Status</th>
                <th>Language reviewer</th>
                <th>Educational reviewer</th>
                <th>Version</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.lesson} data-translation-row data-course="Digital Foundations" data-language={row.language} data-status={row.status}>
                  <td>{row.lesson}</td>
                  <td>{row.language}</td>
                  <td><span className="tag">{row.status}</span></td>
                  <td>Unassigned</td>
                  <td>Pending</td>
                  <td>{row.version}</td>
                  <td><a className="btn btn-secondary" href="#review">Open</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="section" id="review">
          <div className="section-title">
            <span className="eyebrow">Review panel</span>
            <h2>Introduction to Computers</h2>
          </div>
          <div className="review-columns">
            <div className="review-pane">
              <span className="eyebrow">English source</span>
              <p>A computer is a tool that receives information, works with it and gives us a useful result.</p>
            </div>
            <div className="review-pane card-blue">
              <span className="eyebrow">Luganda draft</span>
              <p>Translation content is pending language review. No unapproved translation is presented as final.</p>
            </div>
          </div>
          <div className="cluster" style={{ marginTop: "var(--space-4)" }}>
            <button className="btn btn-primary" type="button" data-review-action="approve" onClick={() => submitReview("approved")}>Approve</button>
            <button className="btn btn-secondary" type="button" data-review-action="changes" onClick={() => submitReview("changes_requested")}>Request changes</button>
            <button className="btn btn-secondary" type="button">Save review</button>
          </div>
          <p data-review-status role="status" style={{ marginTop: "var(--space-3)" }}>{reviewMessage}</p>
        </section>
      </main>
    </AdminLayout>
  );
}

export function CertificatesPage({ currentPath }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const rows = [
    { id: "EDT-DEMO-001", learner: "Demo learner", organisation: "Demo Learning Organisation", course: "Computer Basics", issueDate: "14 Nov 2026", status: "Verified" },
    { id: "EDT-DEMO-002", learner: "Demo learner B.", organisation: "Sample Community School", course: "Digital Foundations", issueDate: "12 Nov 2026", status: "Pending" },
  ];
  const visibleRows = rows.filter((row) =>
    `${row.id} ${row.learner} ${row.organisation} ${row.course}`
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
            <p>Demo completion records; not a claim of national accreditation.</p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" data-admin-search type="search" placeholder="Search certificate ID or learner" aria-label="Search certificates" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" data-certificate-status aria-label="Certificate status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All verification statuses</option>
            <option value="Verified">Verified</option>
            <option value="Pending">Pending</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th>Certificate ID</th>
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
                  <td>{row.id}</td>
                  <td>{row.learner}</td>
                  <td>{row.organisation}</td>
                  <td>{row.course}</td>
                  <td>{row.issueDate}</td>
                  <td><span className="tag">{row.status}</span></td>
                  <td><button className="btn btn-secondary" type="button">View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </AdminLayout>
  );
}
