import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { OrganisationHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent } from "../context/LanguageContext.jsx";
import organisationStyles from "../styles/legacy/pages/organisation.css?inline";
import CopyLinkField from "../components/CopyLinkField.jsx";
import { apiRequest } from "../lib/api.js";
import { PlanChoices } from "./AuthPages.jsx";
import LessonReview from "../components/LessonReview.jsx";

function OrganisationLayout({ currentPath, children }) {
  return (
    <LocalizedContent>
      <>
        <style>{organisationStyles}</style>
        <PageFontLoader includeCaveat={false} />
        <OrganisationHeader currentPath={currentPath} />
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
  const [summary, setSummary] = useState({
    organisations: 0,
    programmes: 0,
    cohorts: 0,
  });
  const [organisationId, setOrganisationId] = useState(null);
  const [organisationName, setOrganisationName] = useState("");

  useEffect(() => {
    let active = true;
    async function loadSummary() {
      try {
        const organisationsResponse = await fetch("/api/v1/organisations", { credentials: "include" });
        if (!organisationsResponse.ok) return;
        const organisationsPayload = await organisationsResponse.json();
        const organisation = organisationsPayload.organisations?.[0];
        if (!organisation) return;
        if (active) {
          setOrganisationId(organisation.id);
          setOrganisationName(organisation.name || "");
        }
        const [programmesResponse, cohortsResponse] = await Promise.all([
          fetch(`/api/v1/programmes?organisationId=${encodeURIComponent(organisation.id)}`, { credentials: "include" }),
          fetch(`/api/v1/cohorts?organisationId=${encodeURIComponent(organisation.id)}`, { credentials: "include" }),
        ]);
        const programmesPayload = programmesResponse.ok ? await programmesResponse.json() : { programmes: [] };
        const cohortsPayload = cohortsResponse.ok ? await cohortsResponse.json() : { cohorts: [] };
        if (active) {
          setSummary({
            organisations: organisationsPayload.organisations.length,
            programmes: programmesPayload.programmes.length,
            cohorts: cohortsPayload.cohorts.length,
          });
        }
      } catch {
        // The existing dashboard layout remains visible while API data is unavailable.
      }
    }
    loadSummary();
    return () => { active = false; };
  }, []);

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">{organisationName || "Your organisation"}</span>
            <h1>
              Organisation <span className="text-purple">Overview</span>
            </h1>
            <p>See how your programmes and learners are progressing.</p>
          </div>
          <div className="cluster">
            <Link className="btn btn-secondary" to="/pages/organisation/learners.html">
              Add learners
            </Link>
            <Link className="btn btn-primary" to="/pages/organisation/programmes.html">
              Create programme
            </Link>
          </div>
        </div>

        <section className="summary-grid">
          <SummaryCard title="Organisations" value={summary.organisations} tone="purple" />
          <SummaryCard title="Active programmes" value={summary.programmes} tone="yellow" />
          <SummaryCard title="Cohorts" value={summary.cohorts} tone="blue" />
          <SummaryCard title="Completion rate" value="64%" tone="orange" />
        </section>

        {organisationId && <LessonReview organisationId={organisationId} />}

        <section className="section">
          <div className="section-title">
            <span className="eyebrow">Programme overview</span>
            <h2>Learning at a glance</h2>
          </div>
          <div className="organisation-grid">
            <article className="card programme-card card-yellow">
              <span className="tag">Active</span>
              <h2>Digital Foundations</h2>
              <p>42 learners · Jan 10 to Mar 28</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "72%" }} />
              </div>
              <p>72% progress</p>
              <Link className="btn btn-primary" to="/pages/organisation/cohort-detail.html">
                View programme
              </Link>
            </article>

            <article className="card programme-card card-blue">
              <span className="tag">Active</span>
              <h2>Computer Basics</h2>
              <p>31 learners · Feb 02 to Apr 18</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "48%" }} />
              </div>
              <p>48% progress</p>
              <Link className="btn btn-primary" to="/pages/organisation/cohort-detail.html">
                View programme
              </Link>
            </article>

            <article className="card programme-card">
              <span className="tag">Upcoming</span>
              <h2>Digital Safety</h2>
              <p>13 learners · May 05 to Jun 20</p>
              <div className="progress">
                <div className="progress-value" style={{ width: "0%" }} />
              </div>
              <p>Not started</p>
              <Link className="btn btn-secondary" to="/pages/organisation/programmes.html">
                View programme
              </Link>
            </article>
          </div>
        </section>

        <section className="section two-column">
          <div>
            <span className="eyebrow">Recent activity</span>
            <h2>What changed</h2>
            <div className="activity-list">
              <div className="activity-item">
                <i className="fas fa-user-plus" aria-hidden="true" />
                <span>8 learners enrolled this week</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-certificate" aria-hidden="true" />
                <span>5 certificates issued</span>
              </div>
              <div className="activity-item">
                <i className="fas fa-chart-line" aria-hidden="true" />
                <span>Assessment activity increased</span>
              </div>
            </div>
          </div>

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
  const [members, setMembers] = useState([]);
  const [cohorts, setCohorts] = useState([]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const organisationsResponse = await fetch("/api/v1/organisations", { credentials: "include" });
        if (!organisationsResponse.ok) return;
        const organisations = await organisationsResponse.json();
        const organisation = organisations.organisations?.[0];
        if (!organisation) return;
        const [membersResponse, cohortsResponse] = await Promise.all([
          fetch(`/api/v1/organisations/${organisation.id}/members`, { credentials: "include" }),
          fetch(`/api/v1/cohorts?organisationId=${encodeURIComponent(organisation.id)}`, { credentials: "include" }),
        ]);
        const membersPayload = membersResponse.ok ? await membersResponse.json() : { members: [] };
        const cohortsPayload = cohortsResponse.ok ? await cohortsResponse.json() : { cohorts: [] };
        if (active) {
          setMembers((membersPayload.members || []).filter((member) => member.role === "learner"));
          setCohorts(cohortsPayload.cohorts || []);
        }
      } catch {
        // Preserve the existing learner roster layout if the API is unavailable.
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
            <span className="eyebrow">Organisation roster</span>
            <h1>
              Manage <span className="text-purple">Learners</span>
            </h1>
            <p>Review learner progress within your organisation.</p>
          </div>
          <button className="btn btn-primary" type="button">
            Add learner
          </button>
        </div>

        <div className="filter-row">
          <input className="search-control" type="search" placeholder="Search learners" aria-label="Search learners" />
          <select className="select-control" aria-label="Cohort">
            <option>All cohorts</option>
            {cohorts.map((cohort) => <option key={cohort.id}>{cohort.title}</option>)}
          </select>
          <select className="select-control" aria-label="Progress status">
            <option>All progress</option>
            <option>In progress</option>
            <option>Completed</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table organisation-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Identifier</th>
                <th>Cohort</th>
                <th>Course</th>
                <th>Progress</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>{member.display_name}</td>
                  <td>{member.id}</td>
                  <td>{cohorts.find((cohort) => cohort.organisation_id === member.organisation_id)?.title || "Unassigned"}</td>
                  <td>Programme courses</td>
                  <td>-</td>
                  <td><span className="tag">{member.membership_status}</span></td>
                </tr>
              ))}
              {!members.length && (
                <tr><td colSpan="6">No learner members found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </OrganisationLayout>
  );
}

