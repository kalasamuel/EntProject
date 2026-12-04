// Lets the frontend find out who is signed in and in which organisations.
export function registerSessionRoutes(app, { auth }) {
  app.get("/api/v1/auth/session", async (request, response, next) => {
    try {
      const session = await auth.requireMembership(request);
      if (!session) {
        response.status(401).json({ error: "Authentication is required." });
        return;
      }
      response.json({
        user: { id: session.user_id, email: session.email, name: session.display_name },
        memberships: session.memberships.map((membership) => ({
          organisationId: membership.organisation_id,
          organisationName: membership.organisation_name || null,
          role: membership.role,
        })),
      });
    } catch (error) {
      next(error);
    }
  });
}
