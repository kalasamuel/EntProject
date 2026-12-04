import assert from "node:assert/strict";
import crypto from "node:crypto";
import { cookieHeader, createMember, signIn, TEST_PASSWORD, testOnBackends } from "./helpers/backend.js";

function emailRecorder({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    async send(message) {
      if (fail) throw Object.assign(new Error("SMTP down"), { code: "ECONNREFUSED" });
      sent.push(message);
      return { accepted: true, mode: "test" };
    },
  };
}

function tokenFrom(url) {
  return new URLSearchParams(new URL(url).hash.slice(1)).get("invite");
}

async function adminWithPlan(pool, planId = "free") {
  const admin = await createMember(pool, { role: "organisation_admin" });
  await pool.query(
    "INSERT INTO organisation_subscriptions (organisation_id, plan_id, status) VALUES ($1, $2, 'active')",
    [admin.organisationId, planId],
  );
  return admin;
}

function post(baseUrl, path, headers, body) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

testOnBackends("administrators invite instructors within their plan and can revoke invitations", async (_t, { pool, startBackend }) => {
  const email = emailRecorder();
  const { baseUrl } = await startBackend(undefined, { email });
  const admin = await adminWithPlan(pool);
  const session = await signIn(baseUrl, admin.email);
  const path = `/api/v1/organisations/${admin.organisationId}/invitations`;

  const first = await post(baseUrl, path, session.headers, { emails: ["one@example.test, two@example.test"], role: "instructor" });
  assert.equal(first.status, 201);
  const { results } = await first.json();
  assert.deepEqual(results.map((result) => result.email), ["one@example.test", "two@example.test"]);
  assert.ok(results.every((result) => result.delivery.sent));
  assert.match(results[0].inviteUrl, /^http:\/\/127\.0\.0\.1:5173\/pages\/auth\/register\.html#invite=/);
  assert.equal(email.sent.length, 2);
  assert.ok(email.sent[0].text.includes(results[0].inviteUrl));

  const overLimit = await post(baseUrl, path, session.headers, { email: "three@example.test", role: "instructor" });
  assert.equal(overLimit.status, 400);
  assert.equal((await overLimit.json()).results[0].code, "PLAN_LIMIT_EXCEEDED");

  const reinvite = await post(baseUrl, path, session.headers, { email: "two@example.test", role: "instructor" });
  assert.equal(reinvite.status, 201, "re-sending to a pending invitee does not need a new seat");

  const revoke = await fetch(`${baseUrl}${path}/${results[0].invitation.id}`, { method: "DELETE", headers: session.headers });
  assert.equal(revoke.status, 200);
  assert.equal((await revoke.json()).invitation.status, "revoked");
  const revokedToken = tokenFrom(results[0].inviteUrl);
  assert.equal((await fetch(`${baseUrl}/api/v1/invitations/${revokedToken}`)).status, 404);

  const third = await post(baseUrl, path, session.headers, { email: "three@example.test", role: "instructor" });
  assert.equal(third.status, 201);

  const listed = await fetch(`${baseUrl}${path}?role=instructor`, { headers: session.headers });
  const statuses = Object.fromEntries((await listed.json()).invitations.map((item) => [item.email, item.status]));
  assert.deepEqual(statuses, { "one@example.test": "revoked", "two@example.test": "pending", "three@example.test": "pending" });

  const resend = await post(baseUrl, `${path}/${results[1].invitation.id}/resend`, session.headers, {});
  assert.equal(resend.status, 200);
  const resent = await resend.json();
  assert.notEqual(resent.inviteUrl, results[1].inviteUrl);

  const instructor = await createMember(pool, { role: "instructor", organisationId: admin.organisationId });
  const instructorSession = await signIn(baseUrl, instructor.email);
  const forbidden = await post(baseUrl, path, instructorSession.headers, { email: "x@example.test", role: "instructor" });
  assert.equal(forbidden.status, 403);
});

testOnBackends("new invitees create an account from the link and are signed in", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(undefined, { email: emailRecorder() });
  const admin = await adminWithPlan(pool, "standard");
  const session = await signIn(baseUrl, admin.email);
  const address = `teacher-${crypto.randomUUID()}@example.test`;
  const created = await post(baseUrl, "/api/v1/memberships", session.headers, {
    organisationId: admin.organisationId,
    email: address,
    role: "instructor",
  });
  assert.equal(created.status, 202);
  const token = tokenFrom((await created.json()).inviteUrl);

  const preview = await fetch(`${baseUrl}/api/v1/invitations/${token}`);
  const { invitation } = await preview.json();
  assert.equal(invitation.email, address);
  assert.equal(invitation.role, "instructor");
  assert.equal(invitation.accountExists, false);

  const bodyPreview = await post(baseUrl, "/api/v1/invitations/preview", {}, { token });
  assert.equal(bodyPreview.status, 200);
  assert.equal((await bodyPreview.json()).invitation.email, address);

  const missingTerms = await post(baseUrl, "/api/v1/memberships/invitations/accept", {}, {
    token, name: "New Teacher", password: TEST_PASSWORD,
  });
  assert.equal(missingTerms.status, 400);

  const accepted = await post(baseUrl, "/api/v1/memberships/invitations/accept", {}, {
    token, name: "New Teacher", password: TEST_PASSWORD, termsAccepted: true, privacyAccepted: true,
  });
  assert.equal(accepted.status, 201);
  const payload = await accepted.json();
  assert.equal(payload.user.email, address);
  assert.deepEqual(payload.memberships.map((membership) => membership.role), ["instructor"]);
  assert.match(cookieHeader(accepted), /edtech_session=/);

  const again = await post(baseUrl, "/api/v1/memberships/invitations/accept", {}, {
    token, name: "New Teacher", password: TEST_PASSWORD, termsAccepted: true, privacyAccepted: true,
  });
  assert.equal(again.status, 400);
});

