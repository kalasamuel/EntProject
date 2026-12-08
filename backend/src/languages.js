import { SUNBIRD_TARGET_LANGUAGES } from "./providers/sunbird-translate.js";

// Website (profile) languages. Keep in step with react-app/src/i18n/languages.js
// and the users.locale check in migration 031.
export const UI_LOCALES = Object.freeze(["en", "lg", "sw", "nyn", "xog", "nyo"]);

// Languages a lesson is translated into, and every language lesson content can be in.
export const LESSON_TARGET_LANGUAGES = Object.freeze(Object.keys(SUNBIRD_TARGET_LANGUAGES));
export const LESSON_LANGUAGES = Object.freeze(["en", ...LESSON_TARGET_LANGUAGES]);

// Luganda and the languages lessons supported before migration 031 are approved
// by the shared translations review (luganda_approved_at). Every other target
// language needs its own row in lesson_language_approvals.
export const SHARED_REVIEW_LANGUAGES = Object.freeze(["lg", "ach", "teo", "nyn", "xog", "lgg"]);

export function isUiLocale(value) {
  return typeof value === "string" && UI_LOCALES.includes(value);
}

export function isLessonLanguage(value) {
  return typeof value === "string" && LESSON_LANGUAGES.includes(value);
}

// True for a language that is approved on its own, not by the translations review.
export function needsOwnApproval(language) {
  return isLessonLanguage(language)
    && language !== "en"
    && !SHARED_REVIEW_LANGUAGES.includes(language);
}

// The languages in lesson content that each need their own approval.
export function languagesNeedingOwnApproval(content) {
  if (!content || typeof content !== "object") return [];
  return Object.keys(content).filter(needsOwnApproval);
}
