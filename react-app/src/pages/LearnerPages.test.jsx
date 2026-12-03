import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { LessonPage, MyLearningPage } from "./LearnerPages.jsx";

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

describe("learner published lessons", () => {
  it("lists published instructor lessons on My Learning", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      lessons: [{
        id: "lesson-1",
        title: "Staying safe online",
        description: "Learn to spot suspicious links.",
      }],
    })));

    render(
      <LanguageProvider>
        <MemoryRouter>
          <MyLearningPage currentPath="/pages/learner/my-learning.html" />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Staying safe online" }))
      .toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open lesson" }))
      .toHaveAttribute("href", "/pages/learner/lesson.html?id=lesson-1");
  });

  it("loads the selected lesson and switches its language", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      lesson: {
        id: "lesson-2",
        title: "Safe browsing",
        description: "A practical lesson.",
        videoUrl: "/api/learner/lessons/lesson-2/video",
        content: {
          en: {
            title: "Safe browsing",
            objectives: ["Identify risky links."],
            sections: [{
              heading: "Check the link",
              content: "Inspect it before opening.",
              startTime: 5,
              endTime: 12,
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
              startTime: 5,
              endTime: 12,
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
      },
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/pages/learner/lesson.html?id=lesson-2"]}>
          <LessonPage currentPath="/pages/learner/lesson.html" />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(await screen.findByRole("heading", { name: "Safe browsing" }))
      .toBeInTheDocument();
    const video = screen.getByLabelText("Safe browsing video");
    Object.defineProperty(video, "readyState", { configurable: true, value: 1 });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      writable: true,
      value: 0,
    });
    fireEvent.click(screen.getByRole("button", { name: /Check the link/ }));
    expect(video.currentTime).toBe(5);

    fireEvent.click(screen.getByRole("checkbox", { name: "Nothing" }));
    expect(screen.getByText("Not quite. Try another option.")).toBeInTheDocument();
    expect(screen.getByText(/Score: 0 \/ 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "The link" }));
    expect(screen.getByText(/Correct answer: The link/)).toBeInTheDocument();
    expect(screen.getByText(/Score: 1 \/ 1/)).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Lesson language" }), {
      target: { value: "lg" },
    });
    expect(screen.getByRole("heading", { name: "Okwekuuma ku mutimbagano" }))
      .toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/learner/lessons/lesson-2", { credentials: "include" });
  });
});