export function ReportsPage({ currentPath }) {
  const [organisationId, setOrganisationId] = useState("");
  const [report, setReport] = useState(null);

  useEffect(() => {
    let active=true;
    async function load() {
      try {
        const organisationResponse=await fetch("/api/v1/organisations",{credentials:"include"});
        if(!organisationResponse.ok) return;
        const organisations=await organisationResponse.json();
        const organisation=organisations.organisations?.[0];
        if(!organisation) return;
        setOrganisationId(organisation.id);
        const reportResponse=await fetch(`/api/v1/analytics/organisation/${organisation.id}`,{credentials:"include"});
        if(!reportResponse.ok) return;
        const reportPayload=await reportResponse.json();
        if(active) setReport(reportPayload);
      } catch {}
    }
    load();
    return ()=>{active=false};
  },[]);

  function exportReport() {
    if (!organisationId) return;
    window.location.href=`/api/v1/reports/organisation/${organisationId}/learners.csv`;
  }

  function exportPdfReport() {
    if (!organisationId) return;
    window.location.href=`/api/v1/reports/organisation/${organisationId}/learners.pdf`;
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
            <p>Understand enrolment, engagement and achievement across your programmes.</p>
          </div>
          <div className="cluster">
            <button className="btn btn-secondary" type="button" onClick={exportReport}>
              Export CSV
            </button>
            <button className="btn btn-primary" type="button" onClick={exportPdfReport}>
              Export PDF
            </button>
          </div>
        </div>

        <div className="filter-row">
          <select className="select-control" aria-label="Date range" defaultValue="this-term">
            <option value="this-term">This term</option>
            <option>Last 30 days</option>
          </select>
          <select className="select-control" aria-label="Programme" defaultValue="all">
            <option value="all">All programmes</option>
            <option>Digital Foundations</option>
          </select>
          <select className="select-control" aria-label="Cohort" defaultValue="all">
            <option value="all">All cohorts</option>
            <option>Kasubi Starters</option>
          </select>
          <select className="select-control" aria-label="Location" defaultValue="all">
            <option value="all">All locations</option>
            <option>Demo location</option>
          </select>
        </div>

        <section className="report-grid">
          <article className="card report-card card-yellow">
            <span className="eyebrow">Enrolment</span>
            <h2>{report?.metrics?.totalEnrolledLearners ?? 0} learners enrolled</h2>
            <p>Across organisation-specific active and completed enrolments.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: "76%" }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Course completion</span>
            <h2>{report?.metrics?.activeLearners ? `${report.metrics.completedLearners} completed` : "0 completed"}</h2>
            <p>Completion is measured against enrolled programme learners.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: "64%" }} />
            </div>
          </article>

          <article className="card report-card">
            <span className="eyebrow">Assessment outcomes</span>
            <h2>{report?.metrics?.assessmentPassRate ?? 0}% pass rate</h2>
            <p>Assessment results across available checkpoints.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: "82%" }} />
            </div>
          </article>

          <article className="card report-card card-blue">
            <span className="eyebrow">Certificate issuance</span>
            <h2>{report?.metrics?.competencyLearners ?? 0} competency learners</h2>
            <p>Completion records issued to eligible learners.</p>
            <div className="progress">
              <div className="progress-value" style={{ width: "52%" }} />
            </div>
          </article>
        </section>

        <section className="section">
          <div className="card">
            <span className="eyebrow">Competency progress</span>
            <h2>Skills learners are building</h2>
            <div className="activity-list">
              <div className="activity-item">
                <span>Computer fundamentals</span>
                <strong>78%</strong>
              </div>
              <div className="activity-item">
                <span>File and productivity skills</span>
                <strong>61%</strong>
              </div>
              <div className="activity-item">
                <span>Digital safety habits</span>
                <strong>49%</strong>
              </div>
            </div>
          </div>
        </section>
      </main>
    </OrganisationLayout>
  );
}

