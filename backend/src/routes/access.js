// Session and role helpers shared by the route modules.

export function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

export function createSessionGuard(auth) {
  return async function requireSession(request, response) {
    if (!auth.csrfSafe(request)) {
      response.status(403).json({ error: "CSRF validation failed." });
      return null;
    }
    const session = await auth.requireMembership(request);
    if (!session) {
      response.status(401).json({ error: "Authentication is required." });
      return null;
    }
    return session;
  };
}

export function isPlatformAdmin(session) {
  return session.memberships.some((membership) => membership.role === "platform_admin");
}

export function hasOrgRole(session, organisationId, roles) {
  return session.memberships.some((membership) =>
    membership.organisation_id === organisationId && roles.includes(membership.role));
}

export function canManageOrganisation(session, organisationId) {
  return isPlatformAdmin(session) || hasOrgRole(session, organisationId, ["organisation_admin"]);
}

export function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

// Sends thrown httpError values as JSON and passes anything else on.
export function handleRouteError(error, response, next) {
  if (error?.status && error.status < 500) {
    response.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  next(error);
}

export async function writeAudit(queryable, { organisationId = null, actorId = null, action, resourceType, resourceId = null, metadata = {} }) {
  await queryable.query(`
    INSERT INTO audit_logs (organisation_id, actor_id, action, resource_type, resource_id, metadata_json)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)
  `, [organisationId, actorId, action, resourceType, resourceId, JSON.stringify(metadata)]);
}
