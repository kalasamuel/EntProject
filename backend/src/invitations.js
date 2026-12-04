import crypto from "node:crypto";

const INVITATION_DAYS = 7;
const INVITABLE_ROLES = ["learner", "instructor", "organisation_admin"];
const SEAT_RESOURCE = { learner: "learners", instructor: "instructors" };

export function hashInvitationToken(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function invitationError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function safeErrorCode(error) {
  return typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
    ? error.code
    : "DELIVERY_FAILED";
}

export function invitationStatus(row, now = new Date()) {
  if (row.accepted_at) return "accepted";
  if (row.revoked_at) return "revoked";
  if (new Date(row.expires_at) <= now) return "expired";
  return "pending";
}

function mapInvitation(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: invitationStatus(row),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    resentAt: row.resent_at,
    acceptedAt: row.accepted_at,
  };
}

export function createInvitations({ pool, email: emailDelivery, config, plans }) {
  function inviteUrl(token) {
    return `${config.frontendOrigin.replace(/\/$/, "")}/pages/auth/register.html#invite=${encodeURIComponent(token)}`;
  }

  // Email failures are reported, not thrown: the link can still be copied and shared.
  async function deliver({ to, organisationName, role, url }) {
    try {
      const result = await emailDelivery.send({
        to,
        subject: `You have been invited to ${organisationName}`,
        text: [
          `You have been invited to join ${organisationName} as ${role === "learner" ? "a student" : `an ${role.replace("_", " ")}`}.`,
          "",
          `Open this link within ${INVITATION_DAYS} days to accept:`,
          url,
        ].join("\n"),
      });
      return { sent: true, mode: result?.mode || "smtp" };
    } catch (error) {
      console.error("Invitation email failed.", { code: safeErrorCode(error) });
      return { sent: false, mode: "failed" };
    }
  }

  async function getInvitation(organisationId, invitationId, queryable = pool) {
    const result = await queryable.query(`
      SELECT i.*, r.name AS role, o.name AS organisation_name
      FROM organisation_invitations i
      JOIN roles r ON r.id=i.role_id
      JOIN organisations o ON o.id=i.organisation_id
      WHERE i.organisation_id=$1 AND i.id=$2
    `, [organisationId, invitationId]);
    return result.rows[0] || null;
  }

  async function createInvitation({ organisationId, email, role, invitedBy }, queryable = pool) {
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      throw invitationError(400, "A valid email address is required.", "INVALID_EMAIL");
    }
    if (!INVITABLE_ROLES.includes(role)) {
      throw invitationError(400, "Invalid membership role.", "INVALID_ROLE");
    }
    const organisation = await queryable.query(
      "SELECT id, name FROM organisations WHERE id=$1 AND status='active'",
      [organisationId],
    );
    if (!organisation.rows.length) {
      throw invitationError(404, "Organisation not found.", "ORGANISATION_NOT_FOUND");
    }

    const existing = await queryable.query(`
      SELECT r.name AS role
      FROM organisation_memberships om
      JOIN users u ON u.id=om.user_id
      JOIN roles r ON r.id=om.role_id
      WHERE om.organisation_id=$1 AND u.email=$2 AND om.status='active'
    `, [organisationId, address]);
    if (existing.rows.some((row) => row.role === role)) {
      throw invitationError(409, `${address} is already a member with this role.`, "ALREADY_MEMBER");
    }

    const previous = await queryable.query(`
      SELECT i.*, r.name AS role
      FROM organisation_invitations i
      JOIN roles r ON r.id=i.role_id
      WHERE i.organisation_id=$1 AND i.email=$2
    `, [organisationId, address]);
    const holdsSeat = previous.rows[0]
      && previous.rows[0].role === role
      && invitationStatus(previous.rows[0]) === "pending";
    if (SEAT_RESOURCE[role] && !holdsSeat) {
      await plans.assertCapacity(organisationId, SEAT_RESOURCE[role], 1, queryable);
    }

    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITATION_DAYS * 86_400_000).toISOString();
    const result = await queryable.query(`
      INSERT INTO organisation_invitations
        (organisation_id, email, role_id, token_hash, expires_at, invited_by)
      SELECT $1, $2, r.id, $3, $4, $5 FROM roles r WHERE r.name=$6
      ON CONFLICT (organisation_id, email) DO UPDATE SET
        role_id=EXCLUDED.role_id,
        token_hash=EXCLUDED.token_hash,
        expires_at=EXCLUDED.expires_at,
        invited_by=EXCLUDED.invited_by,
        resent_at=now(),
        accepted_at=NULL,
        accepted_by=NULL,
        revoked_at=NULL,
        revoked_by=NULL
      RETURNING id
    `, [organisationId, address, hashInvitationToken(token), expiresAt, invitedBy, role]);
    const invitation = await getInvitation(organisationId, result.rows[0].id, queryable);
    const url = inviteUrl(token);
    return {
      invitation: mapInvitation(invitation),
      inviteUrl: url,
      token,
      send: () => deliver({ to: address, organisationName: organisation.rows[0].name, role, url }),
    };
  }

  async function listInvitations(organisationId, { roles } = {}) {
    const result = await pool.query(`
      SELECT i.*, r.name AS role
      FROM organisation_invitations i
      JOIN roles r ON r.id=i.role_id
      WHERE i.organisation_id=$1
      ORDER BY i.created_at DESC
    `, [organisationId]);
    return result.rows
      .filter((row) => !roles || roles.includes(row.role))
      .map(mapInvitation);
  }

  async function resendInvitation(organisationId, invitationId) {
    const row = await getInvitation(organisationId, invitationId);
    if (!row) throw invitationError(404, "Invitation not found.", "INVITATION_NOT_FOUND");
    const status = invitationStatus(row);
    if (status === "accepted" || status === "revoked") {
      throw invitationError(409, `This invitation was ${status} and cannot be resent.`, "INVITATION_CLOSED");
    }
    if (status === "expired" && SEAT_RESOURCE[row.role]) {
      await plans.assertCapacity(organisationId, SEAT_RESOURCE[row.role], 1);
    }
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITATION_DAYS * 86_400_000).toISOString();
    await pool.query(
      "UPDATE organisation_invitations SET token_hash=$2, expires_at=$3, resent_at=now() WHERE id=$1",
      [row.id, hashInvitationToken(token), expiresAt],
    );
    const url = inviteUrl(token);
    return {
      invitation: mapInvitation(await getInvitation(organisationId, row.id)),
      inviteUrl: url,
      token,
      send: () => deliver({ to: row.email, organisationName: row.organisation_name, role: row.role, url }),
    };
  }

  async function revokeInvitation(organisationId, invitationId, actorId) {
    const row = await getInvitation(organisationId, invitationId);
    if (!row) throw invitationError(404, "Invitation not found.", "INVITATION_NOT_FOUND");
    if (row.accepted_at) {
      throw invitationError(409, "This invitation was already accepted. Remove the member instead.", "INVITATION_CLOSED");
    }
    await pool.query(
      "UPDATE organisation_invitations SET revoked_at=now(), revoked_by=$2 WHERE id=$1 AND revoked_at IS NULL",
      [row.id, actorId],
    );
    return mapInvitation(await getInvitation(organisationId, row.id));
  }

  async function findOpenInvitation(token, queryable = pool) {
    if (typeof token !== "string" || token.length < 32) return null;
    const result = await queryable.query(`
      SELECT i.*, r.name AS role, o.name AS organisation_name,
        (SELECT u.id FROM users u WHERE u.email=i.email) AS existing_user_id
      FROM organisation_invitations i
      JOIN roles r ON r.id=i.role_id
      JOIN organisations o ON o.id=i.organisation_id
      WHERE i.token_hash=$1
    `, [hashInvitationToken(token)]);
    const row = result.rows[0];
    return row && invitationStatus(row) === "pending" ? row : null;
  }

  return {
    inviteUrl,
    createInvitation,
    listInvitations,
    resendInvitation,
    revokeInvitation,
    findOpenInvitation,
  };
}
