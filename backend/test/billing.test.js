import assert from "node:assert/strict";
import crypto from "node:crypto";
import { seedContent } from "../src/content-seed.js";
import { seedDemo } from "../src/demo-seed.js";
import { createPlans } from "../src/plans.js";
import { cookieHeader, createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";

const DAY = 24 * 60 * 60 * 1000;

async function registerOrganisation(baseUrl, planId) {
  const response = await fetch(`${baseUrl}/api/v1/auth/register-organisation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      organisationName: "Jinja Skills Hub",
      organisationType: "training_centre",
      name: "Ruth Admin",
      email: `admin-${crypto.randomUUID()}@example.test`,
      password: "CorrectHorseBattery!",
      planId,
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  const cookies = cookieHeader(response);
  const csrf = cookies.match(/edtech_csrf=([^;]+)/)?.[1] || "";
  const payload = await response.json();
  return {
    status: response.status,
    payload,
    organisationId: payload.organisation?.id,
    session: { headers: { Cookie: cookies, "X-CSRF-Token": csrf } },
  };
}

function call(baseUrl, session, method, pathname, body) {
  return fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(session?.headers || {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function addInstructors(pool, organisationId, count) {
  for (let index = 0; index < count; index++) {
    await createMember(pool, { role: "instructor", organisationId });
  }
}

testOnBackends("a paid plan waits for payment and uses the free limits until then", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(testConfig({ billingMode: "manual" }));
  const plans = createPlans(pool);

  const free = await registerOrganisation(baseUrl, "free");
  assert.deepEqual(free.payload.subscription, { planId: "free", status: "active" });

  const small = await registerOrganisation(baseUrl, "small");
  assert.equal(small.status, 201);
  assert.deepEqual(small.payload.subscription, { planId: "small", status: "pending_payment" });
  const waiting = await (await call(baseUrl, small.session, "GET", `/api/v1/organisations/${small.organisationId}/subscription`)).json();
  assert.deepEqual(
    { plan: waiting.subscription.plan.id, effective: waiting.subscription.effectivePlan.id, status: waiting.subscription.status },
    { plan: "small", effective: "free", status: "pending_payment" },
  );

  // The free plan allows two instructors while the Small plan is unpaid.
  await addInstructors(pool, small.organisationId, 2);
  await assert.rejects(
    plans.assertCapacity(small.organisationId, "instructors"),
    /Free trial plan allows 2 instructor seats\. Your Small plan starts once it is paid for\./,
  );

  // Only a platform admin records payments.
  const payment = { planId: "small", amountUgx: 1000000, method: "mobile_money", reference: "MM-1234" };
  assert.equal((await call(baseUrl, small.session, "POST", `/api/v1/admin/organisations/${small.organisationId}/payments`, payment)).status, 403);
  assert.equal((await call(baseUrl, small.session, "GET", "/api/v1/admin/subscriptions")).status, 403);
  const admin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  assert.equal((await call(baseUrl, admin, "POST", `/api/v1/admin/organisations/${small.organisationId}/payments`, { ...payment, method: "cheque" })).status, 400);
  assert.equal((await call(baseUrl, admin, "POST", `/api/v1/admin/organisations/${small.organisationId}/payments`, { ...payment, amountUgx: -5 })).status, 400);

  const paid = await call(baseUrl, admin, "POST", `/api/v1/admin/organisations/${small.organisationId}/payments`, payment);
  assert.equal(paid.status, 201);
  const active = (await paid.json()).subscription;
  assert.equal(active.status, "active");
  assert.equal(active.effectivePlan.id, "small");
  const yearAhead = new Date(active.currentPeriodEnd).getTime() - Date.now();
  assert.ok(yearAhead > 360 * DAY && yearAhead < 370 * DAY);
  await plans.assertCapacity(small.organisationId, "instructors");

  // Paying again for the same plan adds a year to the end date.
  const renewed = (await (await call(baseUrl, admin, "POST", `/api/v1/admin/organisations/${small.organisationId}/payments`, payment)).json()).subscription;
  const added = new Date(renewed.currentPeriodEnd).getTime() - new Date(active.currentPeriodEnd).getTime();
  assert.ok(added > 360 * DAY && added < 370 * DAY);

  // Asking for a bigger plan keeps the paid one until the new one is paid.
  const upgrade = await (await call(baseUrl, small.session, "PUT", `/api/v1/organisations/${small.organisationId}/subscription`, { planId: "medium" })).json();
  assert.deepEqual(
    { plan: upgrade.subscription.plan.id, status: upgrade.subscription.status, requested: upgrade.subscription.requestedPlan.id },
    { plan: "small", status: "active", requested: "medium" },
  );

  const listed = (await (await call(baseUrl, admin, "GET", "/api/v1/admin/subscriptions")).json()).subscriptions;
  const row = listed.find((item) => item.organisationId === small.organisationId);
  assert.deepEqual(
    { requested: row.subscription.requestedPlan.id, amount: row.lastPayment.amountUgx, reference: row.lastPayment.reference },
    { requested: "medium", amount: 1000000, reference: "MM-1234" },
  );
  const audit = await pool.query(
    "SELECT count(*) AS total FROM audit_logs WHERE organisation_id=$1 AND action='subscription.payment_recorded'",
    [small.organisationId],
  );
  assert.equal(Number(audit.rows[0].total), 2);

  // Moving down to the free plan is immediate.
  const moved = (await (await call(baseUrl, small.session, "PUT", `/api/v1/organisations/${small.organisationId}/subscription`, { planId: "free" })).json()).subscription;
  assert.deepEqual(
    { plan: moved.plan.id, status: moved.status, end: moved.currentPeriodEnd, requested: moved.requestedPlan },
    { plan: "free", status: "active", end: null, requested: null },
  );
});

testOnBackends("demo access gives a plan for a set number of days", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(testConfig({ billingMode: "manual" }));
  const plans = createPlans(pool);
  const organisation = await registerOrganisation(baseUrl, "free");
  const admin = await signIn(baseUrl, (await createMember(pool, { role: "platform_admin" })).email);
  const path = `/api/v1/admin/organisations/${organisation.organisationId}/demo`;

  assert.equal((await call(baseUrl, admin, "POST", path, { planId: "large", days: 91 })).status, 400);
  assert.equal((await call(baseUrl, admin, "POST", path, { planId: "large", days: 0 })).status, 400);
  assert.equal((await call(baseUrl, organisation.session, "POST", path, { planId: "large", days: 30 })).status, 403);

  const demo = (await (await call(baseUrl, admin, "POST", path, { planId: "large", days: 30 })).json()).subscription;
  assert.deepEqual(
    { plan: demo.plan.id, effective: demo.effectivePlan.id, kind: demo.kind, status: demo.status },
    { plan: "large", effective: "large", kind: "demo", status: "active" },
  );
  await addInstructors(pool, organisation.organisationId, 3);
  await plans.assertCapacity(organisation.organisationId, "instructors");

  // Once the demo ends the organisation is back on the free limits.
  await pool.query(
    "UPDATE organisation_subscriptions SET current_period_end=$2 WHERE organisation_id=$1",
    [organisation.organisationId, new Date(Date.now() - DAY).toISOString()],
  );
  const ended = await plans.getSubscription(organisation.organisationId);
  assert.deepEqual({ status: ended.status, effective: ended.effectivePlan.id }, { status: "expired", effective: "free" });
  await assert.rejects(
    plans.assertCapacity(organisation.organisationId, "instructors"),
    /Your Large plan has ended\. Renew it to get its limits back\./,
  );
});

testOnBackends("the demo seed adds one organisation per plan and can run twice", async (_t, { pool, startBackend }) => {
  const { baseUrl, db } = await startBackend();
  await assert.rejects(seedDemo(db, { password: "short" }), /at least 12 characters/);
  await assert.rejects(seedDemo(db, { password: "DemoPassword2026" }), /seed:content/);
  await seedContent(db);

  const first = await seedDemo(db, { password: "DemoPassword2026" });
  assert.equal(first.accounts.length, 20);
  const again = await seedDemo(db, { password: "DemoPassword2026" });
  assert.deepEqual(again.published, { lessons: 0, assessments: 0 });
  const counts = await pool.query(`
    SELECT
      (SELECT count(*) FROM users WHERE email LIKE '%@demo.example.org') AS users,
      (SELECT count(*) FROM organisations WHERE slug LIKE 'demo-%') AS organisations,
      (SELECT count(*) FROM classes c JOIN organisations o ON o.id=c.organisation_id WHERE o.slug LIKE 'demo-%') AS classes,
      (SELECT count(*) FROM enrolments e JOIN organisations o ON o.id=e.organisation_id WHERE o.slug LIKE 'demo-%') AS enrolments
  `);
  assert.deepEqual(
    Object.fromEntries(Object.entries(counts.rows[0]).map(([key, value]) => [key, Number(value)])),
    { users: 20, organisations: 4, classes: 4, enrolments: 12 },
  );

  const lecturer = await signIn(baseUrl, "lecturer-medium@demo.example.org", "DemoPassword2026");
  const classes = (await (await call(baseUrl, lecturer, "GET", "/api/v1/classes")).json()).classes;
  assert.deepEqual(classes.map((item) => [item.title, Number(item.studentCount ?? item.student_count)]), [["Digital Safety demo class", 3]]);
  const organisationId = (await pool.query("SELECT id FROM organisations WHERE slug='demo-medium'")).rows[0].id;
  const subscription = await createPlans(pool).getSubscription(organisationId);
  assert.deepEqual({ plan: subscription.plan.id, kind: subscription.kind, status: subscription.status }, { plan: "medium", kind: "demo", status: "active" });

  const student = await signIn(baseUrl, "student1-medium@demo.example.org", "DemoPassword2026");
  const lessons = (await (await call(baseUrl, student, "GET", "/api/learner/lessons")).json()).lessons;
  assert.ok(lessons.length > 0, "the student sees the published course lessons");
});
