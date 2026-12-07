import crypto from "node:crypto";
import {
  canManageOrganisation,
  cleanText,
  createSessionGuard,
  handleRouteError,
  httpError,
  writeAudit,
} from "./access.js";
import { FREE_PLAN_ID } from "../plans.js";

function slugify(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "organisation";
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

export function registerOrganisationRoutes(app, { db, auth, plans, billing }) {
  const requireSession = createSessionGuard(auth);

  app.get("/api/v1/plans", async (_request, response, next) => {
    try {
      response.json({ plans: await plans.listPlans() });
    } catch (error) {
      next(error);
    }
  });

  // Self-service signup: creates the organisation, its first administrator and the chosen plan.
  app.post("/api/v1/auth/register-organisation", async (request, response, next) => {
    try {
      const organisationName = cleanText(request.body?.organisationName, 120);
      const organisationType = cleanText(request.body?.organisationType, 50) || "other";
      if (organisationName.length < 2) {
        throw httpError(400, "Organisation name must contain at least 2 characters.", "INVALID_ORGANISATION_NAME");
      }
      const plan = await plans.getPlan(request.body?.planId);
      if (!plan) {
        throw httpError(400, "Choose one of the available plans.", "INVALID_PLAN");
      }

      const client = await db.pool.connect();
      let user;
      let organisation;
      let subscriptionStatus;
      try {
        await client.query("BEGIN");
        user = await auth.register(request.body || {}, { client });
        const created = await client.query(`
          INSERT INTO organisations (name, slug, organisation_type, contact_email, status)
          VALUES ($1, $2, $3, $4, 'active')
          RETURNING id, name, slug, organisation_type
        `, [organisationName, slugify(organisationName), organisationType, user.email]);
        organisation = created.rows[0];
        await client.query(`
          INSERT INTO organisation_memberships (organisation_id, user_id, role_id, status, activated_at)
          SELECT $1, $2, id, 'active', now() FROM roles WHERE name='organisation_admin'
        `, [organisation.id, user.id]);
        const billingResult = await billing.startSubscription({ organisationId: organisation.id, plan });
        subscriptionStatus = billingResult.status;
        await client.query(`
          INSERT INTO organisation_subscriptions (organisation_id, plan_id, status, provider, provider_reference)
          VALUES ($1, $2, $3, $4, $5)
        `, [organisation.id, plan.id, billingResult.status, billing.name, billingResult.reference]);
        await writeAudit(client, {
          organisationId: organisation.id,
          actorId: user.id,
          action: "organisation.registered",
          resourceType: "organisation",
          resourceId: organisation.id,
          metadata: { planId: plan.id },
        });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      const verification = await auth.requestEmailVerification(user.id);
      const { session, memberships } = await auth.startSession(user.id);
      auth.setSessionCookies(response, session);
      response.status(201).json({
        user: { id: user.id, email: user.email, display_name: user.display_name },
        organisation,
        subscription: { planId: plan.id, status: subscriptionStatus },
        memberships,
        verification: verification.rawToken
          ? { mode: "development", token: verification.rawToken }
          : { mode: "email" },
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/organisations/:organisationId/subscription", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const [subscription, usage] = await Promise.all([
        plans.getSubscription(organisationId),
        plans.getUsage(organisationId),
      ]);
      response.json({ subscription, usage });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.put("/api/v1/organisations/:organisationId/subscription", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const plan = await plans.getPlan(request.body?.planId);
      if (!plan) {
        throw httpError(400, "Choose one of the available plans.", "INVALID_PLAN");
      }
      const usage = await plans.getUsage(organisationId);
      for (const [resource, used] of Object.entries(usage)) {
        const limit = plan.limits[resource];
        if (limit !== null && used > limit) {
          throw httpError(
            409,
            `The ${plan.name} plan allows ${limit} ${resource}, but this organisation uses ${used}.`,
            "PLAN_LIMIT_EXCEEDED",
          );
        }
      }
      const current = await plans.getSubscription(organisationId);
      const billingResult = await billing.startSubscription({ organisationId, plan });
      const keepsPaidPlan = billingResult.status === "pending_payment"
        && current?.status === "active"
        && current.plan.id !== FREE_PLAN_ID;
      if (keepsPaidPlan) {
        // The paid plan in use stays until the new one is paid for.
        await db.pool.query(
          "UPDATE organisation_subscriptions SET requested_plan_id=$2, updated_at=now() WHERE organisation_id=$1",
          [organisationId, plan.id === current.plan.id ? null : plan.id],
        );
      } else {
        await db.pool.query(`
          INSERT INTO organisation_subscriptions
            (organisation_id, plan_id, status, provider, provider_reference, kind, current_period_end, requested_plan_id, updated_at)
          VALUES ($1, $2, $3, $4, $5, 'standard', NULL, NULL, now())
          ON CONFLICT (organisation_id) DO UPDATE SET
            plan_id=EXCLUDED.plan_id,
            status=EXCLUDED.status,
            provider=EXCLUDED.provider,
            provider_reference=EXCLUDED.provider_reference,
            kind='standard',
            current_period_end=NULL,
            requested_plan_id=NULL,
            updated_at=now()
        `, [organisationId, plan.id, billingResult.status, billing.name, billingResult.reference]);
      }
      await writeAudit(db.pool, {
        organisationId,
        actorId: session.user_id,
        action: "subscription.changed",
        resourceType: "organisation_subscription",
        resourceId: organisationId,
        metadata: { planId: plan.id, status: keepsPaidPlan ? "requested" : billingResult.status },
      });
      response.json({ subscription: await plans.getSubscription(organisationId), usage });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
