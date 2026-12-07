import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { CertificatesPage as AdminCertificatesPage, DashboardPage as AdminDashboardPage, UsersPage } from "./AdminPages.jsx";
import { DashboardPage as InstructorDashboardPage, LearnerDetailPage, ReportsPage } from "./InstructorPages.jsx";
import { DashboardPage as OrganisationDashboardPage, LearnersPage } from "./OrganisationPages.jsx";

function serve(payloads) {
  vi.stubGlobal("fetch", vi.fn(async (path) => {
    const payload = payloads[path];
    return payload
      ? { ok: true, status: 200, json: async () => payload }
      : { ok: false, status: 404, json: async () => ({ error: "Not found." }) };
  }));
}

function renderPage(element, path = "/") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </LanguageProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const classResults = {
  class: { id: "c1", title: "Evening group" },
  lessons: [{ id: "l1", title: "Strong passwords" }, { id: "l2", title: "Mobile money scams" }],
  students: [
    { id: "s1", name: "Amina", email: "amina@example.org", scores: { l1: { bestPercentage: 100, attempts: 1 }, l2: null } },
    { id: "s2", name: "Peter", email: "peter@example.org", scores: { l1: { bestPercentage: 40, attempts: 2 }, l2: { bestPercentage: 90, attempts: 1 } } },
  ],
};

