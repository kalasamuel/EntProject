import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import InstructorLessonWorkflow from "./InstructorLessonWorkflow.jsx";
import "@testing-library/jest-dom/vitest";

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

const MODULES = [
  { id: "module-1", title: "Lessons", courseTitle: "Class lessons", organisationId: "org-1" },
  { id: "module-2", title: "Week 1", courseTitle: "Digital skills", organisationId: "org-1" },
];

// Answers each "METHOD path" with its queued responses in order; the last one
// repeats. Module requests get the module list unless a test overrides them.
function routedFetch(routes) {
  const queues = { "GET /api/instructor/modules": [jsonResponse({ modules: MODULES })], ...routes };
  const calls = [];
  const fetchMock = vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    calls.push([path, options]);
    const queue = queues[key];
    if (!queue) throw new Error(`Unexpected request ${key}`);
    return queue.length > 1 ? queue.shift() : queue[0];
  });
  fetchMock.callsTo = (key) => calls.filter(([path, options]) => `${options.method || "GET"} ${path}` === key);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("instructor video lesson workflow", () => {
  it("uploads a video and refreshes the processing list", async () => {
    const fetchMock = routedFetch({
      "GET /api/instructor/lessons": [
        jsonResponse({ lessons: [] }),
        jsonResponse({
          lessons: [{
            id: "lesson-1",
            title: "Online safety",
            status: "queued",
            created_at: "2026-12-02T10:00:00.000Z",
          }],
        }),
      ],
      "POST /api/instructor/lessons": [jsonResponse({
        lesson: { id: "lesson-1", title: "Online safety", status: "queued" },
      }, 202)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    await screen.findByText("No uploaded lessons yet. Add a video above to get started.");
    fireEvent.change(screen.getByLabelText("Lesson title"), {
      target: { value: "Online safety" },
    });
    const moduleSelect = screen.getByLabelText("Module");
    expect(moduleSelect).toBeRequired();
    expect(await screen.findByRole("option", { name: "Digital skills: Week 1" })).toBeInTheDocument();
    fireEvent.change(moduleSelect, { target: { value: "module-2" } });
    const fileInput = screen.getByLabelText("English video");
    const file = new window.File(["video"], "safety.mp4", { type: "video/mp4" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    fireEvent.change(fileInput);
    expect(fileInput.files[0].name).toBe("safety.mp4");
    fireEvent.click(screen.getByLabelText("Acholi"));
    fireEvent.submit(screen.getByRole("button", { name: "Upload and create lesson" }).closest("form"));

    expect(await screen.findByText('"Online safety" was uploaded and is being processed.'))
      .toHaveAttribute("role", "status");
    expect(await screen.findByRole("progressbar", { name: "Queued progress" })).toBeInTheDocument();

    const [uploadCall] = fetchMock.callsTo("POST /api/instructor/lessons");
    expect(uploadCall[1].body).toBeInstanceOf(FormData);
    expect(uploadCall[1].body.get("title")).toBe("Online safety");
    expect(uploadCall[1].body.get("moduleId")).toBe("module-2");
    expect(uploadCall[1].body.getAll("targetLanguages")).toEqual(["lg", "ach"]);
    await waitFor(() => expect(fetchMock.callsTo("GET /api/instructor/lessons")).toHaveLength(2));
  });

  it("previews Luganda lesson content and leaves publishing to the organisation", async () => {
    const lesson = {
      id: "lesson-2",
      title: "Safe browsing",
      status: "published",
      created_at: "2026-12-02T10:00:00.000Z",
      content: {
        en: {
          title: "Safe browsing",
          objectives: ["Identify risky links."],
          sections: [{
            heading: "Check the link",
            content: "Inspect it before opening.",
            startTime: 0,
            endTime: 2,
          }],
          keyPoints: ["Pause before you click."],
          quiz: [{
            question: "What should you check?",
            options: ["The link", "Nothing"],
            correctAnswerIndex: 0,
            explanation: "Check unexpected links.",
          }],
        },
        lg: {
          title: "Okwekuuma ku mutimbagano",
          objectives: ["Manya enyunzi ez'obulabe."],
          sections: [{
            heading: "Kebera enyunzi",
            content: "Gikebere nga tonnagiggulawo.",
            startTime: 0,
            endTime: 2,
          }],
          keyPoints: ["Sooka olowooze nga tonnanyiga."],
          quiz: [{
            question: "Kiki ky'olina okukebera?",
            options: ["Enyunzi", "Tewali"],
            correctAnswerIndex: 0,
            explanation: "Kebera enyunzi eziteeberezebwa.",
          }],
        },
      },
    };
    lesson.review = { status: "approved", live: true, englishApproved: true, lugandaApproved: true, changesRequested: null };
    vi.stubGlobal("fetch", routedFetch({ "GET /api/instructor/lessons": [jsonResponse({ lessons: [lesson] })] }));
    render(<InstructorLessonWorkflow />);

    await screen.findByText("Safe browsing");
    fireEvent.click(screen.getByRole("button", { name: "View lesson" }));
    fireEvent.change(screen.getByLabelText("Preview language"), {
      target: { value: "lg" },
    });
    expect(screen.getByRole("heading", { name: "Okwekuuma ku mutimbagano" }))
      .toBeInTheDocument();

    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /publish/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for review" })).not.toBeInTheDocument();
  });

  it("shows measured Whisper progress while a lesson is transcribing", async () => {
    vi.stubGlobal("fetch", routedFetch({
      "GET /api/instructor/lessons": [jsonResponse({
        lessons: [{
          id: "lesson-3",
          title: "Video in progress",
          status: "transcribing",
          progress: 37,
          progress_message: "Transcribing audio: 0:37 of 1:40",
        }],
      })],
    }));
    render(<InstructorLessonWorkflow />);

    const progress = await screen.findByRole("progressbar", {
      name: "Transcribing video progress",
    });
    expect(progress).toHaveAttribute("aria-valuenow", "37");
    expect(screen.getByText("Transcribing audio: 0:37 of 1:40")).toBeInTheDocument();
  });

  it("explains that retrying lesson generation reuses earlier stages", async () => {
    const fetchMock = routedFetch({
      "GET /api/instructor/lessons": [
        jsonResponse({
          lessons: [{
            id: "lesson-4",
            title: "Retry lesson",
            status: "failed",
            failed_stage: "generating",
            error: "Gemini is temporarily busy.",
            transcript: { en: [{ start: 0, end: 2, text: "Saved transcript." }] },
          }],
        }),
        jsonResponse({
          lessons: [{
            id: "lesson-4",
            title: "Retry lesson",
            status: "queued",
            failed_stage: "generating",
          }],
        }),
      ],
      "POST /api/instructor/lessons/lesson-4/retry": [jsonResponse({
        lesson: { id: "lesson-4", status: "queued", failed_stage: "generating" },
      }, 202)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    await screen.findByText("Failed during lesson generation. Completed earlier stages are saved for retry.");
    fireEvent.click(screen.getByRole("button", { name: "Retry lesson generation" }));

    expect(await screen.findByText(
      "Retrying lesson generation; completed earlier stages will be reused.",
    )).toHaveAttribute("role", "status");
    expect(fetchMock.callsTo("POST /api/instructor/lessons/lesson-4/retry")).toHaveLength(1);
    expect(await screen.findByRole("progressbar", { name: "Queued progress" }))
      .toBeInTheDocument();
  });

  it("regenerates section timestamps from a published lesson's saved transcript", async () => {
    const lesson = {
      id: "legacy-lesson",
      title: "Safe browsing",
      status: "published",
      transcript: { en: [{ start: 0, end: 5, text: "Check links." }] },
      content: {
        en: {
          title: "Safe browsing",
          objectives: ["Identify risky links."],
          sections: [{ heading: "Check links", content: "Inspect before opening." }],
          keyPoints: ["Pause before you click."],
          quiz: [],
        },
      },
    };
    const fetchMock = routedFetch({
      "GET /api/instructor/lessons": [
        jsonResponse({ lessons: [lesson] }),
        jsonResponse({ lessons: [{ ...lesson, status: "queued" }] }),
      ],
      "POST /api/instructor/lessons/legacy-lesson/regenerate": [jsonResponse({
        lesson: { ...lesson, status: "queued" },
      }, 202)],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    fireEvent.click(await screen.findByRole("button", { name: "Regenerate lesson with section times" }));
    expect(await screen.findByText(
      "Regenerating timed sections from the saved transcript; the video will not be transcribed again.",
    )).toHaveAttribute("role", "status");
    expect(fetchMock.callsTo("POST /api/instructor/lessons/legacy-lesson/regenerate")).toHaveLength(1);
  });

  it("edits the generated lesson and submits it for review", async () => {
    const language = (prefix) => ({
      title: `${prefix}Safe browsing`,
      objectives: [`${prefix}Identify risky links.`],
      sections: [{ heading: `${prefix}Check the link`, content: `${prefix}Inspect it.`, startTime: 0, endTime: 2 }],
      keyPoints: [`${prefix}Pause before you click.`],
      quiz: [{ question: `${prefix}What should you check?`, options: [`${prefix}The link`, `${prefix}Nothing`], correctAnswerIndex: 0, explanation: "" }],
    });
    const lesson = {
      id: "lesson-3",
      title: "Safe browsing",
      status: "processing_complete",
      content: { en: language(""), lg: language("lg:") },
      review: { status: "draft", live: false, englishApproved: false, lugandaApproved: false, changesRequested: null },
    };
    const waiting = { ...lesson, review: { ...lesson.review, status: "pending_educational_review" } };
    const fetchMock = routedFetch({
      "GET /api/instructor/lessons": [
        jsonResponse({ lessons: [lesson] }),
        jsonResponse({ lessons: [lesson] }),
        jsonResponse({ lessons: [waiting] }),
      ],
      "PATCH /api/instructor/lessons/lesson-3": [jsonResponse({ lesson })],
      "POST /api/instructor/lessons/lesson-3/submit": [jsonResponse({ lesson: waiting })],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow classes={[{ id: "class-1", title: "Group A" }]} />);

    expect(await screen.findByText(/The AI draft is ready/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit lesson" }));
    fireEvent.change(screen.getByLabelText("Heading", { selector: "#section-heading-en-0" }), {
      target: { value: "Look before you click" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Changes saved. Submit the lesson for review when it is ready.")).toBeInTheDocument();
    const [patchCall] = fetchMock.callsTo("PATCH /api/instructor/lessons/lesson-3");
    const saved = JSON.parse(patchCall[1].body);
    expect(saved.content.en.sections[0].heading).toBe("Look before you click");
    expect(saved.content.lg.sections[0].heading).toBe("lg:Check the link");
    expect(saved.content.en.quiz).toHaveLength(2);
    expect(saved.content.lg.quiz).toHaveLength(2);

    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /publish/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    expect(await screen.findByText(/was sent for review/)).toBeInTheDocument();
    expect(await screen.findByText("Waiting for review")).toBeInTheDocument();
    expect(fetchMock.callsTo("POST /api/instructor/lessons/lesson-3/submit")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Submit for review" })).not.toBeInTheDocument();
  });

  it("retries each untranslated section heading and content independently", async () => {
    const language = {
      title: "Safe browsing",
      objectives: ["Identify risky links."],
      sections: [{
        heading: "Check the link",
        content: "Inspect it before opening.",
        startTime: 0,
        endTime: 2,
      }],
      keyPoints: ["Pause before you click."],
      quiz: [{
        question: "What should you check?",
        options: ["The link", "Nothing"],
        correctAnswerIndex: 0,
        explanation: "Check unexpected links.",
      }],
    };
    const lesson = {
      id: "lesson-translation",
      title: "Safe browsing",
      status: "processing_complete",
      target_languages: ["ach"],
      content: { en: language, ach: language },
    };
    const fetchMock = routedFetch({
      "GET /api/instructor/lessons": [jsonResponse({ lessons: [lesson] })],
      "POST /api/instructor/lessons/lesson-translation/translate-field": [
        jsonResponse({ error: "The translation rate limit was reached. Retry this field later." }, 429),
        jsonResponse({ translation: "Acholi heading" }),
        jsonResponse({ translation: "Acholi section content" }),
      ],
      "PATCH /api/instructor/lessons/lesson-translation": [jsonResponse({ lesson })],
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    fireEvent.click(await screen.findByRole("button", { name: "Edit lesson" }));
    fireEvent.click(screen.getByRole("tab", { name: "Acholi" }));

    fireEvent.click(screen.getByRole("button", {
      name: "Retry translation for section 1 heading to Acholi",
    }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The translation rate limit was reached. Retry this field later.",
    );
    fireEvent.click(screen.getByRole("button", {
      name: "Retry translation for section 1 heading to Acholi",
    }));
    await waitFor(() => expect(
      screen.getByLabelText("Heading", { selector: "#section-heading-ach-0" }),
    ).toHaveValue("Acholi heading"));
    fireEvent.click(screen.getByRole("button", {
      name: "Retry translation for section 1 content to Acholi",
    }));
    await waitFor(() => expect(
      screen.getByLabelText("Content", { selector: "#section-content-ach-0" }),
    ).toHaveValue("Acholi section content"));

    const translationCalls = fetchMock.callsTo(
      "POST /api/instructor/lessons/lesson-translation/translate-field",
    );
    expect(translationCalls).toHaveLength(3);
    expect(translationCalls.map(([, options]) => JSON.parse(options.body))).toEqual([
      { language: "ach", sectionIndex: 0, field: "heading" },
      { language: "ach", sectionIndex: 0, field: "heading" },
      { language: "ach", sectionIndex: 0, field: "content" },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Changes saved. Submit the lesson for review when it is ready.");
    const [saveCall] = fetchMock.callsTo("PATCH /api/instructor/lessons/lesson-translation");
    const saved = JSON.parse(saveCall[1].body);
    expect(saved.content.ach.sections[0]).toMatchObject({
      heading: "Acholi heading",
      content: "Acholi section content",
    });
  });

  it("shows the reviewer's comment when changes are requested", async () => {
    vi.stubGlobal("fetch", routedFetch({
      "GET /api/instructor/lessons": [jsonResponse({
        lessons: [{
          id: "lesson-5",
          title: "Strong passwords",
          status: "processing_complete",
          content: { en: {
            title: "Strong passwords",
            objectives: [],
            sections: [],
            keyPoints: [],
            quiz: [],
          } },
          review: { status: "changes_requested", live: false, englishApproved: true, lugandaApproved: false, changesRequested: "Use simpler Luganda words." },
        }],
      })],
    }));
    render(<InstructorLessonWorkflow />);

    expect(await screen.findByText("Changes requested")).toBeInTheDocument();
    expect(screen.getByText(/Use simpler Luganda words\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit for review" })).toBeInTheDocument();
  });
});
