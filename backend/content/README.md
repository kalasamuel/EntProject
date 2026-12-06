# Platform course content

These files hold the written lessons and assessments for the five platform
courses. Run `npm run seed:content` in `backend/` to add them to the database
in `DATABASE_URL`, or to the SQLite file in `DATA_DIR` when that is not set.

The seed only adds what is missing. A lesson is matched by its `key`, a module
by its title in the course, and an assessment by its title, so running it again
is safe and picks up new lessons. Changing a lesson that is already in the
database does not update it there; edit it in the app instead.

## What the seed creates

- Lessons are written lessons with no video. They arrive waiting for
  educational review and are not published.
- A platform admin reviews them on the admin Translations page: approve English,
  approve Luganda, then publish. Instructors can then add published lessons to
  their classes from the Platform library group in the class lesson picker.
- Each course gets one draft assessment with a 70% pass mark. Its questions and
  options are written `English / Luganda` in the same field.
- Lessons with a `competencies` list are linked to those competency codes.

## File layout

One file per course, named so they sort in course order:

```json
{
  "course": "Digital Safety",
  "modules": [
    {
      "title": "Protect your accounts",
      "lessons": [
        {
          "key": "safety.strong-passwords",
          "title": "Strong passwords and PINs",
          "description": "One sentence for lists and the review queue.",
          "competencies": ["SAFE-01"],
          "en": { "title": "", "objectives": [], "sections": [], "keyPoints": [], "quiz": [] },
          "lg": { "title": "", "objectives": [], "sections": [], "keyPoints": [], "quiz": [] }
        }
      ]
    }
  ],
  "assessment": { "title": "", "passMark": 70, "questions": [] }
}
```

`course` must match a platform course title. The `en` and `lg` parts use the
same lesson shape as the app: 1 to 5 objectives, 1 to 12 sections with a
`heading` and `content` and no times, 1 to 12 key points, and 1 to 10 quiz
questions with `options`, `correctAnswerIndex` and `explanation`. Both languages
need the same number of sections and questions, and each question needs the
same number of options and the same answer in both.

Assessment questions use the shape of `POST /api/v1/assessments`: `type`
(`single_choice`, `multiple_choice`, `true_false`, `ordering` or `practical`),
`prompt`, `explanation`, and `options` with `correct: true` on the right
answers, or a `rubric` for practical questions.

## Writing a lesson

Each lesson is a micro-lesson of 3 to 7 minutes with one main objective, in four
sections:

1. Introduction: why the skill matters.
2. Explanation: the idea or the steps.
3. Example: a short everyday Ugandan scenario.
4. Try it: a task the learner does now.

Key points sum up the lesson, and the quiz with its explanations gives the
feedback. Keep the names of buttons and menus in English in the Luganda text
(Settings, Save As, Wi-Fi) so learners can find them on screen.

## Review before publishing

The Luganda text is a first draft. A native Luganda speaker must review every
lesson before it is published, which is why the language review step exists.

`npm test` checks every file, so a broken lesson fails the tests before it
reaches the database.
