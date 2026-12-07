import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { LearnerDetailPage, PracticalWorkPage } from "./InstructorPages.jsx";
import { AssessmentPage, ProgressPage } from "./LearnerPages.jsx";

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

afterEach(() => {
  vi.unstubAllGlobals();
});

const waiting = {
  id: "sub-1",
  status: "submitted",
  submittedAt: "2026-12-07T09:00:00Z",
  answer: { text: "I turned on two-step verification.", link: "https://example.org/steps" },
  learnerComment: "",
  learner: { id: "s1", name: "Amina", email: "amina@example.org" },
  assessment: { id: "a1", title: "Digital Safety check" },
  course: { id: "course-1", title: "Digital Safety" },
  question: { id: "q9", prompt: "Show how you protect one of your accounts." },
  review: null,
};

describe("practical work", () => {
  it("marks a waiting answer with a score, feedback and skills", async () => {
    let queue = [waiting];
    let marked;
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/practical-submissions?status=submitted": () => jsonResponse({ submissions: queue }),
      "GET /api/v1/competencies?courseId=course-1": jsonResponse({
        competencies: [{ id: "c1", code: "SAFE-01", title: "Protect accounts and devices" }],
      }),
      "PATCH /api/v1/practical-submissions/sub-1/review": (options) => {
        marked = JSON.parse(options.body);
        queue = [];
        return jsonResponse({ review: { id: "r1" } });
      },
    }));
    renderPage(<PracticalWorkPage currentPath="/pages/instructor/practical-work.html" />);

    const card = (await screen.findByRole("heading", { name: "Amina" })).closest("[data-practical-submission]");
    expect(within(card).getByText("I turned on two-step verification.")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Open their work" })).toHaveAttribute("href", "https://example.org/steps");
    fireEvent.click(within(card).getByRole("button", { name: "Mark this work" }));

    const form = await screen.findByRole("form", { name: "Mark the work of Amina" });
    fireEvent.change(within(form).getByLabelText("Score (out of 100)"), { target: { value: "85" } });
    fireEvent.change(within(form).getByLabelText("Feedback for the student"), { target: { value: "Clear steps." } });
    fireEvent.click(await within(form).findByLabelText("SAFE-01: Protect accounts and devices"));
    fireEvent.click(within(form).getByRole("button", { name: "Save mark" }));

    expect(await screen.findByText("Mark saved for Amina.")).toBeInTheDocument();
    expect(await screen.findByText("Nothing is waiting to be marked.")).toBeInTheDocument();
    expect(marked).toEqual({ score: 85, competenceOutcome: "achieved", comments: "Clear steps.", competencyIds: ["c1"] });
  });

  it("shows marked work with the mark and who gave it", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/practical-submissions?status=submitted": jsonResponse({ submissions: [] }),
      "GET /api/v1/practical-submissions?status=reviewed": jsonResponse({
        submissions: [{
          ...waiting,
          status: "reviewed",
          review: { score: 85, outcome: "achieved", comments: "Clear steps.", reviewedAt: "2026-12-07T10:00:00Z", reviewerName: "Peter" },
        }],
      }),
    }));
    renderPage(<PracticalWorkPage currentPath="/pages/instructor/practical-work.html" />);
    expect(await screen.findByText("Nothing is waiting to be marked.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Marked" }));
    expect(await screen.findByText(/Skill shown, 85%\. Marked by Peter/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark this work" })).toBeNull();
  });
});

