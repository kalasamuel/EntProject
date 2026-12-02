import assert from "node:assert/strict";
import test from "node:test";
import { createJobQueue } from "../src/job-queue.js";

test("processes queued lessons serially", async () => {
  let running = 0;
  let maximumRunning = 0;
  const completed = [];
  let resolveAll;
  const allCompleted = new Promise((resolve) => {
    resolveAll = resolve;
  });
  const queue = createJobQueue({
    db: { listQueuedLessons: () => [] },
    pipeline: {
      async process(id) {
        running += 1;
        maximumRunning = Math.max(maximumRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        completed.push(id);
        running -= 1;
        if (completed.length === 3) {
          resolveAll();
        }
      },
    },
    logger: { error: assert.fail },
  });

  queue.enqueue("first");
  queue.enqueue("second");
  queue.enqueue("third");
  await Promise.race([
    allCompleted,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("Timed out waiting for queued lessons.")), 2000);
    }),
  ]);

  assert.equal(maximumRunning, 1);
  assert.deepEqual(completed, ["first", "second", "third"]);
});