testOnBackends("existing users must prove who they are before accepting", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(undefined, { email: emailRecorder() });
  const admin = await adminWithPlan(pool, "standard");
  const existing = await createMember(pool, { role: "learner" });
  const session = await signIn(baseUrl, admin.email);
  const created = await post(baseUrl, `/api/v1/organisations/${admin.organisationId}/invitations`, session.headers, {
    email: existing.email,
    role: "learner",
  });
  const token = tokenFrom((await created.json()).results[0].inviteUrl);
  assert.equal((await (await fetch(`${baseUrl}/api/v1/invitations/${token}`)).json()).invitation.accountExists, true);

  const anonymous = await post(baseUrl, "/api/v1/memberships/invitations/accept", {}, {
    token, name: "Hijacker", password: "", termsAccepted: true, privacyAccepted: true,
  });
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, "SIGN_IN_REQUIRED");

  const wrongPassword = await post(baseUrl, "/api/v1/memberships/invitations/accept", {}, { token, password: "WrongPassword123!" });
  assert.equal(wrongPassword.status, 401);

  const learnerSession = await signIn(baseUrl, existing.email);
  const accepted = await post(baseUrl, "/api/v1/memberships/invitations/accept", learnerSession.headers, { token });
  assert.equal(accepted.status, 201);
  const organisations = (await accepted.json()).memberships.map((membership) => membership.organisation_id);
  assert.ok(organisations.includes(admin.organisationId));
  assert.ok(organisations.includes(existing.organisationId));
});

testOnBackends("invitations still return a copyable link when email delivery fails", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(undefined, { email: emailRecorder({ fail: true }) });
  const admin = await adminWithPlan(pool);
  const session = await signIn(baseUrl, admin.email);
  const response = await post(baseUrl, `/api/v1/organisations/${admin.organisationId}/invitations`, session.headers, {
    email: "offline@example.test",
    role: "instructor",
  });
  assert.equal(response.status, 201);
  const [result] = (await response.json()).results;
  assert.equal(result.delivery.sent, false);
  assert.ok(tokenFrom(result.inviteUrl).length >= 32);
});
