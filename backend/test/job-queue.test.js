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
  await new Promise(setImmediate);

  assert.equal(maximumRunning, 1);
  assert.deepEqual(completed, ["first", "second", "third"]);
  const metrics = queue.metrics();
  assert.equal(metrics.pendingCount, 0);
  assert.equal(metrics.activeCount, 0);
  assert.equal(metrics.completedCount, 3);
  assert.equal(metrics.failedCount, 0);
});

test("keeps background failures measurable without logging their messages", async () => {
  let logged;
  const queue = createJobQueue({
    db: { listQueuedLessons: () => [] },
    pipeline: {
      async process() {
        throw Object.assign(new Error("provider response contains private transcript text"), { code: "PROVIDER_FAILED" });
      },
    },
    logger: { error(...args) { logged = args; } },
  });

  queue.enqueue("lesson-1");
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.ok(logged);
  assert.equal(JSON.stringify(logged).includes("private transcript text"), false);
  assert.equal(queue.metrics().failedCount, 1);
  assert.equal(queue.metrics().pendingCount, 0);
  assert.equal(queue.metrics().activeCount, 0);
});

test("does not enqueue jobs while production media processing is disabled", async () => {
  let listed = false;
  const queue = createJobQueue({
    enabled: false,
    db: { async listQueuedLessons() { listed = true; return []; } },
    pipeline: { async process() { assert.fail("disabled queue must not process jobs"); } },
  });

  assert.throws(() => queue.enqueue("lesson-1"), { code: "MEDIA_PROCESSING_DISABLED" });
  assert.deepEqual(await queue.resumeQueued(), { enabled: false, queued: 0 });
  assert.equal(listed, false);
  assert.equal(queue.metrics().enabled, false);
});
