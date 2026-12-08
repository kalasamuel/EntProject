import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { OrganisationHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import organisationStyles from "../styles/legacy/pages/organisation.css?inline";
import CopyLinkField from "../components/CopyLinkField.jsx";
import { apiRequest, formatDate, useApi } from "../lib/api.js";
import { PlanChoices } from "./AuthPages.jsx";
import { PAYMENT_NOTE, subscriptionStatusLabel } from "../lib/subscription.js";
import LessonReview from "../components/LessonReview.jsx";
import { UI_LANGUAGES, organisationLanguageValue } from "../i18n/languages.js";

function OrganisationLayout({ currentPath, children }) {
  return (
    <LocalizedContent page={currentPath}>
      <>
        <style>{organisationStyles}</style>
        <PageFontLoader includeCaveat={false} />
        <OrganisationHeader currentPath={currentPath} />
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

// The first organisation the signed-in user manages, with a status for loading.
function useOrganisation() {
  const organisations = useApi("/api/v1/organisations");
  const organisation = organisations.data?.organisations?.[0] || null;
  return { status: organisations.status, error: organisations.error, organisation };
}

function percentOf(part, whole) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

function formatRange(start, end) {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from && to) return `From ${from} until ${to}`;
  return from ? `From ${from}` : to ? `Until ${to}` : "No dates set";
}

export function DashboardPage({ currentPath }) {
  const { organisation, status, error } = useOrganisation();
  const id = organisation ? encodeURIComponent(organisation.id) : null;
  const members = useApi(id && `/api/v1/organisations/${id}/members`);
  const programmes = useApi(id && `/api/v1/programmes?organisationId=${id}`);
  const cohorts = useApi(id && `/api/v1/cohorts?organisationId=${id}`);
  const classes = useApi(id && `/api/v1/classes?organisationId=${id}`);
  const analytics = useApi(id && `/api/v1/analytics/organisation/${id}`);

  const people = members.data?.members || [];
  const count = (role) => people.filter((member) => member.role === role && member.membership_status === "active").length;
  const programmeList = programmes.data?.programmes || [];
  const cohortList = cohorts.data?.cohorts || [];
  const progressByCohort = new Map((analytics.data?.cohorts || []).map((cohort) => [cohort.id, Number(cohort.average_progress || 0)]));
  const value = (state, number) => (state.status === "ready" ? String(number) : "-");

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">{organisation ? <span data-preserve-language>{organisation.name}</span> : "Your organisation"}</span>
            <h1>
              Organisation <span className="text-purple">Overview</span>
            </h1>
            <p>See how your programmes and learners are progressing.</p>
          </div>
          <div className="cluster">
            <Link className="btn btn-secondary" to="/pages/organisation/learners.html">
              View learners
            </Link>
            <Link className="btn btn-primary" to="/pages/organisation/programmes.html">
              Create programme
            </Link>
          </div>
        </div>

        {status === "error" && <p className="card" role="alert">{error}</p>}
        {status === "ready" && !organisation && <p className="card">You are not an admin of an organisation yet.</p>}

        <section className="summary-grid">
          <SummaryCard title="Learners" value={value(members, count("learner"))} tone="purple" />
          <SummaryCard title="Instructors" value={value(members, count("instructor"))} tone="yellow" />
          <SummaryCard title="Active classes" value={value(classes, (classes.data?.classes || []).length)} tone="blue" />
          <SummaryCard title="Programmes" value={value(programmes, programmeList.length)} tone="orange" />
        </section>

        {organisation && <LessonReview organisationId={organisation.id} />}

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Programme overview</span>
            <h2>Learning at a glance</h2>
          </div>
          {programmes.status === "ready" && !programmeList.length && (
            <p className="card">
              No programmes yet. <Link to="/pages/organisation/programmes.html">Create a programme</Link> to group courses into cohorts.
            </p>
          )}
          <div className="organisation-grid">
            {programmeList.map((programme, index) => {
              const own = cohortList.filter((cohort) => cohort.programme_id === programme.id);
              const learners = own.reduce((total, cohort) => total + Number(cohort.learner_count || 0), 0);
              const progressValues = own.map((cohort) => progressByCohort.get(cohort.id)).filter((item) => item !== undefined);
              const progress = progressValues.length
                ? Math.round(progressValues.reduce((total, item) => total + item, 0) / progressValues.length)
                : 0;
              return (
                <article key={programme.id} className={`card programme-card${index % 3 === 0 ? " card-yellow" : index % 3 === 1 ? " card-blue" : ""}`}>
                  <span className="tag">{programme.status}</span>
                  <h2 data-preserve-language>{programme.title}</h2>
                  <p>
                    {`${learners} learner${learners === 1 ? "" : "s"} in ${own.length} cohort${own.length === 1 ? "" : "s"} · ${formatRange(programme.starts_at, programme.ends_at)}`}
                  </p>
                  <div className="progress">
                    <div className="progress-value" style={{ width: `${progress}%` }} />
                  </div>
                  <p>{learners ? `${progress}% average progress` : "No learners enrolled yet"}</p>
                  <Link className="btn btn-primary" to="/pages/organisation/programmes.html">
                    View programme
                  </Link>
                </article>
              );
            })}
          </div>
        </section>

        <section className="section">
          <div className="card card-blue">
            <span className="eyebrow">Quick actions</span>
            <h2>Keep programmes moving</h2>
            <div className="cluster">
              <Link className="btn btn-primary" to="/pages/organisation/reports.html">
                View reports
              </Link>
              <Link className="btn btn-secondary" to="/pages/organisation/settings.html">
                Manage staff
              </Link>
            </div>
          </div>
        </section>
      </main>
    </OrganisationLayout>
  );
}

export function ProgrammesPage({ currentPath }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [apiProgrammes, setApiProgrammes] = useState([]);
  const [organisationId, setOrganisationId] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [createError, setCreateError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const organisationsResponse = await fetch("/api/v1/organisations", { credentials: "include" });
        if (!organisationsResponse.ok) return;
        const organisationsPayload = await organisationsResponse.json();
        const organisation = organisationsPayload.organisations?.[0];
        if (!organisation) return;
        setOrganisationId(organisation.id);
        const response = await fetch(
          `/api/v1/programmes?organisationId=${encodeURIComponent(organisation.id)}`,
          { credentials: "include" },
        );
        if (!response.ok) return;
        const payload = await response.json();
        if (active) setApiProgrammes(payload.programmes || []);
      } catch {
        // Preserve the existing empty/loading layout if the API is unavailable.
      }
    }
    load();
    return () => { active = false; };
  }, []);

  const programmes = useMemo(
    () => apiProgrammes.map((programme, index) => ({
      id: programme.id,
      status: programme.status,
      tone: index % 3 === 0 ? "yellow" : index % 3 === 1 ? "blue" : "",
      title: programme.title,
      course: programme.title,
      target: programme.intended_audience || programme.description || "Institutional programme",
      progress: 0,
      weeks: programme.duration || "Duration not set",
      action: "btn btn-primary",
    })),
    [apiProgrammes],
  );

  const visibleProgrammes = programmes.filter((programme) => {
    const matchesQuery = `${programme.title} ${programme.course} ${programme.target}`
      .toLowerCase()
      .includes(query.toLowerCase());
    const matchesStatus = !status || programme.status === status;
    return matchesQuery && matchesStatus;
  });

  async function createProgramme(event) {
    event.preventDefault();
    setCreateError("");
    const form = new FormData(event.currentTarget);
    const csrf = document.cookie.split("; ").find((item) => item.startsWith("edtech_csrf="))?.split("=")[1];
    try {
      const response = await fetch("/api/v1/programmes", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf ? decodeURIComponent(csrf) : "",
        },
        body: JSON.stringify({
          organisationId,
          title: form.get("title"),
          description: form.get("description"),
          intendedAudience: form.get("audience"),
          duration: form.get("duration"),
          status: "draft",
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setCreateError(payload.error || "Programme creation failed.");
        return;
      }
      setApiProgrammes((current) => [payload.programme, ...current]);
      setShowCreate(false);
    } catch {
      setCreateError("Unable to contact the programme service.");
    }
  }

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Organisation learning</span>
            <h1>
              Training <span className="text-purple">Programmes</span>
            </h1>
            <p>Organise courses around the learners and communities you support.</p>
          </div>
          <button className="btn btn-primary" type="button" onClick={() => setShowCreate((visible) => !visible)}>
            Create programme
          </button>
        </div>

        {showCreate && (
          <section className="card" style={{ marginBottom: "1.5rem" }}>
            <h2>Create programme</h2>
            <form className="auth-form" onSubmit={createProgramme}>
              <div className="form-field">
                <label className="form-label" htmlFor="programme-title">Title</label>
                <input className="form-control" id="programme-title" name="title" required />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="programme-description">Description</label>
                <textarea className="form-control" id="programme-description" name="description" />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="programme-audience">Target audience</label>
                <input className="form-control" id="programme-audience" name="audience" />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="programme-duration">Duration</label>
                <input className="form-control" id="programme-duration" name="duration" />
              </div>
              {createError && <p className="form-status" role="alert">{createError}</p>}
              <button className="btn btn-primary" type="submit">Create</button>
            </form>
          </section>
        )}

        <div className="filter-row">
          <input
            className="search-control"
            type="search"
            placeholder="Search programmes"
            aria-label="Search programmes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="select-control"
            aria-label="Programme status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">All status</option>
            <option value="active">Active</option>
            <option value="upcoming">Upcoming</option>
            <option value="completed">Completed</option>
          </select>
        </div>

        <div className="organisation-grid">
          {visibleProgrammes.map((programme) => (
            <article
              key={programme.id}
              className={`card programme-card${programme.tone ? ` card-${programme.tone}` : ""}`}
              data-programme-card
              data-status={programme.status}
            >
              <span className="tag">
                {programme.status === "active" ? "Active" : programme.status === "upcoming" ? "Upcoming" : "Completed"}
              </span>
              <h2>{programme.title}</h2>
              <p>Course: {programme.course}</p>
              <p>Target: {programme.target}</p>
              <div className="progress">
                <div className="progress-value" style={{ width: `${programme.progress}%` }} />
              </div>
              <p>
                {programme.progress ? `${programme.progress}% progress` : "Not started"} · {programme.weeks}
              </p>
              <Link className={programme.action} to="/pages/organisation/cohort-detail.html">
                View programme
              </Link>
            </article>
          ))}
        </div>
      </main>
    </OrganisationLayout>
  );
}

