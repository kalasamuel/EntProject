import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { CourseDetailPage, CoursesPage } from "./PublicPages.jsx";

function serve(payloads) {
  vi.stubGlobal("fetch", vi.fn(async (path) => {
    const payload = payloads[path];
    return payload
      ? { ok: true, status: 200, json: async () => payload }
      : { ok: false, status: 404, json: async () => ({ error: "Course not found." }) };
  }));
}

function renderPage(element, path) {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </LanguageProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const safety = {
  id: "c4",
  title: "Digital Safety",
  description: "Keep your phone, mobile money and online accounts safe.",
  objectives: ["Create strong passwords and PINs and keep them private", "Turn on two-step verification for important accounts"],
  difficulty: "intermediate",
  duration: "About 5 weeks, one lesson a week",
  languages: ["en", "lg"],
  moduleCount: 2,
  lessonCount: 5,
};

describe("public catalogue", () => {
  it("lists the courses from the server", async () => {
    serve({ "/api/v1/public/courses": { courses: [safety] } });
    renderPage(<CoursesPage currentPath="/pages/public/courses.html" />, "/pages/public/courses.html");
    const card = (await screen.findByRole("heading", { name: "Digital Safety" })).closest("article");
    expect(within(card).getByText("5 lessons · About 5 weeks, one lesson a week")).toBeInTheDocument();
    expect(within(card).getByText("English and Luganda")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "View course" })).toHaveAttribute("href", "/pages/public/course-detail.html?course=c4");
    expect(screen.queryByText(/Computer Basics|2\.5 hours/)).not.toBeInTheDocument();
  });

  it("shows one course's objectives, modules and lessons", async () => {
    serve({
      "/api/v1/public/courses/c4": {
        course: safety,
        modules: [
          { id: "m1", title: "Protect your accounts", lessons: [{ id: "l1", title: "Strong passwords and PINs" }, { id: "l2", title: "Two-step verification" }] },
          { id: "m2", title: "Spot scams", lessons: [{ id: "l3", title: "Mobile money scams" }] },
        ],
      },
    });
    renderPage(<CourseDetailPage currentPath="/pages/public/course-detail.html" />, "/pages/public/course-detail.html?course=c4");
    expect(await screen.findByRole("heading", { level: 1, name: "Digital Safety" })).toBeInTheDocument();
    expect(screen.getByText("Turn on two-step verification for important accounts")).toBeInTheDocument();
    expect(screen.getByText("01 · Protect your accounts")).toBeInTheDocument();
    expect(screen.getByText("Mobile money scams")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2 modules" })).toBeInTheDocument();
    expect(screen.queryByText(/Introduction to Computers|Operating Systems/)).not.toBeInTheDocument();
  });

  it("shows the course text in Luganda and keeps the course title", async () => {
    window.localStorage.setItem("edtech-language", "Luganda");
    try {
      serve({ "/api/v1/public/courses": { courses: [safety] } });
      renderPage(<CoursesPage currentPath="/pages/public/courses.html" />, "/pages/public/courses.html");
      expect(await screen.findByRole("heading", { name: "Digital Safety" })).toBeInTheDocument();
      expect(screen.getByText("Lungereza ne Luganda")).toBeInTheDocument();
      expect(screen.getByText(/Wiiki nga 5, essomo limu buli wiiki/)).toBeInTheDocument();
    } finally {
      window.localStorage.removeItem("edtech-language");
    }
  });

  it("explains when the course is missing", async () => {
    serve({});
    renderPage(<CourseDetailPage currentPath="/pages/public/course-detail.html" />, "/pages/public/course-detail.html?course=gone");
    expect(await screen.findByRole("heading", { name: "Course not found" })).toBeInTheDocument();
  });
});
