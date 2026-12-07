export function createJobQueue({ db, pipeline, onFailure, logger = console, enabled = true }) {
  const pending = [];
  const scheduled = new Set();
  let processing = false;
  let completedCount = 0;
  let failedCount = 0;
  let totalProcessingDurationMs = 0;
  let lastFailureAt = null;

  function runNext() {
    if (processing || pending.length === 0) {
      return;
    }

    processing = true;
    const lessonId = pending.shift();
    const startedAt = Date.now();
    logger.info?.("lesson_job_started", { lessonId });
    Promise.resolve()
      .then(() => pipeline.process(lessonId))
      .then(() => {
        completedCount += 1;
        logger.info?.("lesson_job_completed", {
          lessonId,
          durationMs: Date.now() - startedAt,
        });
      })
      .catch(async (error) => {
        failedCount += 1;
        lastFailureAt = new Date().toISOString();
        const code = typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
          ? error.code
          : "LESSON_PROCESSING_FAILED";
        logger.error("lesson_job_failed", {
          lessonId,
          code,
          durationMs: Date.now() - startedAt,
        });
        if (onFailure) {
          try {
            await onFailure(lessonId, error);
          } catch (notificationError) {
            logger.error("Lesson failure notification could not be persisted.", {
              lessonId,
              code: notificationError.code || "NOTIFICATION_FAILED",
            });
          }
        }
      })
      .finally(() => {
        totalProcessingDurationMs += Date.now() - startedAt;
        scheduled.delete(lessonId);
        processing = false;
        runNext();
      });
  }

  return {
    enqueue(lessonId) {
      if (!enabled) {
        throw Object.assign(new Error("Lesson media processing is disabled."), {
          code: "MEDIA_PROCESSING_DISABLED",
        });
      }
      if (scheduled.has(lessonId)) {
        return;
      }

      scheduled.add(lessonId);
      pending.push(lessonId);
      logger.info?.("lesson_job_queued", { lessonId, pendingCount: pending.length });
      setImmediate(runNext);
    },
    async resumeQueued() {
      if (!enabled) return { enabled: false, queued: 0 };
      let queued = 0;
      for (const lesson of await db.listQueuedLessons()) {
        this.enqueue(lesson.id);
        queued += 1;
      }
      return { enabled: true, queued };
    },
    metrics() {
      const finishedCount = completedCount + failedCount;
      return {
        enabled,
        pendingCount: pending.length,
        activeCount: Number(processing),
        completedCount,
        failedCount,
        averageProcessingDurationMs: finishedCount
          ? Math.round(totalProcessingDurationMs / finishedCount)
          : 0,
        lastFailureAt,
      };
    },
  };
}
