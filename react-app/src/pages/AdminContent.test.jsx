import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { ContentLibraryPage, LessonEditorPage } from "./AdminPages.jsx";

function serve(payloads) {
  const fetchMock = vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    const payload = payloads[key];
    return payload
      ? { ok: true, status: 200, json: async () => payload }
      : { ok: false, status: 404, json: async () => ({ error: "Not found." }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage(element, path) {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </LanguageProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const content = {
  course: { id: "c4", title: "Digital Safety", ownership_type: "platform", organisation_id: null },
  modules: [
    {
      module_id: "m1",
      module_title: "Protect your accounts",
      lessons: [
        { id: "l1", title: "Strong passwords and PINs", description: "Make a PIN nobody can guess.", objective: "Create a strong PIN", status: "draft" },
        { id: "l2", title: "Two-step verification", description: "", objective: "", status: "published" },
      ],
    },
  ],
};

const queue = {
  waiting: [{
    id: "l1",
    title: "Strong passwords and PINs",
    content: {
      en: { title: "Strong passwords and PINs", sections: [{ heading: "Why PINs matter", content: "Anyone who knows your PIN can send your money." }], quiz: [{}, {}] },
      lg: { title: "Passwords ne PIN ez’amaanyi", sections: [] },
    },
  }],
  published: [{ id: "l2", title: "Two-step verification" }],
};

const lessons = {
  lessons: [
    { id: "l1", editorial_status: "pending_language_review", version_editorial_status: "pending_language_review", version: 1, english_approved_at: "2026-12-01T10:00:00Z", luganda_approved_at: null },
    { id: "l2", editorial_status: "published", version_editorial_status: "published", version: 2, english_approved_at: "2026-12-01T10:00:00Z", luganda_approved_at: "2026-12-02T10:00:00Z" },
  ],
};

describe("admin content pages use real courses and lessons", () => {
  it("content library links each course to its editor", async () => {
    serve({ "GET /api/v1/courses/manage": { courses: [{ id: "c4", title: "Digital Safety", status: "published", module_count: 2, lesson_count: 5 }] } });
    renderPage(<ContentLibraryPage currentPath="/pages/admin/content-library.html" />, "/pages/admin/content-library.html");
    const card = (await screen.findByRole("heading", { name: "Digital Safety" })).closest("article");
    expect(within(card).getByText("2 modules · 5 lessons")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/pages/admin/lesson-editor.html?course=c4");
  });

  it("lesson editor shows the chosen lesson's real text and status, and saves changes", async () => {
    const fetchMock = serve({
      "GET /api/v1/courses/c4/content": content,
      "GET /api/v1/lessons": lessons,
      "GET /api/v1/platform/lessons/review": queue,
      "PATCH /api/v1/lessons/l1": { lesson: { id: "l1" } },
    });
    renderPage(<LessonEditorPage currentPath="/pages/admin/lesson-editor.html" />, "/pages/admin/lesson-editor.html?course=c4&lesson=l1");
    expect(await screen.findByLabelText("Lesson title")).toHaveValue("Strong passwords and PINs");
    expect(screen.getByText("Anyone who knows your PIN can send your money.")).toBeInTheDocument();
    expect(screen.getByText("Waiting for Luganda review")).toBeInTheDocument();
    expect(screen.getByText("01 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("Not yet")).toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
    expect(screen.queryByText(/v0\.3|Introduction to Computers|PostgreSQL/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Lesson title"), { target: { value: "Strong PINs" } });
    fireEvent.click(screen.getByRole("button", { name: "Save lesson" }));
    expect(await screen.findByText("Lesson saved.")).toBeInTheDocument();
    const patch = fetchMock.mock.calls.find(([path, options]) => path === "/api/v1/lessons/l1" && options?.method === "PATCH");
    expect(JSON.parse(patch[1].body)).toEqual({ title: "Strong PINs", description: "Make a PIN nobody can guess.", objective: "Create a strong PIN" });
  });

  it("lesson editor shows each new lesson language and its approval", async () => {
    const swahiliQueue = {
      ...queue,
      waiting: [{
        ...queue.waiting[0],
        content: { ...queue.waiting[0].content, sw: { title: "Nenosiri imara", sections: [] } },
        review: { languageApprovals: { sw: false } },
      }],
    };
    serve({
      "GET /api/v1/courses/c4/content": content,
      "GET /api/v1/lessons": lessons,
      "GET /api/v1/platform/lessons/review": swahiliQueue,
    });
    renderPage(<LessonEditorPage currentPath="/pages/admin/lesson-editor.html" />, "/pages/admin/lesson-editor.html?course=c4&lesson=l1");
    const heading = await screen.findByRole("heading", { name: "Swahili: Nenosiri imara" });
    expect(heading.closest("[lang]")).toHaveAttribute("lang", "sw");
    const row = screen.getByText("Swahili approved").closest(".status-item");
    expect(within(row).getByText("Not yet")).toBeInTheDocument();
    expect(screen.getByText("Luganda approved")).toBeInTheDocument();
  });

  it("a published lesson links to the learner view", async () => {
    serve({
      "GET /api/v1/courses/c4/content": content,
      "GET /api/v1/lessons": lessons,
      "GET /api/v1/platform/lessons/review": queue,
    });
    renderPage(<LessonEditorPage currentPath="/pages/admin/lesson-editor.html" />, "/pages/admin/lesson-editor.html?course=c4&lesson=l2");
    expect(await screen.findByRole("link", { name: "Open it as a learner sees it" })).toHaveAttribute("href", "/pages/learner/lesson.html?id=l2");
    expect(screen.getByText("Yes")).toBeInTheDocument();
  });

  it("new lessons go into the chosen module", async () => {
    const fetchMock = serve({
      "GET /api/v1/courses/c4/content": content,
      "GET /api/v1/lessons": lessons,
      "GET /api/v1/platform/lessons/review": queue,
      "POST /api/v1/modules/m1/lessons": { lesson: { id: "l9" } },
    });
    renderPage(<LessonEditorPage currentPath="/pages/admin/lesson-editor.html" />, "/pages/admin/lesson-editor.html?course=c4");
    fireEvent.change(await screen.findByLabelText("Lesson title"), { target: { value: "Safe mobile money PINs" } });
    fireEvent.click(screen.getByRole("button", { name: "Create lesson" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([path, options]) => path === "/api/v1/modules/m1/lessons" && options?.method === "POST")).toBe(true));
  });
});
