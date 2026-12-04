export function createJobQueue({ db, pipeline, onFailure, logger = console }) {
  const pending = [];
  const scheduled = new Set();
  let processing = false;

  function runNext() {
    if (processing || pending.length === 0) {
      return;
    }

    processing = true;
    const lessonId = pending.shift();
    Promise.resolve()
      .then(() => pipeline.process(lessonId))
      .catch(async (error) => {
        logger.error(`Lesson processing failed for ${lessonId}: ${error.message}`);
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
        scheduled.delete(lessonId);
        processing = false;
        runNext();
      });
  }

  return {
    enqueue(lessonId) {
      if (scheduled.has(lessonId)) {
        return;
      }

      scheduled.add(lessonId);
      pending.push(lessonId);
      setImmediate(runNext);
    },
    async resumeQueued() {
      for (const lesson of await db.listQueuedLessons()) {
        this.enqueue(lesson.id);
      }
    },
  };
}