describe("dashboards show figures from the server", () => {
  it("platform admin overview counts and register", async () => {
    serve({
      "/api/v1/admin/summary": {
        organisations: 3, users: 9, usersByRole: { learner: 6, instructor: 2, organisation_admin: 1, platform_admin: 1 },
        courses: 5, publishedCourses: 4, modules: 10, lessons: 24, publishedLessons: 1, lessonsWaitingForReview: 23, certificates: 2,
      },
      "/api/v1/admin/organisations": { organisations: [{ id: "o1", name: "Mukono Youth Centre", type: "ngo", status: "active", learnerCount: 6 }] },
    });
    renderPage(<AdminDashboardPage currentPath="/pages/admin/dashboard.html" />);
    expect(await screen.findByRole("heading", { name: "23 lessons waiting for review" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "5 courses · 10 modules" })).toBeInTheDocument();
    const row = (await screen.findByText("Mukono Youth Centre")).closest("tr");
    expect(within(row).getByText("NGO")).toBeInTheDocument();
    expect(within(row).getByText("6")).toBeInTheDocument();
    expect(screen.queryByText(/Sample/)).not.toBeInTheDocument();
  });

  it("users and certificates show empty states when there is nothing yet", async () => {
    serve({
      "/api/v1/admin/users?limit=200": { total: 0, users: [] },
      "/api/v1/admin/certificates?limit=200": { certificates: [] },
    });
    renderPage(<UsersPage currentPath="/pages/admin/users.html" />);
    expect(await screen.findByText("No users have this role yet.")).toBeInTheDocument();
    renderPage(<AdminCertificatesPage currentPath="/pages/admin/certificates.html" />);
    expect(await screen.findByText("No certificates have been issued yet.")).toBeInTheDocument();
    expect(screen.queryByText(/DEMO/)).not.toBeInTheDocument();
  });

  it("instructor dashboard lists real classes and learners to check in with", async () => {
    serve({
      "/api/v1/auth/session": { user: { id: "u1", name: "Peter Okello" }, memberships: [] },
      "/api/v1/classes": { classes: [{ id: "c1", title: "Evening group", status: "active", studentCount: 2, lessonCount: 2 }] },
      "/api/v1/classes/c1/results": classResults,
    });
    renderPage(<InstructorDashboardPage currentPath="/pages/instructor/dashboard.html" />);
    expect(await screen.findByRole("heading", { name: "Evening group" })).toBeInTheDocument();
    expect(screen.getByText("77% average best score")).toBeInTheDocument();
    expect(screen.getByText(/1 lesson not taken/)).toBeInTheDocument();
    expect(screen.getByText(/1 lesson below 70%/)).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "View" }).map((link) => link.getAttribute("href"));
    expect(links).toContain("/pages/instructor/learner-detail.html?class=c1&student=s1");
    expect(screen.queryByText(/Kasubi|Alex N/)).not.toBeInTheDocument();
  });

  it("instructor reports group scores by class and lesson", async () => {
    serve({
      "/api/v1/classes": { classes: [{ id: "c1", title: "Evening group", status: "active", studentCount: 2, lessonCount: 2 }] },
      "/api/v1/classes/c1/results": classResults,
    });
    renderPage(<ReportsPage currentPath="/pages/instructor/reports.html" />);
    expect(await screen.findByText("Evening group: Mobile money scams")).toBeInTheDocument();
    expect(screen.getByText("2/2")).toBeInTheDocument();
    expect(screen.getByText("70%")).toBeInTheDocument();
  });

  it("learner detail shows one student's lesson scores", async () => {
    serve({
      "/api/v1/classes/c1/students/s1": {
        class: { id: "c1", title: "Evening group" },
        student: { id: "s1", name: "Amina", email: "amina@example.org" },
        lessons: [
          { id: "l1", title: "Strong passwords", bestPercentage: 100, attempts: 1, lastAttemptAt: "2026-12-01T10:00:00Z" },
          { id: "l2", title: "Mobile money scams", bestPercentage: null, attempts: 0, lastAttemptAt: null },
        ],
        averagePercentage: 100,
        lessonsAttempted: 1,
      },
    });
    renderPage(<LearnerDetailPage currentPath="/pages/instructor/learner-detail.html" />, "/pages/instructor/learner-detail.html?class=c1&student=s1");
    expect(await screen.findByRole("heading", { name: "Amina" })).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("Not taken")).toBeInTheDocument();
    expect(screen.getAllByText("01 Dec 2026")).toHaveLength(2);
  });

  it("organisation dashboard and learners use the organisation's own records", async () => {
    serve({
      "/api/v1/organisations": { organisations: [{ id: "org-1", name: "Mukono Youth Centre" }] },
      "/api/v1/organisations/org-1/members": {
        members: [
          { id: "u2", email: "amina@example.org", display_name: "Amina", role: "learner", membership_status: "active", classes: ["Evening group"], lessons_assigned: 2, lessons_attempted: 1, joined_at: "2026-12-01T10:00:00Z" },
          { id: "u3", email: "peter@example.org", display_name: "Peter", role: "instructor", membership_status: "active", classes: [] },
        ],
      },
      "/api/v1/programmes?organisationId=org-1": { programmes: [] },
      "/api/v1/cohorts?organisationId=org-1": { cohorts: [] },
      "/api/v1/classes?organisationId=org-1": { classes: [{ id: "c1" }] },
      "/api/v1/analytics/organisation/org-1": { metrics: {}, cohorts: [], coursePerformance: [] },
      "/api/v1/organisations/org-1/lessons/review": { waiting: [], published: [] },
    });
    renderPage(<OrganisationDashboardPage currentPath="/pages/organisation/dashboard.html" />);
    expect(await screen.findByText(/No programmes yet/)).toBeInTheDocument();
    const learners = screen.getByText("Learners", { selector: ".summary-card p" }).closest("article");
    expect(await within(learners).findByText("1")).toBeInTheDocument();
    expect(screen.queryByText(/64%|Computer Basics/)).not.toBeInTheDocument();

    renderPage(<LearnersPage currentPath="/pages/organisation/learners.html" />);
    const row = (await screen.findByText("amina@example.org")).closest("tr");
    expect(within(row).getByText("Evening group")).toBeInTheDocument();
    expect(within(row).getByText("1/2 lessons")).toBeInTheDocument();
    expect(screen.queryByText("peter@example.org")).not.toBeInTheDocument();
  });

  it("dashboards switch to Luganda and keep names and titles as entered", async () => {
    window.localStorage.setItem("edtech-language", "Luganda");
    serve({
      "/api/v1/auth/session": { user: { id: "u1", name: "Peter Okello" }, memberships: [] },
      "/api/v1/classes": { classes: [{ id: "c1", title: "Evening group", status: "active", studentCount: 2, lessonCount: 2 }] },
      "/api/v1/classes/c1/results": classResults,
      "/api/v1/admin/summary": {
        organisations: 1, users: 2, usersByRole: { learner: 1, instructor: 1, organisation_admin: 0, platform_admin: 1 },
        courses: 5, publishedCourses: 5, modules: 10, lessons: 24, publishedLessons: 1, lessonsWaitingForReview: 23, certificates: 0,
      },
      "/api/v1/admin/organisations": { organisations: [{ id: "o1", name: "Mukono Youth Centre", type: "ngo", status: "active", learnerCount: 1 }] },
    });
    try {
      renderPage(<InstructorDashboardPage currentPath="/pages/instructor/dashboard.html" />);
      expect(await screen.findByText("77% ekigero ky’obubonero obusinga")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Evening group" })).toBeInTheDocument();
      expect(screen.getByText(/1 essomo eritakoleddwa/)).toBeInTheDocument();

      renderPage(<AdminDashboardPage currentPath="/pages/admin/dashboard.html" />);
      expect(await screen.findByRole("heading", { name: "23 amasomo agalinda okukeberebwa" })).toBeInTheDocument();
      expect(await screen.findByText("Mukono Youth Centre")).toBeInTheDocument();

      const text = document.body.textContent;
      for (const english of ["average best score", "waiting for review", "not taken", "Learners to check in with", "Loading", "Sign out"]) {
        expect(text).not.toContain(english);
      }
    } finally {
      window.localStorage.removeItem("edtech-language");
    }
  });
});
