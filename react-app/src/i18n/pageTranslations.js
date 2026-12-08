import { phraseBook } from "./phraseBook.js";

// Each route gets its own editable dictionary. Add full-message wording to the
// route object when a phrase needs a different meaning in that page's context.

export const translationRoutes = [
  "/", "/index.html",
  "/pages/public/courses.html", "/pages/public/course-detail.html",
  "/pages/public/organisations.html", "/pages/public/about.html",
  "/pages/public/contact.html", "/pages/auth/login.html",
  "/pages/auth/register.html", "/pages/auth/forgot-password.html",
  "/pages/auth/reset-password.html", "/pages/auth/verify-email.html",
  "/pages/learner/dashboard.html", "/pages/learner/my-learning.html",
  "/pages/learner/lesson.html", "/pages/learner/assessment.html",
  "/pages/learner/progress.html", "/pages/learner/certificates.html",
  "/pages/learner/profile.html", "/pages/instructor/dashboard.html",
  "/pages/instructor/classes.html", "/pages/instructor/class-detail.html",
  "/pages/instructor/learner-detail.html", "/pages/instructor/reports.html",
  "/pages/organisation/dashboard.html", "/pages/organisation/programmes.html",
  "/pages/organisation/cohort-detail.html", "/pages/organisation/learners.html",
  "/pages/organisation/reports.html", "/pages/organisation/certificates.html",
  "/pages/organisation/settings.html", "/pages/admin/dashboard.html",
  "/pages/admin/organisations.html", "/pages/admin/users.html",
  "/pages/admin/content-library.html", "/pages/admin/lesson-editor.html",
  "/pages/admin/translations.html", "/pages/admin/certificates.html",
];

// Luganda page dictionaries.
export const pageTranslations = Object.fromEntries(
  translationRoutes.map((route) => [route, { ...phraseBook }]),
);

// Other languages: every route gets the language's whole phrase book. The
// home page extras live in the same phrase book file.
export function buildPageTranslations(book) {
  return Object.fromEntries(translationRoutes.map((route) => [route, book]));
}

Object.assign(pageTranslations["/"], {
    "Learn practical digital skills through short, engaging lessons in Luganda and English. Build confidence with technology, wherever you are.":
      "Yiga obukugu bwa tekinologiya obukozesebwa mu bulamu obwa bulijjo, ng’oyita mu misomo emimpi era egyesigika mu Luganda n’Olungereza. Weeyongere okwesiga ng’okozesa tekinologiya, buli w’obeera.",
    "Learn in English or Luganda": "Yiga mu Lungereza oba Luganda",
    "A simple path from curiosity to confidence":
      "Olugendo olutandikira ku kwagala okumanya ne lukutuusa ku kwesiga.",
    "Understand the concept.": "Tegeera endowooza.",
    "Use the skill.": "Kozesa kye wayize.",
    "Bring practical digital skills to your learners.":
      "Yamba abayizi bo okuyiga obukugu bwa tekinologiya bwe banaakozesa mu bulamu obwa bulijjo.",
});
Object.assign(pageTranslations["/index.html"], pageTranslations["/"]);
