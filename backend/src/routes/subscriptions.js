import { cleanText, createSessionGuard, handleRouteError, httpError, isPlatformAdmin, writeAudit } from "./access.js";

const PAYMENT_METHODS = ["mobile_money", "bank_transfer", "cash", "other"];
const DAY = 24 * 60 * 60 * 1000;

function addOneYear(date) {
  const next = new Date(date);
  next.setUTCFullYear(next.getUTCFullYear() + 1);
  return next;
}

// Platform admins record payments made outside the platform and give demo
// access, so organisations can be shown a paid plan without paying.
export function registerSubscriptionRoutes(app, { db, auth, plans }) {
  const requireSession = createSessionGuard(auth);
  const pool = db.pool;

  async function requirePlatformAdmin(request, response) {
    const session = await requireSession(request, response);
    if (session && !isPlatformAdmin(session)) {
      throw httpError(403, "Platform admin access is required.", "FORBIDDEN");
    }
    return session;
  }

  async function requireOrganisation(organisationId) {
    const result = await pool.query("SELECT id, name FROM organisations WHERE id=$1", [organisationId]);
    if (!result.rows[0]) throw httpError(404, "Organisation not found.", "NOT_FOUND");
    return result.rows[0];
  }

  async function requirePlan(planId) {
    const plan = await plans.getPlan(planId);
    if (!plan) throw httpError(400, "Choose one of the available plans.", "INVALID_PLAN");
    return plan;
  }

  async function saveSubscription(client, { organisationId, planId, kind, periodEnd, provider }) {
    await client.query(`
      INSERT INTO organisation_subscriptions
        (organisation_id, plan_id, status, provider, kind, current_period_end, requested_plan_id, updated_at)
      VALUES ($1, $2, 'active', $3, $4, $5, NULL, now())
      ON CONFLICT (organisation_id) DO UPDATE SET
        plan_id=EXCLUDED.plan_id,
        status='active',
        provider=EXCLUDED.provider,
        kind=EXCLUDED.kind,
        current_period_end=EXCLUDED.current_period_end,
        requested_plan_id=NULL,
        updated_at=now()
    `, [organisationId, planId, provider, kind, periodEnd.toISOString()]);
  }

  app.get("/api/v1/admin/subscriptions", async (request, response, next) => {
    try {
      if (!(await requirePlatformAdmin(request, response))) return;
      const organisations = await pool.query("SELECT id, name FROM organisations ORDER BY name");
      const rows = [];
      for (const organisation of organisations.rows) {
        const [subscription, lastPayment] = await Promise.all([
          plans.getSubscription(organisation.id),
          pool.query(`
            SELECT sp.amount_ugx, sp.method, sp.reference, sp.paid_at, p.name AS plan_name
            FROM subscription_payments sp JOIN plans p ON p.id=sp.plan_id
            WHERE sp.organisation_id=$1
            ORDER BY sp.paid_at DESC, sp.created_at DESC
            LIMIT 1
          `, [organisation.id]),
        ]);
        const payment = lastPayment.rows[0];
        rows.push({
          organisationId: organisation.id,
          organisationName: organisation.name,
          subscription,
          lastPayment: payment
            ? {
              amountUgx: Number(payment.amount_ugx),
              method: payment.method,
              reference: payment.reference,
              paidAt: payment.paid_at,
              planName: payment.plan_name,
            }
            : null,
        });
      }
      response.json({ subscriptions: rows, plans: await plans.listPlans() });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/v1/admin/organisations/:organisationId/payments", async (request, response, next) => {
    try {
      const session = await requirePlatformAdmin(request, response);
      if (!session) return;
      const organisation = await requireOrganisation(request.params.organisationId);
      const plan = await requirePlan(request.body?.planId);
      const amountUgx = Number(request.body?.amountUgx);
      if (!Number.isInteger(amountUgx) || amountUgx < 0) {
        throw httpError(400, "Enter the amount paid in shillings.", "INVALID_AMOUNT");
      }
      const method = request.body?.method;
      if (!PAYMENT_METHODS.includes(method)) {
        throw httpError(400, "Choose how the organisation paid.", "INVALID_METHOD");
      }
      const reference = cleanText(request.body?.reference, 200);

      const current = await plans.getSubscription(organisation.id);
      let periodEnd;
      if (request.body?.periodEnd) {
        periodEnd = new Date(request.body.periodEnd);
        if (Number.isNaN(periodEnd.getTime()) || periodEnd.getTime() <= Date.now()) {
          throw httpError(400, "The paid until date must be in the future.", "INVALID_PERIOD_END");
        }
      } else {
        // Paying again for the same plan before it ends adds a year to its end.
        const renewing = current?.status === "active"
          && current.kind === "standard"
          && current.plan.id === plan.id
          && current.currentPeriodEnd;
        periodEnd = addOneYear(renewing ? new Date(current.currentPeriodEnd) : new Date());
      }

      const client = await pool.connect();
      let payment;
      try {
        await client.query("BEGIN");
        const inserted = await client.query(`
          INSERT INTO subscription_payments
            (organisation_id, plan_id, amount_ugx, method, reference, period_end, recorded_by)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id
        `, [organisation.id, plan.id, amountUgx, method, reference, periodEnd.toISOString(), session.user_id]);
        payment = inserted.rows[0];
        await saveSubscription(client, {
          organisationId: organisation.id,
          planId: plan.id,
          kind: "standard",
          periodEnd,
          provider: "manual",
        });
        await writeAudit(client, {
          organisationId: organisation.id,
          actorId: session.user_id,
          action: "subscription.payment_recorded",
          resourceType: "subscription_payment",
          resourceId: payment.id,
          metadata: { planId: plan.id, amountUgx, method, periodEnd: periodEnd.toISOString() },
        });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      response.status(201).json({ paymentId: payment.id, subscription: await plans.getSubscription(organisation.id) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/v1/admin/organisations/:organisationId/demo", async (request, response, next) => {
    try {
      const session = await requirePlatformAdmin(request, response);
      if (!session) return;
      const organisation = await requireOrganisation(request.params.organisationId);
      const plan = await requirePlan(request.body?.planId);
      const days = Number(request.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        throw httpError(400, "Demo access lasts between 1 and 90 days.", "INVALID_DAYS");
      }
      const periodEnd = new Date(Date.now() + days * DAY);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await saveSubscription(client, {
          organisationId: organisation.id,
          planId: plan.id,
          kind: "demo",
          periodEnd,
          provider: "demo",
        });
        await writeAudit(client, {
          organisationId: organisation.id,
          actorId: session.user_id,
          action: "subscription.demo_given",
          resourceType: "organisation_subscription",
          resourceId: organisation.id,
          metadata: { planId: plan.id, days, periodEnd: periodEnd.toISOString() },
        });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      response.json({ subscription: await plans.getSubscription(organisation.id) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}

export { PAYMENT_METHODS };
