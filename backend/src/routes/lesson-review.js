import { canManageOrganisation, createSessionGuard, handleRouteError, httpError, isPlatformAdmin } from "./access.js";

const WAITING = ["pending_educational_review", "pending_language_review", "approved"];

export function isWaitingForReview(lesson) {
  return Boolean(lesson.review && !lesson.review.live && WAITING.includes(lesson.review.status));
}

// Review queues for organisation admins and platform admins. Approving,
// requesting changes and publishing go through the /api/v1/lessons/:id/reviews,
// publish and unpublish endpoints.
export function registerLessonReviewRoutes(app, { db, auth }) {
  const requireSession = createSessionGuard(auth);

  // Lessons waiting for review, with both languages, and the published ones.
  async function reviewQueue(lessons) {
    const creatorIds = [...new Set(lessons.map((lesson) => lesson.created_by).filter(Boolean))];
    const names = new Map();
    if (creatorIds.length) {
      const users = await db.pool.query(
        `SELECT id, display_name, email FROM users WHERE id IN (${creatorIds.map((_id, index) => `$${index + 1}`).join(",")})`,
        creatorIds,
      );
      for (const user of users.rows) names.set(user.id, user.display_name || user.email);
    }
    const summary = (lesson) => ({
      id: lesson.id,
      title: lesson.title,
      description: lesson.description,
      status: lesson.status,
      courseTitle: lesson.course_title || null,
      moduleTitle: lesson.module_title || null,
      instructorName: names.get(lesson.created_by) || null,
      review: lesson.review,
      hasUnpublishedChanges: lesson.has_unpublished_changes,
      updatedAt: lesson.updated_at,
    });

    const waiting = [];
    for (const lesson of lessons) {
      if (!isWaitingForReview(lesson)) continue;
      const full = await db.getLesson(lesson.id);
      waiting.push({ ...summary(lesson), content: full?.content || null });
    }
    const published = lessons.filter((lesson) => lesson.status === "published").map(summary);
    return { waiting, published };
  }

  app.get("/api/v1/organisations/:id/lessons/review", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const organisationId = request.params.id;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation admin access is required.", "FORBIDDEN");
      }
      response.json(await reviewQueue(await db.listLessons({ organisationIds: [organisationId] })));
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  // The platform courses' review queue, for platform admins.
  app.get("/api/v1/platform/lessons/review", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      if (!isPlatformAdmin(session)) {
        throw httpError(403, "Platform admin access is required.", "FORBIDDEN");
      }
      response.json(await reviewQueue(await db.listLessons({ platformOnly: true })));
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
