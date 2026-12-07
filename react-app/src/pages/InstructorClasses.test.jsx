import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { ClassDetailPage, ClassesPage } from "./InstructorPages.jsx";

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function routeFetch(routes) {
  return vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return typeof handler === "function" ? handler(options) : handler;
  });
}

function renderPage(element, url = "/") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[url]}>{element}</MemoryRouter>
    </LanguageProvider>,
  );
}

const session = jsonResponse({
  user: { id: "u1", name: "Teacher" },
  memberships: [{ organisationId: "org-1", organisationName: "Mukono Youth Centre", role: "instructor" }],
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("instructor classes", () => {
  it("creates a class and lists it with its counts", async () => {
    let classes = [];
    let created;
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/auth/session": session,
      "GET /api/v1/classes?includeArchived=true": () => jsonResponse({ classes }),
      "GET /api/v1/analytics/instructor/cohorts": jsonResponse({ cohorts: [] }),
      "GET /api/instructor/lessons": jsonResponse({ lessons: [] }),
      "GET /api/v1/classes/course-options?organisationId=org-1": jsonResponse({
        courses: [{ id: "course-1", title: "Digital Safety", ownership: "platform", status: "published" }],
      }),
      "POST /api/v1/classes": (options) => {
        created = JSON.parse(options.body);
        classes = [{
          id: "class-1", title: created.title, status: "active", studentCount: 0, invitedCount: 2, lessonCount: 1,
          courseId: "course-1", courseTitle: "Digital Safety",
        }];
        return jsonResponse({ class: classes[0] }, 201);
      },
    }));
    renderPage(<ClassesPage currentPath="/pages/instructor/classes.html" />);

    expect(await screen.findByText(/No classes here yet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Class name"), { target: { value: "Evening group" } });
    await screen.findByRole("option", { name: "Digital Safety" });
    fireEvent.change(screen.getByLabelText("Course"), { target: { value: "course-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create class" }));

    const card = (await screen.findByRole("heading", { name: "Evening group" })).closest("[data-class-card]");
    expect(within(card).getByText("0 students, 2 invited")).toBeInTheDocument();
    expect(within(card).getByText("Digital Safety")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "View details" }))
      .toHaveAttribute("href", "/pages/instructor/class-detail.html?id=class-1");
    expect(created).toEqual({ title: "Evening group", description: "", courseId: "course-1" });
  });
});

describe("class detail", () => {
  it("shows the course lessons, students, quiz results and invitation links", async () => {
    let hidden = false;
    const detail = () => ({
      id: "class-1",
      title: "Evening group",
      status: "active",
      organisationId: "org-1",
      studentCount: 1,
      invitedCount: 0,
      lessonCount: 1,
      course: { id: "course-1", title: "Digital Safety" },
      uploadCourseId: "uploads",
      students: [{ id: "m1", userId: "s1", email: "amina@example.org", name: "Amina", status: "active" }],
      courseLessons: [{ id: "lesson-1", title: "Safe browsing", published: true, hidden, opensAt: null, moduleTitle: "Online safety" }],
      extraLessons: [],
      lessons: [{ id: "lesson-1", title: "Safe browsing", published: true, hidden, opensAt: null }],
    });
    let settings;
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/classes/class-1": () => jsonResponse({ class: detail() }),
      "GET /api/v1/classes/class-1/results": jsonResponse({
        lessons: [{ id: "lesson-1", title: "Safe browsing", published: true }],
        students: [{ id: "s1", name: "Amina", email: "amina@example.org", scores: { "lesson-1": { bestPercentage: 80, attempts: 2 } } }],
      }),
      "GET /api/instructor/lessons": jsonResponse({
        lessons: [
          { id: "lesson-2", title: "Strong passwords", status: "processing_complete", course_id: "uploads" },
          { id: "lesson-4", title: "Other course lesson", status: "published", course_id: "course-9" },
        ],
      }),
      "PATCH /api/v1/classes/class-1/lessons/lesson-1/settings": (options) => {
        settings = JSON.parse(options.body);
        hidden = settings.hidden;
        return jsonResponse({ ok: true });
      },
      "PUT /api/v1/classes/class-1/lessons/lesson-2": jsonResponse({ ok: true }),
      "POST /api/v1/classes/class-1/students": jsonResponse({
        results: [{ email: "new@example.org", status: "invited", inviteUrl: "http://localhost/pages/auth/register.html#invite=xyz", delivery: { sent: true } }],
      }, 201),
    }));
    renderPage(<ClassDetailPage currentPath="/pages/instructor/class-detail.html" />, "/pages/instructor/class-detail.html?id=class-1");

    expect(await screen.findByRole("heading", { name: "Evening group" })).toBeInTheDocument();
    expect(screen.getByText("80% (2 attempts)")).toBeInTheDocument();
    const courseLessons = screen.getByLabelText("Course lessons");
    expect(within(courseLessons).getByText("Safe browsing")).toBeInTheDocument();
    fireEvent.click(within(courseLessons).getByRole("button", { name: "Hide" }));
    expect(await screen.findByText("Lesson settings saved.")).toBeInTheDocument();
    expect(settings).toEqual({ hidden: true, opensAt: null });

    const assign = screen.getByLabelText("Add one of your lessons");
    expect(within(assign).getAllByRole("option").map((option) => option.textContent))
      .toEqual(expect.arrayContaining(["Strong passwords"]));
    expect(within(assign).queryByRole("option", { name: "Other course lesson" })).toBeNull();
    fireEvent.change(assign, { target: { value: "lesson-2" } });
    expect(await screen.findByText("Lesson added to the class.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Student emails"), { target: { value: "new@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Add students" }));
    expect(await screen.findByLabelText("Invitation link for new@example.org"))
      .toHaveValue("http://localhost/pages/auth/register.html#invite=xyz");
  });
});
