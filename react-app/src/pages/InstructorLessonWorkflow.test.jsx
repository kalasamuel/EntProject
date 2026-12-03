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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("instructor video lesson workflow", () => {
  it("uploads a video and refreshes the processing list", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ lessons: [] }))
      .mockResolvedValueOnce(jsonResponse({
        lesson: { id: "lesson-1", title: "Online safety", status: "queued" },
      }, 202))
      .mockResolvedValueOnce(jsonResponse({
        lessons: [{
          id: "lesson-1",
          title: "Online safety",
          status: "published",
          created_at: "2026-12-02T10:00:00.000Z",
        }],
      }));
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    await screen.findByText("No uploaded lessons yet. Add a video above to get started.");
    fireEvent.change(screen.getByLabelText("Lesson title"), {
      target: { value: "Online safety" },
    });
    const fileInput = screen.getByLabelText("English video");
    const file = new window.File(["video"], "safety.mp4", { type: "video/mp4" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    fireEvent.change(fileInput);
    expect(fileInput.files[0].name).toBe("safety.mp4");
    fireEvent.submit(screen.getByRole("button", { name: "Upload and create lesson" }).closest("form"));

    expect(await screen.findByText('"Online safety" was uploaded and is being processed.'))
      .toHaveAttribute("role", "status");
    expect(await screen.findByText("Published")).toBeInTheDocument();

    const uploadCall = fetchMock.mock.calls[1];
    expect(uploadCall[0]).toBe("/api/instructor/lessons");
    expect(uploadCall[1].method).toBe("POST");
    expect(uploadCall[1].body).toBeInstanceOf(FormData);
    expect(uploadCall[1].body.get("title")).toBe("Online safety");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("previews Luganda lesson content and allows unpublishing", async () => {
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
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ lessons: [lesson] }))
      .mockResolvedValueOnce(jsonResponse({ lesson: { ...lesson, status: "unpublished" } }))
      .mockResolvedValueOnce(jsonResponse({
        lessons: [{ ...lesson, status: "unpublished" }],
      }));
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    await screen.findByText("Safe browsing");
    fireEvent.click(screen.getByRole("button", { name: "View lesson" }));
    fireEvent.change(screen.getByLabelText("Preview language"), {
      target: { value: "lg" },
    });
    expect(screen.getByRole("heading", { name: "Okwekuuma ku mutimbagano" }))
      .toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Unpublish" }));
    expect(await screen.findByText("Unpublished")).toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/instructor/lessons/lesson-2/unpublish");
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  });

  it("shows measured Whisper progress while a lesson is transcribing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      lessons: [{
        id: "lesson-3",
        title: "Video in progress",
        status: "transcribing",
        progress: 37,
        progress_message: "Transcribing audio: 0:37 of 1:40",
      }],
    })));
    render(<InstructorLessonWorkflow />);

    const progress = await screen.findByRole("progressbar", {
      name: "Transcribing video progress",
    });
    expect(progress).toHaveAttribute("aria-valuenow", "37");
    expect(screen.getByText("Transcribing audio: 0:37 of 1:40")).toBeInTheDocument();
  });

  it("explains that retrying lesson generation reuses earlier stages", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        lessons: [{
          id: "lesson-4",
          title: "Retry lesson",
          status: "failed",
          failed_stage: "generating",
          error: "Gemini is temporarily busy.",
          transcript: { en: [{ start: 0, end: 2, text: "Saved transcript." }] },
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        lesson: { id: "lesson-4", status: "queued", failed_stage: "generating" },
      }, 202))
      .mockResolvedValueOnce(jsonResponse({
        lessons: [{
          id: "lesson-4",
          title: "Retry lesson",
          status: "queued",
          failed_stage: "generating",
        }],
      }));
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    await screen.findByText("Failed during lesson generation. Completed earlier stages are saved for retry.");
    fireEvent.click(screen.getByRole("button", { name: "Retry lesson generation" }));

    expect(await screen.findByText(
      "Retrying lesson generation; completed earlier stages will be reused.",
    )).toHaveAttribute("role", "status");
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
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
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ lessons: [lesson] }))
      .mockResolvedValueOnce(jsonResponse({
        lesson: { ...lesson, status: "queued" },
      }, 202))
      .mockResolvedValueOnce(jsonResponse({
        lessons: [{ ...lesson, status: "queued" }],
      }));
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow />);

    fireEvent.click(await screen.findByRole("button", { name: "Regenerate lesson with section times" }));
    expect(await screen.findByText(
      "Regenerating timed sections from the saved transcript; the video will not be transcribed again.",
    )).toHaveAttribute("role", "status");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/instructor/lessons/legacy-lesson/regenerate");
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  });

  it("edits the generated lesson and publishes the saved changes", async () => {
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
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ lessons: [lesson] }))
      .mockResolvedValueOnce(jsonResponse({ lesson }))
      .mockResolvedValueOnce(jsonResponse({ lessons: [lesson] }))
      .mockResolvedValueOnce(jsonResponse({ lesson: { ...lesson, status: "published" } }))
      .mockResolvedValueOnce(jsonResponse({ lessons: [{ ...lesson, status: "published" }] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<InstructorLessonWorkflow classes={[{ id: "class-1", title: "Group A" }]} />);

    expect(await screen.findByText(/The AI draft is ready/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit lesson" }));
    fireEvent.change(screen.getByLabelText("Heading", { selector: "#section-heading-en-0" }), {
      target: { value: "Look before you click" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    const saved = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(saved.content.en.sections[0].heading).toBe("Look before you click");
    expect(saved.content.lg.sections[0].heading).toBe("lg:Check the link");
    expect(saved.content.en.quiz).toHaveLength(2);
    expect(saved.content.lg.quiz).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/Lesson published/)).toBeInTheDocument();
    expect(fetchMock.mock.calls[3][0]).toBe("/api/instructor/lessons/lesson-3/publish");
  });
});
