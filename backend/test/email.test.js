import assert from "node:assert/strict";
import test from "node:test";
import { createEmailDelivery } from "../src/email.js";

test("local email simulation is development-only and never logs message contents", async () => {
  const messages = [];
  const email = createEmailDelivery({
    nodeEnv: "development",
    emailDeliveryMode: "local",
  }, {
    logger: { info: (message) => messages.push(message) },
  });

  const result = await email.send({
    to: "learner@example.test",
    subject: "Reset your password",
    text: "Sensitive reset token: local-only-secret",
  });

  assert.equal(result.mode, "local");
  assert.equal(messages.length, 1);
  assert.equal(messages[0], "[local-email] simulated delivery");
  assert.doesNotMatch(messages[0], /learner@example\.test/);
  assert.doesNotMatch(messages[0], /local-only-secret/);
  assert.throws(
    () => createEmailDelivery({ nodeEnv: "production", emailDeliveryMode: "local" }),
    /disabled in production/,
  );
});

test("SMTP mode requires provider configuration and invalid modes are rejected", () => {
  assert.throws(
    () => createEmailDelivery({ nodeEnv: "production", emailDeliveryMode: "smtp" }),
    /SMTP_EMAIL_HOST/,
  );
  assert.throws(
    () => createEmailDelivery({ nodeEnv: "development", emailDeliveryMode: "console" }),
    /EMAIL_DELIVERY_MODE/,
  );
});