export function CohortDetailPage({ currentPath }) {
  const [cohort, setCohort] = useState(null);
  const [learners, setLearners] = useState([]);
  const [instructors, setInstructors] = useState([]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const organisationsResponse = await fetch("/api/v1/organisations", { credentials: "include" });
        if (!organisationsResponse.ok) return;
        const organisations = await organisationsResponse.json();
        const organisation = organisations.organisations?.[0];
        if (!organisation) return;
        const cohortsResponse = await fetch(
          `/api/v1/cohorts?organisationId=${encodeURIComponent(organisation.id)}`,
          { credentials: "include" },
        );
        if (!cohortsResponse.ok) return;
        const cohortsPayload = await cohortsResponse.json();
        const selected = cohortsPayload.cohorts?.[0];
        if (!selected) return;
        const detailResponse = await fetch(`/api/v1/cohorts/${selected.id}`, { credentials: "include" });
        if (!detailResponse.ok) return;
        const detail = await detailResponse.json();
        if (active) {
          setCohort(detail.cohort);
          setLearners(detail.learners || []);
          setInstructors(detail.instructors || []);
        }
      } catch {
        // Preserve the existing cohort layout if the API is unavailable.
      }
    }
    load();
    return () => { active = false; };
  }, []);

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">{cohort ? `${cohort.title} · ${cohort.programme_title}` : "Cohort"}</span>
            <h1>
              {cohort?.title || "Cohort"} <span className="text-purple">Details</span>
            </h1>
            <p>
              {instructors.length ? `Instructors: ${instructors.map((item) => item.display_name).join(", ")}` : "No instructor assigned"}
              {cohort?.starts_at ? ` · ${cohort.starts_at.slice(0, 10)} to ${cohort.ends_at?.slice(0, 10) || "Open"}` : ""}
            </p>
          </div>
          <div className="cluster">
            <button className="btn btn-secondary" type="button">
              Add learners
            </button>
            <Link className="btn btn-primary" to="/pages/organisation/reports.html">
              View report
            </Link>
          </div>
        </div>

        <section className="summary-grid">
          <SummaryCard title="Enrolled" value={String(learners.length)} tone="purple" />
          <SummaryCard title="Active" value={String(learners.filter((learner) => learner.status === "active").length)} tone="yellow" />
          <SummaryCard title="Completed" value={String(learners.filter((learner) => learner.status === "completed").length)} tone="blue" />
          <SummaryCard title="Removed" value={String(learners.filter((learner) => learner.status === "removed").length)} tone="orange" />
        </section>

        <section className="section">
          <div className="table-wrap">
            <table className="data-table organisation-table">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Progress</th>
                  <th>Assessment</th>
                  <th>Certificate</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {learners.map((learner) => (
                  <tr key={learner.id}>
                    <td>{learner.display_name}</td>
                    <td>See learner progress</td>
                    <td>See assessment results</td>
                    <td>{learner.status === "active" ? "Pending" : learner.status}</td>
                    <td>
                      <Link className="btn btn-secondary" to="/pages/organisation/learners.html">
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
                {!learners.length && (
                  <tr><td colSpan="5">No learners assigned to this cohort.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="section card card-blue">
          <span className="eyebrow">Cohort activity</span>
          <h2>Recent updates</h2>
          <div className="activity-list">
            <div className="activity-item">
              <i className="fas fa-user-plus" aria-hidden="true" />
              <span>Two learners joined the cohort</span>
            </div>
            <div className="activity-item">
              <i className="fas fa-certificate" aria-hidden="true" />
              <span>One completion certificate issued</span>
            </div>
          </div>
        </section>
      </main>
    </OrganisationLayout>
  );
}

export function LearnersPage({ currentPath }) {
  const { organisation, status, error } = useOrganisation();
  const id = organisation ? encodeURIComponent(organisation.id) : null;
  const members = useApi(id && `/api/v1/organisations/${id}/members`);
  const learners = (members.data?.members || []).filter((member) => member.role === "learner");
  const classNames = [...new Set(learners.flatMap((member) => member.classes || []))].sort();
  const [query, setQuery] = useState("");
  const [className, setClassName] = useState("");
  const visible = learners.filter((member) =>
    `${member.display_name} ${member.email}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    (!className || (member.classes || []).includes(className)));

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Organisation roster</span>
            <h1>
              Manage <span className="text-purple">Learners</span>
            </h1>
            <p>Learners join when an instructor adds them to a class.</p>
          </div>
        </div>

        <div className="filter-row">
          <input className="search-control" type="search" placeholder="Search learners" aria-label="Search learners" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className="select-control" aria-label="Class" value={className} onChange={(event) => setClassName(event.target.value)}>
            <option value="">All classes</option>
            {classNames.map((name) => <option key={name} value={name} data-preserve-language>{name}</option>)}
          </select>
        </div>

        {(status === "error" || members.status === "error") && (
          <p className="card" role="alert">{error || members.error}</p>
        )}

        <div className="table-wrap">
          <table className="data-table organisation-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Classes</th>
                <th>Quizzes taken</th>
                <th>Joined</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((member) => (
                <tr key={member.membership_id || member.id}>
                  <td data-preserve-language>{member.display_name}</td>
                  <td data-preserve-language>{member.email}</td>
                  <td>{member.classes?.length ? <span data-preserve-language>{member.classes.join(", ")}</span> : "No class"}</td>
                  <td>{member.lessons_assigned ? `${member.lessons_attempted}/${member.lessons_assigned} lessons` : "No lessons assigned"}</td>
                  <td>{formatDate(member.joined_at)}</td>
                  <td><span className="tag">{member.membership_status}</span></td>
                </tr>
              ))}
              {members.status === "ready" && !visible.length && (
                <tr><td colSpan="6">{learners.length ? "No learners match these filters." : "No learners have joined yet."}</td></tr>
              )}
              {members.status === "loading" && organisation && (
                <tr><td colSpan="6">Loading learners...</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </OrganisationLayout>
  );
}

export function ReportsPage({ currentPath }) {
  const { organisation } = useOrganisation();
  const id = organisation ? encodeURIComponent(organisation.id) : null;
  const analytics = useApi(id && `/api/v1/analytics/organisation/${id}`);
  const certificates = useApi(id && `/api/v1/organisations/${id}/certificates`);
  const metrics = analytics.data?.metrics;
  const courses = analytics.data?.coursePerformance || [];
  const issued = (certificates.data?.certificates || []).filter((item) => item.status === "valid");
  const certificateHolders = new Set(issued.map((item) => item.learnerEmail)).size;
  const members = useApi(id && `/api/v1/organisations/${id}/members`);
  const classLearners = (members.data?.members || []).filter((member) => member.role === "learner" && member.lessons_assigned > 0);
  const quizTakers = classLearners.filter((member) => member.lessons_attempted > 0).length;

  function download(format) {
    if (organisation) window.location.href = `/api/v1/reports/organisation/${id}/learners.${format}`;
  }

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Organisation insights</span>
            <h1>
              Programme <span className="text-purple">Performance</span>
            </h1>
            <p>Enrolment, completion and achievement across your programmes.</p>
          </div>
          <div className="cluster">
            <button className="btn btn-secondary" type="button" onClick={() => download("csv")} disabled={!organisation}>
              Export CSV
            </button>
            <button className="btn btn-primary" type="button" onClick={() => download("pdf")} disabled={!organisation}>
              Export PDF
            </button>
          </div>
        </div>

        {analytics.status === "error" && <p className="card" role="alert">{analytics.error}</p>}

        <section className="report-grid">
          <article className="card report-card card-yellow">
            <span className="eyebrow">Enrolment</span>
            <h2>{metrics ? `${metrics.totalEnrolledLearners} learners enrolled` : "-"}</h2>
            <p>{metrics ? `${metrics.activeLearners} with an active enrolment.` : "Learners enrolled in programmes, cohorts or courses."}</p>
            <div className="progress">
              <div className="progress-value" style={{ width: `${percentOf(metrics?.activeLearners, metrics?.totalEnrolledLearners)}%` }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Course completion</span>
            <h2>
              {metrics
                ? metrics.activeLearners
                  ? `${percentOf(metrics.completedLearners, metrics.activeLearners)}% completed`
                  : "No active learners yet"
                : "-"}
            </h2>
            <p>{metrics ? `Active learners who completed a course: ${metrics.completedLearners}/${metrics.activeLearners}.` : "Completed courses against active learners."}</p>
            <div className="progress">
              <div className="progress-value" style={{ width: `${percentOf(metrics?.completedLearners, metrics?.activeLearners)}%` }} />
            </div>
          </article>

          <article className="card report-card">
            <span className="eyebrow">Assessment outcomes</span>
            <h2>{metrics ? `${metrics.assessmentPassRate}% pass rate` : "-"}</h2>
            <p>Share of recorded assessment attempts that passed.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: `${Math.min(100, metrics?.assessmentPassRate || 0)}%` }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Certificate issuance</span>
            <h2>{certificates.status === "ready" ? `${issued.length} certificate${issued.length === 1 ? "" : "s"} issued` : "-"}</h2>
            <p>{metrics ? `Enrolled learners holding one: ${certificateHolders}/${metrics.totalEnrolledLearners}.` : "Valid certificates issued by your organisation."}</p>
            <div className="progress">
              <div className="progress-value" style={{ width: `${percentOf(certificateHolders, metrics?.totalEnrolledLearners)}%` }} />
            </div>
          </article>
        </section>

        <section className="section">
          <div className="card card-yellow">
            <span className="eyebrow">Class lessons</span>
            <h2>
              {members.status === "ready"
                ? `Class learners who took a lesson quiz: ${quizTakers}/${classLearners.length}`
                : "-"}
            </h2>
            <p>Learners in instructors' classes with at least one lesson assigned.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: `${percentOf(quizTakers, classLearners.length)}%` }} />
            </div>
          </div>
        </section>

        <section className="section">
          <div className="card">
            <span className="eyebrow">Course progress</span>
            <h2>Completion by course</h2>
            {analytics.status === "ready" && !courses.length && <p>No learners are enrolled in a course yet.</p>}
            <div className="activity-list">
              {courses.map((course) => (
                <div className="activity-item" key={course.id}>
                  <span><span data-preserve-language>{course.title}</span>{` (${course.completed_learners}/${course.enrolled_learners} learners)`}</span>
                  <strong>{Math.round(Number(course.completion_rate || 0))}%</strong>
                </div>
              ))}
            </div>
            {metrics && (
              <p>
                Learners with competency records: {metrics.competencyLearners}. Competencies demonstrated: {metrics.achievedCompetencyRecords}.
              </p>
            )}
          </div>
        </section>
      </main>
    </OrganisationLayout>
  );
}

// Certificates are issued on their own when a learner finishes a course. This
// form is for the exceptions, such as a course finished before that started.
function IssueCertificateForm({ organisationId, onIssued }) {
  const members = useApi(`/api/v1/organisations/${encodeURIComponent(organisationId)}/members`);
  const courses = useApi(`/api/v1/classes/course-options?organisationId=${encodeURIComponent(organisationId)}`);
  const learners = (members.data?.members || [])
    .filter((member) => member.role === "learner" && member.membership_status === "active");
  const [message, setMessage] = useState({ type: "", text: "" });
  const [saving, setSaving] = useState(false);

  async function issue(event) {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    setSaving(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await apiRequest("/api/v1/certificates/issuances", {
        method: "POST",
        body: {
          organisationId,
          learnerId: form.get("learnerId"),
          courseId: form.get("courseId"),
          achievementType: form.get("achievementType"),
        },
      });
      const learner = learners.find((item) => item.id === form.get("learnerId"));
      formElement.reset();
      setMessage({ type: "status", text: `Certificate issued to ${learner?.display_name || learner?.email || "the learner"}.` });
      onIssued();
    } catch (requestError) {
      setMessage({
        type: "error",
        text: requestError.status === 409
          ? "This learner has not finished the course yet, so a certificate cannot be issued."
          : requestError.status === 403
            ? "This learner is not enrolled in that course."
            : requestError.message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card stack section" style={{ marginBottom: "var(--space-5)" }} onSubmit={issue} aria-labelledby="issue-certificate-heading">
      <h2 id="issue-certificate-heading">Issue a certificate</h2>
      <p>Certificates are issued on their own when a learner finishes a course. Use this form when a learner finished but did not get one.</p>
      <div className="cluster">
        <label className="form-field">
          <span className="form-label">Learner</span>
          <select className="select-control" name="learnerId" required defaultValue="">
            <option value="" disabled>Choose a learner</option>
            {learners.map((learner) => (
              <option key={learner.id} value={learner.id} data-preserve-language>
                {learner.display_name ? `${learner.display_name} (${learner.email})` : learner.email}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">Course</span>
          <select className="select-control" name="courseId" required defaultValue="">
            <option value="" disabled>Choose a course</option>
            {(courses.data?.courses || []).map((course) => (
              <option key={course.id} value={course.id} data-preserve-language>{course.title}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span className="form-label">Certificate type</span>
          <select className="select-control" name="achievementType" defaultValue="completion">
            <option value="completion">Course completion</option>
            <option value="assessed_competency">Assessed competency</option>
          </select>
        </label>
      </div>
      {message.text && (
        <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
      )}
      <div>
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Issuing..." : "Issue certificate"}</button>
      </div>
    </form>
  );
}

export function CertificatesPage({ currentPath }) {
  const { organisation } = useOrganisation();
  const id = organisation ? encodeURIComponent(organisation.id) : null;
  const certificates = useApi(id && `/api/v1/organisations/${id}/certificates`);
  const rows = certificates.data?.certificates || [];
  const [query, setQuery] = useState("");
  const visible = rows.filter((row) =>
    `${row.learnerName || ""} ${row.courseTitle || ""} ${row.programmeTitle || ""} ${row.certificateNumber || ""} ${row.verificationCode}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()));

  function handleExport() {
    const escape = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const lines = [["Learner", "Email", "Course or programme", "Certificate", "Issued", "Status"]];
    for (const row of rows) {
      lines.push([row.learnerName, row.learnerEmail, row.courseTitle || row.programmeTitle, row.certificateNumber || row.verificationCode, formatDate(row.issuedAt), row.status]);
    }
    const csv = lines.map((line) => line.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "certificate-register.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Achievement records</span>
            <h1>
              Certificates and <span className="text-purple">Achievements</span>
            </h1>
            <p>Completion records issued by your organisation.</p>
          </div>
          <button className="btn btn-primary" type="button" onClick={handleExport} disabled={!rows.length}>
            Export register
          </button>
        </div>

        {organisation && <IssueCertificateForm organisationId={organisation.id} onIssued={certificates.reload} />}

        <div className="filter-row">
          <input className="search-control" type="search" placeholder="Search certificates" aria-label="Search certificates" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>

        {certificates.status === "error" && <p className="card" role="alert">{certificates.error}</p>}
        {certificates.status === "ready" && !visible.length && (
          <p className="card">{rows.length ? "No certificates match this search." : "No certificates have been issued yet."}</p>
        )}

        <div className="organisation-grid">
          {visible.map((row, index) => (
            <article key={row.id} className={`card certificate-card${index % 2 ? " card-blue" : ""}`}>
              <span className="eyebrow">{row.status === "valid" ? "Issued" : "Revoked"}</span>
              <h2 data-preserve-language>{row.courseTitle || row.programmeTitle || "Certificate"}</h2>
              <p data-preserve-language>{row.learnerName} · {row.certificateNumber || row.verificationCode}</p>
              <p>Issued {formatDate(row.issuedAt)}</p>
              <div className="certificate-actions">
                <a className="btn btn-secondary" href={`/verify-certificate/${encodeURIComponent(row.verificationCode)}`}>
                  Verify
                </a>
              </div>
            </article>
          ))}
        </div>
      </main>
    </OrganisationLayout>
  );
}

export function SettingsPage({ currentPath }) {
  const [organisation, setOrganisation] = useState(null);
  const [settings, setSettings] = useState({});
  const [members, setMembers] = useState([]);
  const [saveError, setSaveError] = useState("");
  const [saveStatus, setSaveStatus] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const organisationsResponse = await fetch("/api/v1/organisations", { credentials: "include" });
        if (!organisationsResponse.ok) return;
        const organisations = await organisationsResponse.json();
        const selected = organisations.organisations?.[0];
        if (!selected) return;
        const [settingsResponse, membersResponse] = await Promise.all([
          fetch(`/api/v1/organisations/${selected.id}/settings`, { credentials: "include" }),
          fetch(`/api/v1/organisations/${selected.id}/members`, { credentials: "include" }),
        ]);
        const settingsPayload = settingsResponse.ok ? await settingsResponse.json() : null;
        const membersPayload = membersResponse.ok ? await membersResponse.json() : { members: [] };
        if (active) {
          setOrganisation(settingsPayload?.organisation || selected);
          setSettings(settingsPayload?.settings || {});
          setMembers(membersPayload.members || []);
        }
      } catch {
        // Preserve the existing settings layout if the API is unavailable.
      }
    }
    load();
    return () => { active = false; };
  }, []);

  async function saveSettings(event) {
    event.preventDefault();
    if (!organisation) return;
    setSaveError("");
    setSaveStatus("");
    const form = new FormData(event.currentTarget);
    const csrf = document.cookie.split("; ").find((item) => item.startsWith("edtech_csrf="))?.split("=")[1];
    try {
      const response = await fetch(`/api/v1/organisations/${organisation.id}/settings`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf ? decodeURIComponent(csrf) : "",
        },
        body: JSON.stringify({
          settings: {
            defaultLanguage: form.get("defaultLanguage"),
            weeklyReporting: form.get("weeklyReporting") === "on",
            includeCertificateIssuer: form.get("includeCertificateIssuer") === "on",
          },
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setSaveError(payload.error || "Settings update failed.");
        return;
      }
      setSettings(payload.settings || {});
      setSaveStatus("Settings saved.");
    } catch {
      setSaveError("Unable to contact the settings service.");
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!organisation) return;
    setSaveError("");
    setSaveStatus("");
    const form = new FormData(event.currentTarget);
    const csrf = document.cookie.split("; ").find((item) => item.startsWith("edtech_csrf="))?.split("=")[1];
    try {
      const response = await fetch(`/api/v1/organisations/${organisation.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf ? decodeURIComponent(csrf) : "",
        },
        body: JSON.stringify({
          name: form.get("name"),
          description: form.get("description"),
          contactEmail: form.get("contactEmail"),
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setSaveError(payload.error || "Organisation update failed.");
        return;
      }
      setOrganisation(payload.organisation);
      setSaveStatus("Organisation profile saved.");
    } catch {
      setSaveError("Unable to update the organisation.");
    }
  }

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Configuration</span>
            <h1>
              Organisation <span className="text-purple">Settings</span>
            </h1>
            <p>Manage your plan, instructors and programme preferences.</p>
          </div>
        </div>

        <div className="settings-grid">
          <section className="card settings-card">
            <h2>Organisation profile</h2>
            <form onSubmit={saveProfile}>
              <div className="form-field">
                <label className="form-label" htmlFor="org-setting-name">Organisation name</label>
                <input className="form-control" id="org-setting-name" name="name" defaultValue={organisation?.name || "Organisation"} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="org-setting-description">Description</label>
                <textarea className="form-control" id="org-setting-description" name="description" defaultValue={organisation?.description || ""} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="org-setting-contact">Contact email</label>
                <input className="form-control" id="org-setting-contact" name="contactEmail" type="email" defaultValue={organisation?.contact_email || ""} />
              </div>
              {saveError && <p className="form-status" role="alert">{saveError}</p>}
              {saveStatus && <p className="form-status" role="status">{saveStatus}</p>}
              <button className="btn btn-primary" type="submit">Save profile</button>
            </form>
          </section>

          {organisation && <PlanAndUsage organisationId={organisation.id} />}

          {organisation && <InstructorInvitations organisationId={organisation.id} members={members} />}

          <section className="card settings-card card-yellow">
            <h2>Programme preferences</h2>
            <form onSubmit={saveSettings}>
              <div className="form-field">
                <label className="form-label" htmlFor="default-language">Default language</label>
                <select className="select-control" id="default-language" name="defaultLanguage" defaultValue={settings.defaultLanguage || "english-luganda"}>
                  {UI_LANGUAGES.filter((option) => option.code !== "en").map((option) => (
                    <option key={option.code} value={organisationLanguageValue(option)}>{`English and ${option.name}`}</option>
                  ))}
                  <option value="english">English</option>
                </select>
              </div>
              <label className="switch-row">
                Weekly reporting summary
                <input className="switch" name="weeklyReporting" type="checkbox" defaultChecked={settings.weeklyReporting !== false} />
              </label>
              <label className="switch-row">
                Include certificate issuer information
                <input className="switch" name="includeCertificateIssuer" type="checkbox" defaultChecked={settings.includeCertificateIssuer !== false} />
              </label>
              {saveError && <p className="form-status" role="alert">{saveError}</p>}
              {saveStatus && <p className="form-status" role="status">{saveStatus}</p>}
              <button className="btn btn-primary" type="submit">Save preferences</button>
            </form>
          </section>

          <section className="card settings-card">
            <h2>Privacy and account</h2>
            <p>Access is limited to this organisation’s demo records. Review account security and data-access information before using production systems.</p>
            <Link className="btn btn-secondary" to="/pages/organisation/dashboard.html">
              Read privacy information
            </Link>
          </section>
        </div>
      </main>
    </OrganisationLayout>
  );
}

const usageLabels = { instructors: "Instructors", learners: "Students", classes: "Classes" };

function PlanAndUsage({ organisationId }) {
  const [plans, setPlans] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/api/v1/plans"),
      apiRequest(`/api/v1/organisations/${organisationId}/subscription`),
    ]).then(([planPayload, subscriptionPayload]) => {
      if (!active) return;
      setPlans(planPayload.plans || []);
      setSubscription(subscriptionPayload.subscription);
      setUsage(subscriptionPayload.usage);
      setChoice(subscriptionPayload.subscription?.plan.id || "");
    }).catch((error) => active && setMessage({ type: "error", text: error.message }));
    return () => { active = false; };
  }, [organisationId]);

  async function changePlan(event) {
    event.preventDefault();
    setMessage({ type: "", text: "" });
    try {
      const payload = await apiRequest(`/api/v1/organisations/${organisationId}/subscription`, {
        method: "PUT",
        body: { planId: choice },
      });
      const next = payload.subscription;
      setSubscription(next);
      setUsage(payload.usage);
      const chosen = plans.find((plan) => plan.id === choice)?.name || "";
      let text = `You are now on the ${next.plan.name} plan.`;
      if (next.requestedPlan) text = `You asked for the ${chosen} plan. It starts once it is paid for.`;
      else if (next.status === "pending_payment") text = `The ${chosen} plan starts once it is paid for.`;
      setMessage({ type: "status", text });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    }
  }

  const limits = (subscription?.effectivePlan || subscription?.plan)?.limits || {};
  const onFreeLimits = subscription && subscription.effectivePlan && subscription.effectivePlan.id !== subscription.plan.id;
  return (
    <section className="card settings-card card-blue" aria-labelledby="plan-heading">
      <h2 id="plan-heading">Plan and usage</h2>
      {subscription ? (
        <>
          <p>
            Current plan: <strong>{subscription.plan.name}</strong>{" "}
            <span className="tag">{subscription.plan.priceLabel}</span>
          </p>
          <p data-plan-status>
            Status: <strong>{subscriptionStatusLabel(subscription)}</strong>
            {subscription.status === "active" && subscription.kind !== "demo" && subscription.currentPeriodEnd && (
              <> · Paid until {formatDate(subscription.currentPeriodEnd)}</>
            )}
          </p>
          {onFreeLimits && (
            <p><small>Your organisation uses the {subscription.effectivePlan.name} limits until the {subscription.plan.name} plan is paid for.</small></p>
          )}
          {subscription.requestedPlan && (
            <p><small>You asked to move to the {subscription.requestedPlan.name} plan. It starts once it is paid for.</small></p>
          )}
        </>
      ) : (
        <p>No plan selected yet.</p>
      )}
      {usage && (
        <div className="activity-list">
          {Object.entries(usageLabels).map(([key, label]) => (
            <div className="activity-item" key={key}>
              <span>{label}</span>
              <span>
                {usage[key]} of {limits[key] === null || limits[key] === undefined ? "unlimited" : limits[key]}
              </span>
            </div>
          ))}
        </div>
      )}
      {plans.length > 0 && (
        <form onSubmit={changePlan}>
          <PlanChoices plans={plans} value={choice} onChange={setChoice} name="settingsPlan" />
          <p><small>{PAYMENT_NOTE} Moving to the Free trial is immediate.</small></p>
          <button className="btn btn-secondary" type="submit" disabled={!choice || choice === subscription?.plan.id}>
            Change plan
          </button>
        </form>
      )}
      {message.text && (
        <p className="form-status" role={message.type === "error" ? "alert" : "status"}>{message.text}</p>
      )}
    </section>
  );
}

const invitationTags = {
  pending: "Waiting",
  accepted: "Joined",
  expired: "Expired",
  revoked: "Cancelled",
};

function InstructorInvitations({ organisationId, members }) {
  const [invitations, setInvitations] = useState([]);
  const [links, setLinks] = useState({});
  const [results, setResults] = useState([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((current) => current + 1);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/v1/organisations/${organisationId}/invitations?role=instructor`)
      .then((payload) => active && setInvitations(payload.invitations || []))
      .catch((requestError) => active && setError(requestError.message));
    return () => { active = false; };
  }, [organisationId, version]);

  async function invite(event) {
    event.preventDefault();
    setError("");
    setSending(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const payload = await apiRequest(`/api/v1/organisations/${organisationId}/invitations`, {
        method: "POST",
        body: { emails: [form.get("emails")], role: "instructor" },
      });
      setResults(payload.results);
      formElement.reset();
    } catch (requestError) {
      if (requestError.payload?.results) {
        setResults(requestError.payload.results);
      } else {
        setError(requestError.message);
      }
    } finally {
      setSending(false);
      reload();
    }
  }

  async function resend(invitation) {
    setError("");
    try {
      const payload = await apiRequest(
        `/api/v1/organisations/${organisationId}/invitations/${invitation.id}/resend`,
        { method: "POST" },
      );
      setLinks((current) => ({ ...current, [invitation.id]: payload.inviteUrl }));
      reload();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function revoke(invitation) {
    setError("");
    try {
      await apiRequest(`/api/v1/organisations/${organisationId}/invitations/${invitation.id}`, { method: "DELETE" });
      reload();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const staff = members.filter((member) => ["organisation_admin", "instructor"].includes(member.role));
  return (
    <section className="card settings-card" aria-labelledby="instructors-heading">
      <h2 id="instructors-heading">Instructors</h2>
      <p>Invite instructors by email. Each invitation also gives you a link you can share yourself.</p>
      <form onSubmit={invite}>
        <div className="form-field">
          <label className="form-label" htmlFor="instructor-emails">Instructor emails</label>
          <textarea
            className="form-control"
            id="instructor-emails"
            name="emails"
            placeholder="one@example.org, two@example.org"
            required
          />
        </div>
        <button className="btn btn-primary" type="submit" disabled={sending}>
          {sending ? "Sending..." : "Send invitations"}
        </button>
      </form>
      {results.length > 0 && (
        <div className="activity-list" aria-label="Invitation results">
          {results.map((result) => (
            <div className="activity-item" key={result.email} style={{ display: "block" }}>
              <strong>{result.email}</strong>{" "}
              {result.error ? (
                <span role="alert">{result.error}</span>
              ) : (
                <>
                  <span>{result.delivery?.sent ? "Email sent." : "Email could not be sent. Share the link instead."}</span>
                  <CopyLinkField url={result.inviteUrl} label={`Invitation link for ${result.email}`} />
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {error && <p className="form-status" role="alert">{error}</p>}
      <h3>Staff</h3>
      <div className="activity-list">
        {staff.map((member) => (
          <div className="activity-item" key={member.id}>
            <span>{member.display_name}</span>
            <span className="tag">{member.role === "organisation_admin" ? "administrator" : "instructor"}</span>
          </div>
        ))}
        {!staff.length && <div className="activity-item"><span>No staff members yet</span></div>}
      </div>
      {invitations.length > 0 && (
        <>
          <h3>Invitations</h3>
          <div className="activity-list">
            {invitations.map((invitation) => (
              <div className="activity-item" key={invitation.id} style={{ display: "block" }}>
                <span>{invitation.email}</span>{" "}
                <span className="tag">{invitationTags[invitation.status] || invitation.status}</span>{" "}
                {["pending", "expired"].includes(invitation.status) && (
                  <button className="btn btn-secondary" type="button" onClick={() => resend(invitation)}>
                    Resend
                  </button>
                )}{" "}
                {invitation.status === "pending" && (
                  <button className="btn btn-secondary" type="button" onClick={() => revoke(invitation)}>
                    Cancel
                  </button>
                )}
                {links[invitation.id] && (
                  <CopyLinkField url={links[invitation.id]} label={`New invitation link for ${invitation.email}`} />
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
