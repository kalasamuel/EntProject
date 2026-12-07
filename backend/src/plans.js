// Plan limits and seat usage. A null limit means unlimited. Organisations
// without a subscription (created before plans existed) are not limited.

export const FREE_PLAN_ID = "free";

export function planLimitError(message) {
  return Object.assign(new Error(message), { status: 409, code: "PLAN_LIMIT_EXCEEDED" });
}

function mapPlan(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    priceLabel: row.price_label,
    annualPriceUgx: row.annual_price_ugx === null || row.annual_price_ugx === undefined ? null : Number(row.annual_price_ugx),
    limits: {
      instructors: row.max_instructors,
      learners: row.max_learners,
      classes: row.max_classes,
    },
  };
}

export function createPlans(pool) {
  async function listPlans() {
    const result = await pool.query(
      "SELECT * FROM plans WHERE status='active' ORDER BY sort_order, id",
    );
    return result.rows.map(mapPlan);
  }

  async function getPlan(planId, queryable = pool) {
    const result = await queryable.query("SELECT * FROM plans WHERE id=$1 AND status='active'", [planId]);
    return result.rows[0] ? mapPlan(result.rows[0]) : null;
  }

  // effectivePlan is what the organisation may use now: the free plan while
  // a paid plan waits for payment, after cancellation, or once the paid or
  // demo period has ended.
  async function getSubscription(organisationId, queryable = pool) {
    const result = await queryable.query(`
      SELECT s.organisation_id, s.status AS subscription_status, s.provider, s.started_at,
             s.updated_at AS subscription_updated_at, s.current_period_end, s.kind,
             s.requested_plan_id, p.*
      FROM organisation_subscriptions s
      JOIN plans p ON p.id=s.plan_id
      WHERE s.organisation_id=$1
    `, [organisationId]);
    const row = result.rows[0];
    if (!row) return null;
    const plan = mapPlan(row);
    const periodEnd = row.current_period_end ? new Date(row.current_period_end) : null;
    const ended = Boolean(periodEnd) && periodEnd.getTime() <= Date.now();
    const status = row.subscription_status === "active" && ended ? "expired" : row.subscription_status;
    let effectivePlan = plan;
    if (status !== "active" && plan.id !== FREE_PLAN_ID) {
      const free = await queryable.query("SELECT * FROM plans WHERE id=$1", [FREE_PLAN_ID]);
      effectivePlan = free.rows[0] ? mapPlan(free.rows[0]) : plan;
    }
    const requested = row.requested_plan_id ? await getPlan(row.requested_plan_id, queryable) : null;
    return {
      organisationId: row.organisation_id,
      status,
      kind: row.kind || "standard",
      provider: row.provider,
      startedAt: row.started_at,
      updatedAt: row.subscription_updated_at,
      currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
      plan,
      effectivePlan,
      requestedPlan: requested,
    };
  }

  // Active members plus open invitations count as seats.
  async function getUsage(organisationId, queryable = pool) {
    const seats = await queryable.query(`
      SELECT r.name AS role, count(*) AS count
      FROM (
        SELECT om.role_id
        FROM organisation_memberships om
        WHERE om.organisation_id=$1 AND om.status='active'
        UNION ALL
        SELECT i.role_id
        FROM organisation_invitations i
        WHERE i.organisation_id=$1
          AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL
          AND i.expires_at > now()
          AND NOT EXISTS (
            SELECT 1 FROM organisation_memberships om
            JOIN users u ON u.id=om.user_id
            WHERE om.organisation_id=i.organisation_id
              AND om.status='active'
              AND u.email=i.email
              AND om.role_id=i.role_id
          )
      ) seats
      JOIN roles r ON r.id=seats.role_id
      GROUP BY r.name
    `, [organisationId]);
    const byRole = Object.fromEntries(seats.rows.map((row) => [row.role, Number(row.count)]));
    const classes = await queryable.query(
      "SELECT count(*) AS count FROM classes WHERE organisation_id=$1 AND status='active'",
      [organisationId],
    );
    return {
      instructors: byRole.instructor || 0,
      learners: byRole.learner || 0,
      classes: Number(classes.rows[0].count),
    };
  }

  const resourceNames = {
    instructors: ["instructor seat", "instructor seats"],
    learners: ["student seat", "student seats"],
    classes: ["class", "classes"],
  };

  // Throws PLAN_LIMIT_EXCEEDED when adding `additional` of `resource` would pass the plan limit.
  async function assertCapacity(organisationId, resource, additional = 1, queryable = pool) {
    const subscription = await getSubscription(organisationId, queryable);
    const plan = subscription?.effectivePlan;
    const limit = plan?.limits[resource];
    if (limit === null || limit === undefined) return;
    const usage = await getUsage(organisationId, queryable);
    if (usage[resource] + additional > limit) {
      const allowance = `The ${plan.name} plan allows ${limit} ${resourceNames[resource][limit === 1 ? 0 : 1]}. `;
      let next = "Upgrade the plan or free one up first.";
      if (subscription.status === "pending_payment") next = `Your ${subscription.plan.name} plan starts once it is paid for.`;
      if (subscription.status === "expired") next = `Your ${subscription.plan.name} plan has ended. Renew it to get its limits back.`;
      throw planLimitError(allowance + next);
    }
  }

  return { listPlans, getPlan, getSubscription, getUsage, assertCapacity };
}
