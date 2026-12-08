import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LessonReview from "./LessonReview.jsx";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import "@testing-library/jest-dom/vitest";

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

const language = (prefix) => ({
  title: `${prefix}Safe browsing`,
  objectives: [`${prefix}Identify risky links.`],
  sections: [{ heading: `${prefix}Check the link`, content: `${prefix}Inspect it.` }],
  keyPoints: [],
  quiz: [{ question: `${prefix}What should you check?`, options: [`${prefix}The link`, `${prefix}Nothing`], correctAnswerIndex: 0 }],
});

function waitingLesson(review = {}) {
  return {
    id: "lesson-1",
    title: "Safe browsing",
    instructorName: "Grace",
    content: { en: language(""), lg: language("lg:"), ach: language("ach:") },
    review: { status: "pending_educational_review", englishApproved: false, lugandaApproved: false, ...review },
  };
}

// Answers each "METHOD path" with its queued responses in order; the last repeats.
function routedFetch(routes) {
  const calls = [];
  const fetchMock = vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    calls.push([key, options]);
    const queue = routes[key];
    if (!queue) throw new Error(`Unexpected request ${key}`);
    return queue.length > 1 ? queue.shift() : queue[0];
  });
  fetchMock.callsTo = (key) => calls.filter(([callKey]) => callKey === key);
  return fetchMock;
}

const QUEUE = "GET /api/v1/organisations/org-1/lessons/review";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("organisation lesson review", () => {
  it("shows both languages and approves English", async () => {
    const fetchMock = routedFetch({
      [QUEUE]: [
        jsonResponse({ waiting: [waitingLesson()], published: [] }),
        jsonResponse({ waiting: [waitingLesson({ englishApproved: true })], published: [] }),
      ],
      "POST /api/v1/lessons/lesson-1/reviews": [jsonResponse({ review: {} }, 201)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LanguageProvider><LessonReview organisationId="org-1" /></LanguageProvider>);

    expect(await screen.findByText("From Grace")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read lesson" }));
    expect(screen.getByRole("heading", { name: "English: Safe browsing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Luganda: lg:Safe browsing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Acholi: ach:Safe browsing" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Approve English" }));
    expect(await screen.findByText('The English version of "Safe browsing" is approved.')).toBeInTheDocument();
    const [[, options]] = fetchMock.callsTo("POST /api/v1/lessons/lesson-1/reviews");
    expect(JSON.parse(options.body)).toMatchObject({ reviewType: "educational", decision: "approved" });
    expect(await screen.findByRole("button", { name: "English approved" })).toBeDisabled();
    expect(screen.getByText("English approved, translations waiting")).toBeInTheDocument();
  });

  it("needs a comment before sending a lesson back", async () => {
    const fetchMock = routedFetch({
      [QUEUE]: [
        jsonResponse({ waiting: [waitingLesson({ englishApproved: true })], published: [] }),
        jsonResponse({ waiting: [], published: [] }),
      ],
      "POST /api/v1/lessons/lesson-1/reviews": [jsonResponse({ review: {} }, 201)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LanguageProvider><LessonReview organisationId="org-1" /></LanguageProvider>);

    fireEvent.click(await screen.findByRole("button", { name: "Read lesson" }));
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Write a comment");
    expect(fetchMock.callsTo("POST /api/v1/lessons/lesson-1/reviews")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/Comment for the instructor/), {
      target: { value: "Use simpler Luganda words." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
    expect(await screen.findByText('"Safe browsing" was sent back to the instructor.')).toBeInTheDocument();
    const [[, options]] = fetchMock.callsTo("POST /api/v1/lessons/lesson-1/reviews");
    expect(JSON.parse(options.body)).toEqual({
      reviewType: "language",
      decision: "changes_requested",
      comments: "Use simpler Luganda words.",
    });
    expect(await screen.findByText("No lessons are waiting for review.")).toBeInTheDocument();
  });

  it("publishes approved lessons and unpublishes published ones", async () => {
    const published = { id: "lesson-2", title: "Strong passwords", instructorName: "Grace" };
    const fetchMock = routedFetch({
      [QUEUE]: [
        jsonResponse({ waiting: [waitingLesson({ status: "approved", englishApproved: true, lugandaApproved: true })], published: [published] }),
        jsonResponse({ waiting: [], published: [published] }),
      ],
      "POST /api/v1/lessons/lesson-1/publish": [jsonResponse({ status: "published" })],
      "POST /api/v1/lessons/lesson-2/unpublish": [jsonResponse({ status: "unpublished" })],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LanguageProvider><LessonReview organisationId="org-1" /></LanguageProvider>);

    fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/"Safe browsing" is published/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unpublish Strong passwords" }));
    expect(await screen.findByText(/"Strong passwords" is unpublished/)).toBeInTheDocument();
    expect(fetchMock.callsTo("POST /api/v1/lessons/lesson-1/publish")).toHaveLength(1);
    expect(fetchMock.callsTo("POST /api/v1/lessons/lesson-2/unpublish")).toHaveLength(1);
  });

  it("approves each new lesson language on its own before publishing", async () => {
    const lesson = (languageApprovals) => ({
      ...waitingLesson({ status: "approved", englishApproved: true, lugandaApproved: true, languageApprovals }),
      content: { en: language(""), lg: language("lg:"), sw: language("sw:"), nyo: language("nyo:") },
    });
    const fetchMock = routedFetch({
      [QUEUE]: [
        jsonResponse({ waiting: [lesson({ sw: false, nyo: true })], published: [] }),
        jsonResponse({ waiting: [lesson({ sw: true, nyo: true })], published: [] }),
      ],
      "POST /api/v1/lessons/lesson-1/languages/sw/approval": [jsonResponse({ approval: {} }, 201)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LanguageProvider><LessonReview organisationId="org-1" /></LanguageProvider>);

    expect(await screen.findByText("English and translations approved, waiting for Swahili")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read lesson" }));
    expect(screen.getByRole("heading", { name: "Swahili: sw:Safe browsing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Translations approved" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Runyoro approved" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Approve Swahili" }));
    expect(await screen.findByText('The Swahili version of "Safe browsing" is approved.')).toBeInTheDocument();
    expect(fetchMock.callsTo("POST /api/v1/lessons/lesson-1/languages/sw/approval")).toHaveLength(1);
    expect(await screen.findByRole("button", { name: "Publish" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Swahili approved" })).toBeDisabled();
  });

  it("stays hidden from people who cannot manage the organisation", async () => {
    vi.stubGlobal("fetch", routedFetch({ [QUEUE]: [jsonResponse({ error: "Organisation admin access is required." }, 403)] }));
    const { container } = render(<LanguageProvider><LessonReview organisationId="org-1" /></LanguageProvider>);
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe("platform lesson review", () => {
  it("loads the platform queue and shows each lesson's course and module", async () => {
    const fetchMock = routedFetch({
      "GET /api/v1/platform/lessons/review": [jsonResponse({
        waiting: [{ ...waitingLesson(), instructorName: null, courseTitle: "Digital Safety", moduleTitle: "Protect your accounts" }],
        published: [],
      })],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<LanguageProvider><LessonReview endpoint="/api/v1/platform/lessons/review" intro="Platform lessons wait here." /></LanguageProvider>);

    expect(await screen.findByText("Digital Safety, Protect your accounts")).toBeInTheDocument();
    expect(screen.getByText("Platform lessons wait here.")).toBeInTheDocument();
    expect(screen.queryByText(/^From /)).not.toBeInTheDocument();
    expect(fetchMock.callsTo(QUEUE)).toHaveLength(0);
  });
});
