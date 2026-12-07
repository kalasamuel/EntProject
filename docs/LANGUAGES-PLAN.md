# Plan: more languages (Swahili, Runyankole/Rukiga, Lusoga, Runyoro)

Written against `main` at `7dadf7b`.

## How translation works today

The platform translates two separate things, and the new languages need both.

### 1. The website itself (menus, buttons, page text)

Only English and Luganda exist, and Luganda is hard-coded in many places.

- `react-app/src/i18n/phraseBook.js` holds one flat English → Luganda map
  (about 836 entries).
- `react-app/src/i18n/pageTranslations.js` copies that map for every route,
  then adds per-page wording on top.
- `react-app/src/i18n/translations.js` walks the React tree and replaces
  text, placeholders, `aria-label`, `title`, `alt` and some component props.
  Every branch checks `language === "Luganda"`.
- `react-app/src/context/LanguageContext.jsx` only knows "English" and
  "Luganda". It saves the choice in `localStorage` and sets `<html lang>` to
  `en` or `lg`.
- `react-app/src/components/LanguageToggle.jsx` is a two-way toggle, not a
  picker.
- The profile and registration language selects offer only English and
  Luganda (`LearnerPages.jsx`, `AuthPages.jsx`). Organisation settings offer
  only "English and Luganda" as the default.
- In the backend, `users.locale` is limited to `('en','lg')`. That limit is
  in the migration check constraint and in `app.js` around line 665.
- Marketing copy in `PublicPages.jsx`, `AuthPages.jsx` and `AdminPages.jsx`
  says "English and Luganda" in many places.

### 2. Lesson content (machine translated, then reviewed)

This part already handles more languages, but only partly.

- `backend/src/providers/sunbird-translate.js` maps app codes to Sunbird
  codes for `lg, ach, teo, nyn, xog, lgg`. Luganda goes through Gemini or
  Google, and every other language through Sunbird
  (`translation-router.js`). Anything other than Luganda needs
  `SUNBIRD_API_KEY`.
- `react-app/src/lib/lesson-languages.js` lists the same codes for the
  instructor's language picker (`InstructorLessonWorkflow.jsx`).
- Quiz questions already accept these codes (migration
  `026_lesson_quiz_languages.sql`).
- **Gaps:**
  - Lesson translation drafts, editorial reviews, course languages and the
    translation endpoints still only accept `en` and `lg`. See migrations
    `001`, `015` and `016`, and `app.js` around lines 2055, 2147, 2506, 2597
    and 2669.
  - Language review is a single `luganda_approved_at` /
    `luganda_reviewer_id` pair on `lesson_versions`, so there is no approval
    per language. `translationsApproved` is just an alias for it.

### What changed on main (merged today, 7 Dec)

- **PR #5:** the Render and Neon deployment (`feature/render-deploy`) was
  merged.
- **`e974adf`:** Luganda wording fixes in `pageTranslations.js` and
  `translations.js`.
- **`11d9bf5`:** more lesson sections are sent to Sunbird for translation
  (`pipeline.js`, `lesson-store.js`).
- **`a2f5d00`:** a failed translation can be retried. `LessonContentEditor`
  got a retry button and `app.js` got the endpoint for it.
- **`b4ac55d`:** instructors now review their course before it is
  published (`InstructorLessonWorkflow.jsx`, `lesson-publishing.test.js`).
- **`4427aec`:** new project workflow tests, and visual baselines for
  desktop, tablet and mobile in `docs/visual-baselines/`.
- **Not on main yet:** the `react-app/.npmrc` fix for the Render build is
  only on `feature/render-deploy` (commit `9a95402`). Without it, Render
  builds from `main` fail with `vite: not found`.

## Language codes

| Language   | App code | Sunbird code | In lessons today? |
|------------|----------|--------------|-------------------|
| Swahili    | `sw`     | `swa`        | No                |
| Runyankole | `nyn`    | `nyn`        | Yes               |
| Rukiga     | `cgg`    | `cgg`        | No                |
| Lusoga     | `xog`    | `xog`        | Yes               |
| Runyoro    | `nyo`    | `nyo`        | No                |

Sunbird's translate docs list all five. Check each one with a real API call
before turning it on, because support can depend on the Sunbird model in
use.

Runyankole and Rukiga are close but separate. Keep two codes, and show them
together as "Runyankole/Rukiga" only in the website language picker if
we want one choice there.

## Rule: Luganda stays as it is

