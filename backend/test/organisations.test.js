import assert from "node:assert/strict";
import crypto from "node:crypto";
import { cookieHeader, createMember, testOnBackends } from "./helpers/backend.js";

function signupBody(overrides = {}) {
  return {
    organisationName: "Kampala Digital Skills",
    organisationType: "training_centre",
    name: "Grace Admin",
    email: `admin-${crypto.randomUUID()}@example.test`,
    password: "CorrectHorseBattery!",
    planId: "free",
    termsAccepted: true,
    privacyAccepted: true,
    ...overrides,
  };
}

async function registerOrganisation(baseUrl, body) {
  const response = await fetch(`${baseUrl}/api/v1/auth/register-organisation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const cookies = cookieHeader(response);
  const csrf = cookies.match(/edtech_csrf=([^;]+)/)?.[1] || "";
  return {
    response,
    payload: await response.json(),
    headers: { Cookie: cookies, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
  };
}

testOnBackends("organisations sign up with a plan and become its administrator", async (_t, { startBackend }) => {
  const { baseUrl } = await startBackend();

  const plansResponse = await fetch(`${baseUrl}/api/v1/plans`);
  const { plans } = await plansResponse.json();
  assert.deepEqual(plans.map((plan) => plan.id), ["free", "small", "medium", "large"]);
  assert.equal(plans[0].limits.instructors, 2);
  assert.deepEqual(
    plans.map((plan) => [plan.name, plan.priceLabel, plan.annualPriceUgx, plan.limits.learners]),
    [
      ["Free trial", "Free", null, 30],
      ["Small", "UGX 1,000,000 a year", 1000000, 100],
      ["Medium", "UGX 2,500,000 a year", 2500000, 300],
      ["Large", "UGX 5,000,000 a year", 5000000, null],
    ],
  );

  const badPlan = await registerOrganisation(baseUrl, signupBody({ planId: "gold" }));
  assert.equal(badPlan.response.status, 400);
  const retiredPlan = await registerOrganisation(baseUrl, signupBody({ planId: "standard" }));
  assert.equal(retiredPlan.response.status, 400);

  const body = signupBody();
  const signup = await registerOrganisation(baseUrl, body);
  assert.equal(signup.response.status, 201);
  assert.equal(signup.payload.organisation.name, "Kampala Digital Skills");
  assert.match(signup.payload.organisation.slug, /^kampala-digital-skills-[0-9a-f]{6}$/);
  assert.deepEqual(signup.payload.subscription, { planId: "free", status: "active" });
  assert.deepEqual(signup.payload.memberships.map((membership) => membership.role), ["organisation_admin"]);

  const organisationId = signup.payload.organisation.id;
  const subscription = await fetch(`${baseUrl}/api/v1/organisations/${organisationId}/subscription`, {
    headers: signup.headers,
  });
  assert.equal(subscription.status, 200);
  const subscriptionPayload = await subscription.json();
  assert.equal(subscriptionPayload.subscription.plan.id, "free");
  assert.deepEqual(subscriptionPayload.usage, { instructors: 0, learners: 0, classes: 0 });

  const duplicate = await registerOrganisation(baseUrl, signupBody({ email: body.email }));
  assert.equal(duplicate.response.status, 409);

  const weakPassword = await registerOrganisation(baseUrl, signupBody({ password: "short" }));
  assert.equal(weakPassword.response.status, 400);
});

testOnBackends("plan changes are refused when current usage exceeds the new limits", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend();
  const signup = await registerOrganisation(baseUrl, signupBody({ planId: "small" }));
  const organisationId = signup.payload.organisation.id;
  for (let index = 0; index < 3; index += 1) {
    await createMember(pool, { role: "instructor", organisationId });
  }

  const downgrade = await fetch(`${baseUrl}/api/v1/organisations/${organisationId}/subscription`, {
    method: "PUT",
    headers: signup.headers,
    body: JSON.stringify({ planId: "free" }),
  });
  assert.equal(downgrade.status, 409);
  assert.equal((await downgrade.json()).code, "PLAN_LIMIT_EXCEEDED");

  const upgrade = await fetch(`${baseUrl}/api/v1/organisations/${organisationId}/subscription`, {
    method: "PUT",
    headers: signup.headers,
    body: JSON.stringify({ planId: "large" }),
  });
  assert.equal(upgrade.status, 200);
  const payload = await upgrade.json();
  assert.equal(payload.subscription.plan.id, "large");
  assert.equal(payload.usage.instructors, 3);

  const outsider = await createMember(pool, { role: "organisation_admin" });
  const outsiderLogin = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: outsider.email, password: "CorrectHorseBattery!" }),
  });
  const forbidden = await fetch(`${baseUrl}/api/v1/organisations/${organisationId}/subscription`, {
    headers: { Cookie: cookieHeader(outsiderLogin) },
  });
  assert.equal(forbidden.status, 403);
});

testOnBackends("the current session lists the user's organisations", async (_t, { startBackend }) => {
  const { baseUrl } = await startBackend();
  assert.equal((await fetch(`${baseUrl}/api/v1/auth/session`)).status, 401);
  const signup = await registerOrganisation(baseUrl, signupBody({ organisationName: "Gulu Learning Hub" }));
  const session = await (await fetch(`${baseUrl}/api/v1/auth/session`, { headers: signup.headers })).json();
  assert.equal(session.user.name, "Grace Admin");
  assert.deepEqual(session.memberships, [{
    organisationId: signup.payload.organisation.id,
    organisationName: "Gulu Learning Hub",
    role: "organisation_admin",
  }]);
});
