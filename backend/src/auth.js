import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const SESSION_COOKIE = "edtech_session";
const CSRF_COOKIE = "edtech_csrf";
const SESSION_HOURS = 8;
const LOGIN_ATTEMPT_LIMIT = 5;
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPT_ENTRIES = 10_000;

function hash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeDeliveryErrorCode(error) {
  return typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
    ? error.code
    : "DELIVERY_FAILED";
}

function parseCookies(header) {
  const cookies = new Map();
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) {
      try {
        cookies.set(part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim()));
      } catch {
        continue;
      }
    }
  }
  return cookies;
}

function serializeCookie(name, value, options) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (options.maxAge) parts.push(`Max-Age=${options.maxAge}`);
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

function validatePassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 128;
}

function validateEmail(email) {
  return typeof email === "string"
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function createAuth({ config, pool, email, logger = console }) {
  if (!pool) {
    throw new Error("PostgreSQL pool is required for real authentication.");
  }
  const loginAttempts = new Map();
  let nextLoginAttemptPruneAt = 0;

  function recordLoginAttempt(email, attempt) {
    if (!loginAttempts.has(email) && loginAttempts.size >= MAX_LOGIN_ATTEMPT_ENTRIES) {
      loginAttempts.delete(loginAttempts.keys().next().value);
    }
    loginAttempts.set(email, attempt);
  }

  async function createSession(userId) {
    const rawSession = crypto.randomBytes(32).toString("base64url");
    const csrf = crypto.randomBytes(32).toString("base64url");
    await pool.query(`
      INSERT INTO user_sessions
        (user_id, refresh_token_hash, expires_at)
      VALUES ($1, $2, now() + interval '${SESSION_HOURS} hours')
    `, [userId, hash(rawSession)]);
    return { rawSession, csrf };
  }

  async function getSession(request) {
    const cookies = parseCookies(request.headers.cookie);
    const rawSession = cookies.get(SESSION_COOKIE);
    if (!rawSession) return null;
    const result = await pool.query(`
      SELECT s.id, s.user_id, s.expires_at, u.email, u.display_name, u.locale, u.status, u.email_verified_at
      FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.refresh_token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.deleted_at IS NULL
        AND u.status = 'active'
      LIMIT 1
    `, [hash(rawSession)]);
    return result.rows[0] || null;
  }

  async function getMemberships(userId) {
    const result = await pool.query(`
      SELECT om.organisation_id, om.status AS membership_status,
             r.name AS role, o.name AS organisation_name
      FROM organisation_memberships om
      JOIN roles r ON r.id = om.role_id
      JOIN organisations o ON o.id = om.organisation_id
      WHERE om.user_id = $1 AND om.status = 'active'
      UNION ALL
      SELECT NULL::uuid,'active','platform_admin',NULL
      FROM platform_administrators
      WHERE user_id=$1
      ORDER BY role
    `, [userId]);
    return result.rows;
  }

  function setSessionCookies(response, session) {
    const secure = config.nodeEnv === "production";
    response.setHeader("Set-Cookie", [
      serializeCookie(SESSION_COOKIE, session.rawSession, {
        maxAge: SESSION_HOURS * 60 * 60,
        secure,
      }),
      serializeCookie(CSRF_COOKIE, session.csrf, {
        maxAge: SESSION_HOURS * 60 * 60,
        secure,
      }).replace("HttpOnly; ", ""),
    ]);
  }

  // Pass `client` to create the user inside the caller's transaction.
  async function register(body, { client: outerClient } = {}) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body.password;

    if (name.length < 2 || name.length > 100) {
      throw Object.assign(new Error("Name must contain 2 to 100 characters."), { status: 400, code: "INVALID_NAME" });
    }
    if (!validateEmail(email)) {
      throw Object.assign(new Error("A valid email address is required."), { status: 400, code: "INVALID_EMAIL" });
    }
    if (!validatePassword(password)) {
      throw Object.assign(new Error("Password must contain 12 to 128 characters."), { status: 400, code: "WEAK_PASSWORD" });
    }
    if (body.termsAccepted !== true || body.privacyAccepted !== true) {
      throw Object.assign(new Error("Terms and privacy acceptance are required."), { status: 400, code: "CONSENT_REQUIRED" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date().toISOString();
    const client = outerClient || await pool.connect();
    try {
      if (!outerClient) await client.query("BEGIN");
      const existing = await client.query("SELECT id FROM users WHERE email=$1", [email]);
      if (existing.rows.length) {
        throw Object.assign(new Error("An account already exists for this email."), { status: 409, code: "ACCOUNT_EXISTS" });
      }
      const result = await client.query(`
        INSERT INTO users
          (email, password_hash, display_name, status, terms_accepted_at, privacy_accepted_at, created_at, updated_at)
        VALUES ($1, $2, $3, 'active', $4, $4, $4, $4)
        RETURNING id, email, display_name
      `, [email, passwordHash, name, now]);
      const user = result.rows[0];
      await client.query(`
        INSERT INTO consent_records
          (user_id, policy_version, consented, recorded_at)
        VALUES ($1, 'phase15-v1', true, now())
      `, [user.id]);
      if (!outerClient) await client.query("COMMIT");
      return user;
    } catch (error) {
      if (!outerClient) await client.query("ROLLBACK");
      throw error;
    } finally {
      if (!outerClient) client.release();
    }
  }

  async function startSession(userId) {
    const session = await createSession(userId);
    const memberships = await getMemberships(userId);
    return { session, memberships };
  }

  async function requestEmailVerification(userId) {
    const result = await pool.query(
      "SELECT id,email FROM users WHERE id=$1 AND deleted_at IS NULL",
      [userId],
    );
    if (!result.rows.length) {
      throw Object.assign(new Error("Account not found."), { status: 404, code: "USER_NOT_FOUND" });
    }
    const rawToken = crypto.randomBytes(32).toString("base64url");
    const verificationUrl = `${config.frontendOrigin.replace(/\/$/, "")}/pages/auth/verify-email.html#token=${encodeURIComponent(rawToken)}`;
    await pool.query(
      `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
       VALUES ($1,$2,now() + interval '24 hours')`,
      [userId, hash(rawToken)],
    );
    await email.send({
      to: result.rows[0].email,
      subject: "Verify your EdTech email",
      text: `Verify your EdTech email within 24 hours:\n${verificationUrl}`,
    });
    return { rawToken: config.nodeEnv === "production" ? undefined : rawToken };
  }

  async function confirmEmailVerification(token) {
    if (typeof token !== "string" || token.length < 32) {
      throw Object.assign(new Error("Verification token is invalid."), { status: 400, code: "INVALID_VERIFICATION_TOKEN" });
    }
    const result = await pool.query(`
      SELECT id,user_id FROM email_verification_tokens
      WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()
      LIMIT 1
    `, [hash(token)]);
    if (!result.rows.length) {
      throw Object.assign(new Error("Verification token is invalid or expired."), { status: 400, code: "INVALID_VERIFICATION_TOKEN" });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE users SET email_verified_at=now(),updated_at=now() WHERE id=$1",
        [result.rows[0].user_id],
      );
      await client.query(
        "UPDATE email_verification_tokens SET used_at=now() WHERE id=$1",
        [result.rows[0].id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function login(email, password) {
    email = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!validateEmail(email) || typeof password !== "string") {
      throw Object.assign(new Error("Invalid credentials."), { status: 401, code: "INVALID_CREDENTIALS" });
    }
    const nowMs = Date.now();
    if (nowMs >= nextLoginAttemptPruneAt) {
      for (const [address, entry] of loginAttempts) {
        if (entry.resetAt <= nowMs) loginAttempts.delete(address);
      }
      nextLoginAttemptPruneAt = nowMs + 60_000;
    }
    const attempt = loginAttempts.get(email);
    if (attempt && attempt.resetAt > nowMs && attempt.count >= LOGIN_ATTEMPT_LIMIT) {
      throw Object.assign(new Error("Too many login attempts. Try again later."), { status: 429, code: "LOGIN_RATE_LIMITED" });
    }
    if (!attempt || attempt.resetAt <= nowMs) {
      recordLoginAttempt(email, { count: 0, resetAt: nowMs + LOGIN_ATTEMPT_WINDOW_MS });
    }
    const result = await pool.query(`
      SELECT id, email, display_name, password_hash, status, failed_login_attempts, locked_until
      FROM users WHERE email=$1
    `, [email]);
    const user = result.rows[0];
    const valid = user && await bcrypt.compare(password, user.password_hash || "");
    if (!user || user.status !== "active" || user.locked_until && new Date(user.locked_until) > new Date()) {
      const current = loginAttempts.get(email) || { count: 0, resetAt: nowMs + LOGIN_ATTEMPT_WINDOW_MS };
      recordLoginAttempt(email, { count: current.count + 1, resetAt: current.resetAt });
      throw Object.assign(new Error("Invalid credentials."), { status: 401, code: "INVALID_CREDENTIALS" });
    }
    if (!valid) {
      const current = loginAttempts.get(email) || { count: 0, resetAt: nowMs + LOGIN_ATTEMPT_WINDOW_MS };
      recordLoginAttempt(email, { count: current.count + 1, resetAt: current.resetAt });
      const attempts = (user.failed_login_attempts || 0) + 1;
      await pool.query(`
        UPDATE users
        SET failed_login_attempts=$2,
            locked_until=CASE WHEN $2 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
        WHERE id=$1
      `, [user.id, attempts]);
      throw Object.assign(new Error("Invalid credentials."), { status: 401, code: "INVALID_CREDENTIALS" });
    }
    await pool.query(
      "UPDATE users SET failed_login_attempts=0, locked_until=NULL, last_login_at=now() WHERE id=$1",
      [user.id],
    );
    loginAttempts.delete(email);
    const session = await createSession(user.id);
    const memberships = await getMemberships(user.id);
    return { user: { id: user.id, email: user.email, display_name: user.display_name }, memberships, session };
  }

  async function logout(request) {
    const cookies = parseCookies(request.headers.cookie);
    const rawSession = cookies.get(SESSION_COOKIE);
    if (rawSession) {
      await pool.query(
        "UPDATE user_sessions SET revoked_at=now(), updated_at=now() WHERE refresh_token_hash=$1",
        [hash(rawSession)],
      );
    }
  }

  async function logoutAll(request) {
    const session = await getSession(request);
    if (!session) return false;
    await pool.query(
      "UPDATE user_sessions SET revoked_at=now(),updated_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
      [session.user_id],
    );
    return true;
  }

  async function requestPasswordReset(emailAddress) {
    emailAddress = typeof emailAddress === "string" ? emailAddress.trim().toLowerCase() : "";
    if (!validateEmail(emailAddress)) return { delivered: false };
    const result = await pool.query("SELECT id FROM users WHERE email=$1", [emailAddress]);
    if (!result.rows.length) return { delivered: true };

    const rawToken = crypto.randomBytes(32).toString("base64url");
    const resetUrl = `${config.frontendOrigin.replace(/\/$/, "")}/pages/auth/reset-password.html#token=${encodeURIComponent(rawToken)}`;
    await pool.query(`
      INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, now() + interval '30 minutes')
    `, [result.rows[0].id, hash(rawToken)]);
    try {
      await email.send({
        to: emailAddress,
        subject: "EdTech password reset",
        text: `Reset your EdTech password within 30 minutes:\n${resetUrl}`,
      });
    } catch (error) {
      logger.error("Password reset email delivery failed.", {
        code: safeDeliveryErrorCode(error),
      });
    }
    return { delivered: true, rawToken: config.nodeEnv === "production" ? undefined : rawToken };
  }

  async function confirmPasswordReset(token, password) {
    if (!validatePassword(password)) {
      throw Object.assign(new Error("Password must contain 12 to 128 characters."), { status: 400, code: "WEAK_PASSWORD" });
    }
    if (typeof token !== "string" || token.length < 32) {
      throw Object.assign(new Error("Reset token is invalid."), { status: 400, code: "INVALID_RESET_TOKEN" });
    }
    const result = await pool.query(`
      SELECT id, user_id FROM password_reset_tokens
      WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()
      LIMIT 1
    `, [hash(token)]);
    if (!result.rows.length) {
      throw Object.assign(new Error("Reset token is invalid or expired."), { status: 400, code: "INVALID_RESET_TOKEN" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE users SET password_hash=$2, failed_login_attempts=0, locked_until=NULL, updated_at=now() WHERE id=$1",
        [result.rows[0].user_id, passwordHash],
      );
      await client.query(
        "UPDATE password_reset_tokens SET used_at=now() WHERE id=$1",
        [result.rows[0].id],
      );
      await client.query(
        "UPDATE user_sessions SET revoked_at=now(), updated_at=now() WHERE user_id=$1",
        [result.rows[0].user_id],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function requireMembership(request) {
    const session = await getSession(request);
    if (!session) return null;
    session.memberships = await getMemberships(session.user_id);
    return session;
  }

  function csrfSafe(request) {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return true;
    if (request.path === "/api/v1/auth/sessions") return true;
    if (request.path === "/api/v1/auth/password-reset/request") return true;
    if (request.path === "/api/v1/auth/password-reset/confirm") return true;
    if (request.path === "/api/v1/auth/register") return true;
    if (request.path === "/api/v1/auth/register-organisation") return true;
    if (request.path === "/api/v1/invitations/preview") return true;
    if (request.path === "/api/v1/memberships/invitations/accept") return true;
    return csrfTokenValid(request);
  }

  function csrfTokenValid(request) {
    const cookies = parseCookies(request.headers.cookie);
    const supplied = cookies.get(CSRF_COOKIE);
    const header = String(request.headers["x-csrf-token"] || "");
    if (!supplied || supplied.length !== header.length) return false;
    return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(header));
  }

  return {
    SESSION_COOKIE,
    CSRF_COOKIE,
    getSession,
    getMemberships,
    setSessionCookies,
    register,
    startSession,
    requestEmailVerification,
    confirmEmailVerification,
    login,
    logout,
    logoutAll,
    requestPasswordReset,
    confirmPasswordReset,
    requireMembership,
    csrfSafe,
    csrfTokenValid,
  };
}