Luganda already works well. No step in this plan rewords, moves or retranslates
it.

- `phraseBook.js` and `pageTranslations.js` keep their Luganda text unchanged.
- `luganda_approved_at` and Luganda review keep working.
- Existing `lg` data is not migrated.
- New languages are added next to Luganda, never by replacing its code.
- Every change below must pass the existing Luganda tests and all-route checks
  unchanged before it merges.

## Phase 0: make the website language-agnostic (do this first)

This phase adds no new language yet. It only removes the English/Luganda
assumption, so each new language becomes a data change.

1. **Language registry:** add one list in `react-app/src/i18n/languages.js`
   with code, English name, own name, `<html lang>` value and whether it is
   enabled. Use it in `LanguageContext`, the toggle, the profile and
   registration selects, and organisation settings.
2. **One phrase book per language:** leave `phraseBook.js` (Luganda) where
   and as it is. Add a separate file for each new language
   (`phrasebooks/sw.js`, `phrasebooks/nyn.js` and so on).
   - Change `pageTranslations` and `translations.js` to look up the active
     language instead of checking `language === "Luganda"`.
   - A missing key falls back to English, so a half-done language still
     works.
   - Load language files only when chosen, so the app doesn't download
     every language.
3. **Language picker:** replace the two-way toggle with a dropdown that
   lists the enabled languages in their own names ("Kiswahili", "Lusoga" and
   so on).
4. **Backend locale:** add a migration that widens `users.locale` to the
   registry codes, and validate against one shared list instead of
   `["en","lg"]`.
5. **Marketing copy:** make "English and Luganda" read from the list of
   enabled languages, or reword it to "English and local languages".
6. **Translation coverage check:** add a test or script that lists English
   keys missing from each language file. Run it in CI as a report, not a
   failure, until a language is finished.

## Phase 0b: lesson content for any language

1. Add one shared list of lesson languages for the backend and frontend, and
   check the translation endpoints, course languages and editorial review
   endpoints against it. This replaces the `["en","lg"]` checks listed
   above.
2. Add a migration that widens the `language` check constraints on lesson
   translations, editorial reviews and `courses.languages`. It must be done
   for both Postgres and the SQLite migrations.
3. **Approval per language:** add a `lesson_language_approvals`
   (`lesson_version_id`, `language`, `reviewer_id`, `approved_at`) table.
   - Use it for the new languages only. Luganda keeps using
     `luganda_approved_at` exactly as today.
   - Publishing then requires approval for each target language the
     instructor chose.
   - Update `LessonReview.jsx` and the admin review page to show one row per
     language.
4. Add `sw`, `cgg` and `nyo` to `SUNBIRD_TARGET_LANGUAGES` and
   `LESSON_LANGUAGES`, and add the new codes to quiz migration 026's
   constraint.

## Rollout order

Do one language at a time. Each needs the same steps:

1. Turn on Sunbird lesson translation for it and translate the Digital Safety
   demo course.
2. Translate the website phrase book. Machine-translate a first draft from
   the Luganda keys' English source, then have a native speaker review all of
   it.
3. Have a native speaker review a full lesson and assessment.
4. Turn the language on in the registry, and add screenshots and an
   all-routes check like the Luganda ones in `PHASE-11-VERIFICATION.md`.

| Order | Language                | Why this position                                                  |
|-------|-------------------------|--------------------------------------------------------------------|
| 1     | Swahili                 | Official language, best machine translation quality, widest reach. |
| 2     | Runyankole and Rukiga   | Large speaker base in the west and south-west. One reviewer can often cover both. |
| 3     | Lusoga                  | Lesson translation already wired up, so only the website is left.   |
| 4     | Runyoro                 | Weakest machine translation of the four, so it needs the most review. |

## Risks and open questions

- **Review capacity:** machine translation for these languages needs
  correction, so plan for a native-speaker reviewer for each language.
  Lesson and assessment text matters most.
- **Swahili code:** the app uses `sw` and Sunbird uses `swa`. The mapping
  lives in `SUNBIRD_TARGET_LANGUAGES`. Don't send the app code to Sunbird.
- **Sunbird cost and rate limits:** the provider waits 10 seconds between
  requests. More languages per lesson makes translation take proportionally
  longer.
- **Gemini and Google** are used only for Luganda. Decide whether Swahili
  should go through Google, which supports it well, or Sunbird.
- **Existing data:** Luganda approvals and `lg` content are left untouched.