describe("learner assessment", () => {
  it("lists assessments with their status", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/learner/assessments": jsonResponse({
        assessments: [
          { id: "a1", title: "Digital Safety check", courseTitle: "Digital Safety", passMark: 70, attempts: 1, passed: false, waitingForMarking: true, bestPercentage: 60 },
          { id: "a2", title: "Email basics check", courseTitle: "Email Basics", passMark: 70, attempts: 0, passed: false, waitingForMarking: false, bestPercentage: null },
        ],
      }),
    }));
    renderPage(<AssessmentPage currentPath="/pages/learner/assessment.html" />, "/pages/learner/assessment.html");
    expect(await screen.findByText("Waiting for your lecturer to mark your practical work")).toBeInTheDocument();
    const second = screen.getByRole("heading", { name: "Email basics check" }).closest("[data-assessment-card]");
    expect(within(second).getByRole("link", { name: "Start assessment" }))
      .toHaveAttribute("href", "/pages/learner/assessment.html?id=a2");
  });

  it("sends a practical answer before submitting the attempt", async () => {
    const sent = [];
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/assessments/a1": jsonResponse({
        assessment: { id: "a1", title: "Digital Safety check", passMark: 70 },
        questions: [
          { id: "q1", type: "single_choice", prompt: "Which password is strongest?", options: [{ id: "o1", text: "123456" }, { id: "o2", text: "blue mango river drum" }] },
          { id: "q9", type: "practical", prompt: "Show how you protect one of your accounts.", options: [] },
        ],
      }),
      "GET /api/v1/learner/assessments": jsonResponse({ assessments: [{ id: "a1", courseTitle: "Digital Safety" }] }),
      "POST /api/v1/assessments/a1/attempts": jsonResponse({ attemptId: "t1" }, 201),
      "POST /api/v1/attempts/t1/practical": (options) => {
        sent.push(["practical", JSON.parse(options.body)]);
        return jsonResponse({ submission: { id: "sub-1" } }, 201);
      },
      "POST /api/v1/attempts/t1/submit": (options) => {
        sent.push(["submit", JSON.parse(options.body)]);
        return jsonResponse({ percentage: 50, passed: false, waitingForMarking: true });
      },
    }));
    renderPage(<AssessmentPage currentPath="/pages/learner/assessment.html" />, "/pages/learner/assessment.html?id=a1");

    expect(await screen.findByRole("heading", { name: "Which password is strongest?" })).toBeInTheDocument();
    expect(screen.getByText("Digital Safety")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "blue mango river drum" }));
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));

    expect(await screen.findByRole("heading", { name: "Show how you protect one of your accounts." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByText("Write your answer or add a link to your work.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "I turned on two-step verification." } });
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));

    expect(await screen.findByText(/Your lecturer will mark your practical work/)).toBeInTheDocument();
    expect(sent).toEqual([
      ["practical", { submission: { questionId: "q9", text: "I turned on two-step verification.", link: "" } }],
      ["submit", { responses: [{ questionId: "q1", selectedOptionIds: ["o2"] }] }],
    ]);
  });
});

describe("skills", () => {
  const skill = {
    competencyId: "c1", code: "SAFE-01", title: "Protect accounts and devices", status: "demonstrated",
    level: 5, evidenceType: "practical", note: "", demonstratedAt: "2026-12-07T10:00:00Z", updatedAt: "2026-12-07T10:00:00Z",
  };

  it("shows a learner the skills their lecturers recorded", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/learner/dashboard": jsonResponse({ courses: [], lessonsCompleted: 0, assessmentResults: [], recentActivity: [] }),
      "GET /api/v1/learner/competencies/me": jsonResponse({ competencies: [skill] }),
    }));
    renderPage(<ProgressPage currentPath="/pages/learner/progress.html" />);
    const item = (await screen.findByText("SAFE-01: Protect accounts and devices")).closest("[data-skill]");
    expect(item).toHaveTextContent("Shown, level 5 of 5. Practical work, 07 Dec 2026.");
  });

  it("lets a lecturer record a skill they saw in class", async () => {
    let skills = [skill];
    let recorded;
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/classes/c1/students/s1": jsonResponse({
        class: { id: "c1", title: "Evening group", courseId: "course-1" },
        student: { id: "s1", name: "Amina", email: "amina@example.org" },
        lessons: [],
        averagePercentage: null,
        lessonsAttempted: 0,
      }),
      "GET /api/v1/learners/s1/competencies": () => jsonResponse({ competencies: skills }),
      "GET /api/v1/competencies?courseId=course-1": jsonResponse({
        competencies: [{ id: "c1", code: "SAFE-01", title: "Protect accounts and devices" }, { id: "c2", code: "EMAIL-01", title: "Send an email" }],
      }),
      "POST /api/v1/competencies/c2/learner/s1/evidence": (options) => {
        recorded = JSON.parse(options.body);
        skills = [...skills, { ...skill, competencyId: "c2", code: "EMAIL-01", title: "Send an email", status: "partially_demonstrated", level: 2, evidenceType: "observation", note: recorded.evidence.note }];
        return jsonResponse({ competency: {} }, 201);
      },
    }));
    renderPage(<LearnerDetailPage currentPath="/pages/instructor/learner-detail.html" />, "/pages/instructor/learner-detail.html?class=c1&student=s1");

    expect(await screen.findByText("SAFE-01: Protect accounts and devices", { selector: "strong" })).toBeInTheDocument();
    const form = screen.getByRole("form", { name: "Record a skill" });
    await within(form).findByRole("option", { name: "EMAIL-01: Send an email" });
    fireEvent.change(within(form).getByLabelText("Skill"), { target: { value: "c2" } });
    fireEvent.change(within(form).getByLabelText("Result"), { target: { value: "partially_demonstrated" } });
    fireEvent.change(within(form).getByLabelText("Level (0 to 5)"), { target: { value: "2" } });
    fireEvent.change(within(form).getByLabelText("What did they do?"), { target: { value: "Sent an email with an attachment." } });
    fireEvent.click(within(form).getByRole("button", { name: "Record skill" }));

    expect(await screen.findByText("Skill recorded.")).toBeInTheDocument();
    expect(await screen.findByText("Sent an email with an attachment.")).toBeInTheDocument();
    expect(recorded).toEqual({
      status: "partially_demonstrated", level: 2, evidenceType: "observation", evidence: { note: "Sent an email with an attachment." },
    });
  });
});
