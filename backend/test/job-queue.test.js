import assert from "node:assert/strict";
import test from "node:test";
import { createJobQueue } from "../src/job-queue.js";

test("processes queued lessons serially", async () => {
  let running = 0;
  let maximumRunning = 0;
  const completed = [];
  const queue = createJobQueue({
    db: { listQueuedLessons: () => [] },
    pipeline: {
      async process(id) {
        running += 1;
        maximumRunning = Math.max(maximumRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        completed.push(id);
        running -= 1;
      },
    },
    logger: { error: assert.fail },
  });

  queue.enqueue("first");
  queue.enqueue("second");
  queue.enqueue("third");
  await new Promise((resolve) => setTimeout(resolve, 80));

  assert.equal(maximumRunning, 1);
  assert.deepEqual(completed, ["first", "second", "third"]);
});
