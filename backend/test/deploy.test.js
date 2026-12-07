import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createBrevoDelivery, createEmailDelivery } from "../src/email.js";
import { createStaticSite } from "../src/static-site.js";
import { createMember, signIn, testOnBackends } from "./helpers/backend.js";

// Postgres rejects queries given parameters they do not use, so these lists
// are checked for each role on both databases.
testOnBackends("admin lists work for every role", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend();
  for (const role of ["platform_admin", "organisation_admin", "instructor"]) {
    const session = await signIn(baseUrl, (await createMember(pool, { role })).email);
    for (const pathname of ["/api/v1/courses/manage", "/api/v1/practical-submissions?status=submitted", "/api/v1/practical-submissions?status=reviewed"]) {
      const response = await fetch(`${baseUrl}${pathname}`, { headers: session.headers });
      assert.equal(response.status, 200, `${role} ${pathname}`);
    }
  }
});

test("brevo mode sends through the HTTP API and needs a key and sender", async () => {
  assert.throws(() => createEmailDelivery({ nodeEnv: "production", emailDeliveryMode: "brevo" }), /BREVO_API_KEY/);
  assert.throws(
    () => createEmailDelivery({ nodeEnv: "production", emailDeliveryMode: "brevo", brevoApiKey: "k", emailFrom: "no-reply@localhost" }),
    /valid production EMAIL_FROM/,
  );
  const calls = [];
  const delivery = createBrevoDelivery(
    { brevoApiKey: "test-key", emailFrom: "team@example.org" },
    async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 201 };
    },
  );
  assert.deepEqual(await delivery.send({ to: "learner@example.org", subject: "Hi", text: "Body" }), { accepted: true, mode: "brevo" });
  assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(calls[0].options.headers["api-key"], "test-key");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    sender: { email: "team@example.org", name: "EdTech" },
    to: [{ email: "learner@example.org" }],
    subject: "Hi",
    textContent: "Body",
  });
  const failing = createBrevoDelivery({ brevoApiKey: "k", emailFrom: "team@example.org" }, async () => ({ ok: false, status: 401 }));
  await assert.rejects(failing.send({ to: "a@example.org", subject: "s", text: "t" }), /status 401/);
});

test("the static site serves pages and files and leaves the API alone", async (t) => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-dist-"));
  fs.writeFileSync(path.join(dist, "index.html"), "<html>app</html>");
  fs.mkdirSync(path.join(dist, "assets"));
  fs.writeFileSync(path.join(dist, "assets", "app.js"), "console.log(1)");
  const site = express();
  site.use(createStaticSite(dist));
  site.get("/api/v1/ping", (_request, response) => response.json({ ok: true }));
  const server = site.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(`${base}/pages/learner/dashboard.html`);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "<html>app</html>");
  assert.match(page.headers.get("content-security-policy"), /style-src 'self' 'unsafe-inline'/);
  assert.equal((await fetch(`${base}/assets/app.js`)).status, 200);
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
  assert.deepEqual(await (await fetch(`${base}/api/v1/ping`)).json(), { ok: true });
  assert.throws(() => createStaticSite(path.join(dist, "nowhere")), /no index.html/);
});
