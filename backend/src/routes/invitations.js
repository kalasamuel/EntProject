import {
  canManageOrganisation,
  createSessionGuard,
  handleRouteError,
  httpError,
  writeAudit,
} from "./access.js";

const MAX_BULK_INVITES = 50;

function emailList(body) {
  const raw = Array.isArray(body?.emails) ? body.emails : [body?.email];
  return [...new Set(raw
    .flatMap((value) => (typeof value === "string" ? value.split(/[\s,;]+/) : []))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean))];
}

// acceptHooks run inside the acceptance transaction as hook(client, invitation, userId).
export function registerInvitationRoutes(app, {
  db,
  auth,
  invitations,
  notifications,
  acceptHooks = [],
}) {
  const requireSession = createSessionGuard(auth);

  async function invite(session, organisationId, address, role) {
    try {
      const created = await invitations.createInvitation({
        organisationId,
        email: address,
        role,
        invitedBy: session.user_id,
      });
      const delivery = await created.send();
      await notifications?.notifyAddress({
        email: address,
        organisationId,
        title: "Organisation invitation",
        body: `You have been invited to join as ${role.replaceAll("_", " ")}.`,
        eventType: "organisation_invitation",
        destination: created.inviteUrl,
        dedupeKey: `organisation-invitation:${created.invitation.id}:${created.invitation.expiresAt}`,
        channels: ["in_app"],
      });
      await writeAudit(db.pool, {
        organisationId,
        actorId: session.user_id,
        action: "membership.invited",
        resourceType: "organisation_invitation",
        resourceId: created.invitation.id,
        metadata: { email: address, role },
      });
      return { email: address, invitation: created.invitation, inviteUrl: created.inviteUrl, delivery };
    } catch (error) {
      if (!error.status || error.status >= 500) throw error;
      return { email: address, error: error.message, code: error.code };
    }
  }

  // Kept for existing clients: a single invitation with the response shape they expect.
  app.post("/api/v1/memberships", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const organisationId = request.body?.organisationId;
      if (!canManageOrganisation(session, organisationId)) {
        await writeAudit(db.pool, {
          organisationId: organisationId || null,
          actorId: session.user_id,
          action: "membership.create.denied",
          resourceType: "organisation_membership",
        });
        throw httpError(403, "Organisation administrator access is required.");
      }
      const result = await invite(session, organisationId, request.body?.email, request.body?.role);
      if (result.error) throw httpError(result.code === "PLAN_LIMIT_EXCEEDED" ? 409 : 400, result.error, result.code);
      response.status(202).json({
        invitationId: result.invitation.id,
        email: result.email,
        expiresAt: result.invitation.expiresAt,
        invitation: result.invitation,
        inviteUrl: result.inviteUrl,
        delivery: result.delivery,
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/v1/organisations/:organisationId/invitations", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const emails = emailList(request.body);
      if (!emails.length) throw httpError(400, "Enter at least one email address.", "INVALID_EMAIL");
      if (emails.length > MAX_BULK_INVITES) {
        throw httpError(400, `Invite at most ${MAX_BULK_INVITES} people at a time.`, "TOO_MANY_INVITES");
      }
      const role = request.body?.role || "instructor";
      const results = [];
      for (const address of emails) {
        results.push(await invite(session, organisationId, address, role));
      }
      response.status(results.some((result) => result.invitation) ? 201 : 400).json({ results });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.get("/api/v1/organisations/:organisationId/invitations", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const roles = typeof request.query.role === "string" ? request.query.role.split(",") : undefined;
      response.json({ invitations: await invitations.listInvitations(organisationId, { roles }) });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.post("/api/v1/organisations/:organisationId/invitations/:invitationId/resend", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId, invitationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const resent = await invitations.resendInvitation(organisationId, invitationId);
      const delivery = await resent.send();
      await writeAudit(db.pool, {
        organisationId,
        actorId: session.user_id,
        action: "membership.invitation_resent",
        resourceType: "organisation_invitation",
        resourceId: invitationId,
      });
      response.json({ invitation: resent.invitation, inviteUrl: resent.inviteUrl, delivery });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  app.delete("/api/v1/organisations/:organisationId/invitations/:invitationId", async (request, response, next) => {
    try {
      const session = await requireSession(request, response);
      if (!session) return;
      const { organisationId, invitationId } = request.params;
      if (!canManageOrganisation(session, organisationId)) {
        throw httpError(403, "Organisation administrator access is required.");
      }
      const invitation = await invitations.revokeInvitation(organisationId, invitationId, session.user_id);
      await writeAudit(db.pool, {
        organisationId,
        actorId: session.user_id,
        action: "membership.invitation_revoked",
        resourceType: "organisation_invitation",
        resourceId: invitationId,
      });
      response.json({ invitation });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });

  async function previewInvitation(token, response, next) {
    try {
      const row = await invitations.findOpenInvitation(token);
      if (!row) throw httpError(404, "This invitation is invalid, expired or already used.", "INVITATION_INVALID");
      response.json({
        invitation: {
          email: row.email,
          role: row.role,
          organisationName: row.organisation_name,
          expiresAt: row.expires_at,
          accountExists: Boolean(row.existing_user_id),
        },
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  }

  app.post("/api/v1/invitations/preview", (request, response, next) =>
    previewInvitation(request.body?.token, response, next));

  // Kept for older clients; new links send the token in a fragment and preview in the request body.
  app.get("/api/v1/invitations/:token", (request, response, next) =>
    previewInvitation(request.params.token, response, next));

  // New invitees create their account here. Existing users prove who they are with
  // their password or a signed-in session, so a shared link cannot take over an account.
  app.post("/api/v1/memberships/invitations/accept", async (request, response, next) => {
    try {
      const body = request.body || {};
      const row = await invitations.findOpenInvitation(body.token);
      if (!row) throw httpError(400, "Invitation is invalid or expired.", "INVITATION_INVALID");

      let userId = row.existing_user_id;
      let session = null;
      if (userId) {
        const current = await auth.getSession(request);
        if (current?.user_id === userId && auth.csrfTokenValid(request)) {
          userId = current.user_id;
        } else if (typeof body.password === "string" && body.password) {
          const login = await auth.login(row.email, body.password);
          session = login.session;
        } else {
          throw httpError(401, "Sign in with your existing account to accept this invitation.", "SIGN_IN_REQUIRED");
        }
      }

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        if (!userId) {
          const created = await auth.register({ ...body, email: row.email }, { client });
          userId = created.id;
        }
        await client.query(`
          INSERT INTO organisation_memberships
            (organisation_id, user_id, role_id, status, invitation_id, activated_at)
          VALUES ($1, $2, $3, 'active', $4, now())
          ON CONFLICT (organisation_id, user_id) DO UPDATE SET
            role_id=EXCLUDED.role_id,
            status='active',
            invitation_id=EXCLUDED.invitation_id,
            activated_at=COALESCE(organisation_memberships.activated_at, now()),
            removed_at=NULL,
            suspended_at=NULL
        `, [row.organisation_id, userId, row.role_id, row.id]);
        const accepted = await client.query(`
          UPDATE organisation_invitations SET accepted_at=now(), accepted_by=$2
          WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL
        `, [row.id, userId]);
        if (accepted.rowCount !== 1) {
          throw httpError(400, "Invitation is invalid or expired.", "INVITATION_INVALID");
        }
        for (const hook of acceptHooks) {
          await hook(client, row, userId);
        }
        await writeAudit(client, {
          organisationId: row.organisation_id,
          actorId: userId,
          action: "membership.invitation_accepted",
          resourceType: "organisation_invitation",
          resourceId: row.id,
        });
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      let verification = null;
      if (!row.existing_user_id) {
        verification = await auth.requestEmailVerification(userId);
        session = (await auth.startSession(userId)).session;
      }
      if (row.invited_by) {
        const invitee = await db.pool.query("SELECT email FROM users WHERE id=$1", [userId]);
        await notifications?.notifyUser({
          userId: row.invited_by,
          organisationId: row.organisation_id,
          title: "Organisation invitation accepted",
          body: `${invitee.rows[0]?.email || "An invitee"} accepted the organisation invitation.`,
          eventType: "invitation_accepted",
          destination: "/pages/organisation/learners.html",
          dedupeKey: `invitation-accepted:${row.id}`,
        });
      }
      if (session) auth.setSessionCookies(response, session);
      const user = await db.pool.query("SELECT id, email, display_name FROM users WHERE id=$1", [userId]);
      response.status(201).json({
        membership: { organisationId: row.organisation_id, role: row.role },
        organisation: { id: row.organisation_id, name: row.organisation_name },
        user: { id: user.rows[0].id, email: user.rows[0].email, name: user.rows[0].display_name },
        memberships: await auth.getMemberships(userId),
        verification: verification?.rawToken
          ? { mode: "development", token: verification.rawToken }
          : verification ? { mode: "email" } : undefined,
      });
    } catch (error) {
      handleRouteError(error, response, next);
    }
  });
}