export function CertificatesPage({ currentPath }) {
  const handleExport = () => {
    const csv = "Learner,Programme,Certificate ID,Status\nDemo learner,Digital Foundations,SKL-DEMO-001,Issued\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "edtech-certificate-register-demo.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <OrganisationLayout currentPath={currentPath}>
      <main className="page-main">
        <div className="organisation-top">
          <div>
            <span className="eyebrow">Achievement records</span>
            <h1>
              Certificates and <span className="text-purple">Achievements</span>
            </h1>
            <p>Review completion records issued by your organisation.</p>
          </div>
          <button className="btn btn-primary" type="button" onClick={handleExport}>
            Export register
          </button>
        </div>

        <div className="filter-row">
          <input className="search-control" type="search" placeholder="Search certificates" aria-label="Search certificates" />
          <select className="select-control" aria-label="Programme" defaultValue="all">
            <option value="all">All programmes</option>
            <option>Digital Foundations</option>
          </select>
        </div>

        <div className="organisation-grid">
          <article className="card certificate-card">
            <span className="eyebrow">Issued</span>
            <h2>Computer Basics</h2>
            <p>Demo learner C. · SKL-DEMO-001</p>
            <p>Issued 14 November 2026</p>
            <div className="certificate-actions">
              <button className="btn btn-secondary" type="button">View certificate</button>
              <button className="btn btn-secondary" type="button">Verify</button>
            </div>
          </article>

          <article className="card certificate-card card-blue">
            <span className="eyebrow">Issued</span>
            <h2>Digital Foundations</h2>
            <p>Demo learner D. · SKL-DEMO-002</p>
            <p>Issued 12 November 2026</p>
            <div className="certificate-actions">
              <button className="btn btn-secondary" type="button">View certificate</button>
              <button className="btn btn-secondary" type="button">Verify</button>
            </div>
          </article>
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
                  <option value="english-luganda">English and Luganda</option>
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
      setSubscription(payload.subscription);
      setUsage(payload.usage);
      setMessage({ type: "status", text: `You are now on the ${payload.subscription.plan.name} plan.` });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    }
  }

  const limits = subscription?.plan.limits || {};
  return (
    <section className="card settings-card card-blue" aria-labelledby="plan-heading">
      <h2 id="plan-heading">Plan and usage</h2>
      {subscription ? (
        <p>
          Current plan: <strong>{subscription.plan.name}</strong>{" "}
          <span className="tag">{subscription.plan.priceLabel}</span>
        </p>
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
          <p><small>Payments are not enabled yet. Changing plan updates your limits straight away.</small></p>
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
