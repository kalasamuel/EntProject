import assert from "node:assert/strict";
import test from "node:test";
import {
  lessonTextValues,
  validateBilingualContent,
  translateLessonContent,
  validateLessonContent,
} from "../src/lesson-content.js";
import { toWebVtt } from "../src/subtitles.js";

const lesson = {
  title: "Digital safety",
  objectives: ["Recognize suspicious links."],
  sections: [{
    heading: "Check the sender",
    content: "Review the sender address.",
    startTime: 4.5,
    endTime: 12,
  }],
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
  assert.equal(translated.sections[0].startTime, 4.5);
  assert.equal(translated.sections[0].endTime, 12);
  assert.equal(translated.quiz[0].correctAnswerIndex, 1);
  assert.equal(translated.quiz[0].options[1], "lg:Verify it first");
});

test("rejects missing or out-of-order section timestamps", () => {
  assert.match(
    validateLessonContent({
      ...lesson,
      sections: [{ heading: "Untimed", content: "No video timing." }],
    }),
    /timestamps/,
  );
  assert.match(
    validateLessonContent({
      ...lesson,
      sections: [
        { ...lesson.sections[0], startTime: 4, endTime: 12 },
        { ...lesson.sections[0], startTime: 11, endTime: 15 },
      ],
    }),
    /chronological/,
  );
  assert.match(
    validateLessonContent(lesson, [{ start: 13, end: 15, text: "Later speech." }]),
    /transcript timeline/,
  );
});

test("builds timestamped WebVTT subtitles", () => {
  assert.equal(
    toWebVtt([{ start: 1.25, end: 2.5, text: "Hello learners." }]),
    "WEBVTT\n\n1\n00:00:01.250 --> 00:00:02.500\nHello learners.\n",
  );
  assert.throws(() => toWebVtt([{ start: 2, end: 1, text: "Invalid" }]), /invalid subtitle segment/);
});

test("text lessons may leave out section times, but only when times are not required", () => {
  const { startTime: _start, endTime: _end, ...untimed } = lesson.sections[0];
  const text = { ...lesson, sections: [untimed, { ...untimed, heading: "Report it" }] };
  assert.match(validateLessonContent(text), /timestamps/);
  assert.equal(validateLessonContent(text, undefined, { requireTimes: false }), null);
  const halfTimed = { ...text, sections: [{ ...untimed, startTime: 3 }] };
  assert.match(validateLessonContent(halfTimed, undefined, { requireTimes: false }), /timestamps/);
  const bilingual = { en: text, lg: { ...text, title: "Obukuumi" } };
  assert.equal(validateBilingualContent(bilingual, { requireTimes: false }), undefined);
  assert.match(validateBilingualContent(bilingual), /timestamps/);
});
