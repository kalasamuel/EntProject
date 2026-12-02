import assert from "node:assert/strict";
import test from "node:test";
import {
  lessonTextValues,
  translateLessonContent,
  validateLessonContent,
} from "../src/lesson-content.js";
import { toWebVtt } from "../src/subtitles.js";

const lesson = {
  title: "Digital safety",
  objectives: ["Recognize suspicious links."],
  sections: [{ heading: "Check the sender", content: "Review the sender address." }],
  keyPoints: ["Do not share passwords."],
  quiz: [{
    question: "What should you do with a suspicious link?",
    options: ["Open it", "Verify it first"],
    correctAnswerIndex: 1,
    explanation: "Verify unexpected links before opening them.",
  }],
};

test("validates generated lesson structure and quiz answer bounds", () => {
  assert.equal(validateLessonContent(lesson), null);
  assert.match(
    validateLessonContent({
      ...lesson,
      quiz: [{ ...lesson.quiz[0], correctAnswerIndex: 3 }],
    }),
    /valid answer index/,
  );
});

test("translates content text without changing quiz answer indices", () => {
  const values = lessonTextValues(lesson);
  const translated = translateLessonContent(lesson, values.map((value) => `lg:${value}`));

  assert.equal(translated.title, "lg:Digital safety");
  assert.equal(translated.sections[0].heading, "lg:Check the sender");
  assert.equal(translated.quiz[0].correctAnswerIndex, 1);
  assert.equal(translated.quiz[0].options[1], "lg:Verify it first");
});

test("builds timestamped WebVTT subtitles", () => {
  assert.equal(
    toWebVtt([{ start: 1.25, end: 2.5, text: "Hello learners." }]),
    "WEBVTT\n\n1\n00:00:01.250 --> 00:00:02.500\nHello learners.\n",
  );
  assert.throws(() => toWebVtt([{ start: 2, end: 1, text: "Invalid" }]), /invalid subtitle segment/);
});
