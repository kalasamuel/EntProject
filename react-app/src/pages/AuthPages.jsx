import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import PageFontLoader from "../components/PageFontLoader.jsx";
import { AuthHeader } from "../components/SiteHeaders.jsx";
import { LocalizedContent } from "../context/LanguageContext.jsx";
import authStyles from "../styles/legacy/pages/auth.css?inline";
import { apiRequest, dashboardFor } from "../lib/api.js";
import { PAYMENT_NOTE, isPaidPlan } from "../lib/subscription.js";
import { UI_LANGUAGES } from "../i18n/languages.js";
import {
  clearOfflineData,
  getOfflineOwnerId,
  hasUnownedOfflineData,
  setOfflineOwnerId,
} from "../offline.js";

function AuthLayout({ backTo = "/", backLabel = "Back to home", children }) {
  const { pathname } = useLocation();
  return (
    <LocalizedContent page={pathname}>
      <>
        <style>{authStyles}</style>
        <PageFontLoader includeCaveat />
        <AuthHeader backTo={backTo} backLabel={backLabel} />
        {children}
      </>
    </LocalizedContent>
  );
}

function DemoFormStatus({ submitted, children }) {
  return (
    <p
      className={`form-status${submitted ? "" : " is-hidden"}`}
      data-form-status
      role="status"
    >
      {children}
    </p>
  );
}

function readSensitiveParam(searchParams, hash, name) {
  return searchParams.get(name)
    || new URLSearchParams(hash.replace(/^#/, "")).get(name)
    || "";
}

export function LoginPage() {
  const [error, setError] = useState("");
  const navigate = useNavigate();

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const previousOfflineOwner = await getOfflineOwnerId();
      const hasUnownedData = await hasUnownedOfflineData();
      const response = await fetch("/api/v1/auth/sessions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Login failed.");
        return;
      }
      if ((previousOfflineOwner && previousOfflineOwner !== result.user.id)
          || (!previousOfflineOwner && hasUnownedData)) {
        const confirmed = window.confirm(
          previousOfflineOwner
            ? "This device has offline learning data from another account. Switching accounts removes those downloads and unsynchronised activities. Continue?"
            : "This device has offline learning data that cannot be linked to an account. Continuing removes those downloads and unsynchronised activities. Continue?",
        );
        if (!confirmed) {
          try {
            await apiRequest("/api/v1/auth/sessions/current", { method: "DELETE" });
          } catch (logoutError) {
            localStorage.setItem("edtech-local-logout-pending", "true");
            window.dispatchEvent(new Event("edtech-logout-pending"));
            throw logoutError;
          }
          setError("Account switch cancelled. The previous account's offline data was kept.");
          return;
        }
        try {
          await clearOfflineData();
        } catch (clearError) {
          localStorage.setItem("edtech-local-logout-pending", "true");
          window.dispatchEvent(new Event("edtech-logout-pending"));
          throw clearError;
        }
      }
      await setOfflineOwnerId(result.user.id);
      navigate(dashboardFor(result.memberships));
    } catch {
      setError("Unable to contact the authentication service.");
    }
  }

  return (
    <AuthLayout>
      <main className="auth-shell">
        <section className="auth-card">
          <span className="eyebrow">Sign in</span>
          <h1>Welcome Back</h1>
          <p>Continue building your digital confidence.</p>
          <form className="auth-form" data-login-form onSubmit={handleSubmit}>
            <div className="form-field">
              <label className="form-label" htmlFor="login-email">
                Email address
              </label>
              <input
                className="form-control"
                id="login-email"
                type="email"
                name="email"
                required
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="login-password">
                Password
              </label>
              <input
                className="form-control"
                id="login-password"
                type="password"
                name="password"
                required
              />
            </div>
            <div className="check-row">
              <label>
                <input type="checkbox" /> Remember me
              </label>
              <Link to="/pages/auth/forgot-password.html">
                Forgot password?
              </Link>
            </div>
            {error && <p className="form-status" role="alert">{error}</p>}
            <button className="btn btn-primary" type="submit">
              Login
            </button>
          </form>
          <p className="auth-footer">
            Don’t have an account?{" "}
            <Link to="/pages/auth/register.html">Join Us</Link>
          </p>
        </section>
        <aside className="auth-support">
          <span className="eyebrow">YigaTech</span>
          <h2>Learn in a way that feels close to home.</h2>
          <p>Short lessons, practical activities and English and Luganda support.</p>
          <ul>
            <li>
              <i className="fas fa-check-circle" aria-hidden="true" /> Practical
              digital skills
            </li>
            <li>
              <i className="fas fa-check-circle" aria-hidden="true" /> Clear
              learning paths
            </li>
            <li>
              <i className="fas fa-check-circle" aria-hidden="true" /> Progress
              you can see
            </li>
          </ul>
        </aside>
      </main>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const inviteToken = readSensitiveParam(searchParams, hash, "invite");
  if (inviteToken) return <AcceptInvitationPage token={inviteToken} />;
  return <JoinPage />;
}

function JoinPage() {
  const [learnerSubmitted, setLearnerSubmitted] = useState(false);
  const [registerError, setRegisterError] = useState("");
  const [verificationUrl, setVerificationUrl] = useState("");

  async function handleLearnerRegistration(event) {
    event.preventDefault();
    setRegisterError("");
    setVerificationUrl("");
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirmPassword")) {
      setRegisterError("Passwords do not match.");
      return;
    }
    try {
      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          termsAccepted: form.get("terms") === "on",
          privacyAccepted: form.get("privacy") === "on",
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setRegisterError(result.error || "Registration failed.");
        return;
      }
      if (result.verification?.token) {
        setVerificationUrl(`/pages/auth/verify-email.html#token=${encodeURIComponent(result.verification.token)}`);
      }
      setLearnerSubmitted(true);
    } catch {
      setRegisterError("Unable to contact the registration service.");
    }
  }

  return (
    <AuthLayout>
      <main className="page-main">
        <div className="section-heading">
          <span className="eyebrow">Join YigaTech</span>
          <h1>Choose your path</h1>
          <p>
            Start learning as an individual, or set up your organisation and
            invite your instructors.
          </p>
        </div>
        <div className="auth-options">
          <section className="card">
            <div className="icon-container icon-container-yellow">
              <i className="fas fa-user" aria-hidden="true" />
            </div>
            <h2>Learner registration</h2>
            <form
              data-registration-form
              onSubmit={handleLearnerRegistration}
            >
              <div className="form-field">
                <label className="form-label" htmlFor="learner-name">
                  Full name
                </label>
                <input className="form-control" id="learner-name" name="name" required />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="learner-email">
                  Email
                </label>
                <input
                  className="form-control"
                  id="learner-email"
                  type="email"
                  name="email"
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="learner-password">
                  Password
                </label>
                <input
                  className="form-control"
                  id="learner-password"
                  type="password"
                  name="password"
                  minLength="12"
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="learner-confirm">
                  Confirm password
                </label>
                <input
                  className="form-control"
                  id="learner-confirm"
                  type="password"
                  name="confirmPassword"
                  minLength="12"
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="learner-language">
                  Preferred language
                </label>
                <select className="select-control" id="learner-language">
                  {UI_LANGUAGES.map((option) => (
                    <option key={option.code} value={option.code}>{option.name}</option>
                  ))}
                </select>
              </div>
              <button className="btn btn-primary" type="submit">
                Create learner profile
              </button>
              <label>
                <input type="checkbox" name="terms" required /> I accept the terms
              </label>
              <label>
                <input type="checkbox" name="privacy" required /> I accept the privacy notice
              </label>
              {registerError && <p className="form-status" role="alert">{registerError}</p>}
              <DemoFormStatus submitted={learnerSubmitted}>
                Account created. Check your email to verify your address.
                {verificationUrl && (
                  <> <Link to={verificationUrl}>Verify email</Link></>
                )}
              </DemoFormStatus>
            </form>
          </section>
          <OrganisationSignup />
        </div>
      </main>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [resetUrl, setResetUrl] = useState("");

  async function handleRecovery(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest("/api/v1/auth/password-reset/request", {
        method: "POST",
        body: { email: form.get("email") },
      });
      if (result.delivery?.token) {
        setResetUrl(`/pages/auth/reset-password.html#token=${encodeURIComponent(result.delivery.token)}`);
      }
      setSubmitted(true);
    } catch (requestError) {
      setError(requestError.message || "Unable to request password recovery.");
    }
  }

  return (
    <AuthLayout
      backTo="/pages/auth/login.html"
      backLabel="Back to login"
    >
      <main className="auth-shell">
        <section className="auth-card">
          <div className="icon-container icon-container-yellow">
            <i className="fas fa-lock" aria-hidden="true" />
          </div>
          <h1>Forgot your password?</h1>
          <p>
            Enter your email address to request password recovery.
          </p>
          <form
            className="auth-form"
            data-demo-form
            onSubmit={handleRecovery}
          >
            <div className="form-field">
              <label className="form-label" htmlFor="recovery-email">
                Email address
              </label>
              <input
                className="form-control"
                id="recovery-email"
                type="email"
                name="email"
                required
              />
            </div>
            <button className="btn btn-primary" type="submit">
              Continue
            </button>
            {error && <p className="form-status" role="alert">{error}</p>}
            <DemoFormStatus submitted={submitted}>
              If an account exists, recovery instructions will be sent if email delivery is available.
              {resetUrl && <> <Link to={resetUrl}>Continue password reset</Link></>}
            </DemoFormStatus>
          </form>
          <p className="auth-footer">
            <Link to="/pages/auth/login.html">Return to login</Link>
          </p>
        </section>
      </main>
    </AuthLayout>
  );
}

// A verification token works once. Sharing the request per token stops a second
// run of the effect (React StrictMode in development) from using it up twice.
const emailVerifications = new Map();
function confirmEmail(token) {
  if (!emailVerifications.has(token)) {
    emailVerifications.set(token, apiRequest("/api/v1/auth/email-verification/confirm", {
      method: "POST",
      body: { token },
    }));
  }
  return emailVerifications.get(token);
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const token = readSensitiveParam(searchParams, hash, "token");
  const [status, setStatus] = useState(token ? "verifying" : "invalid");
  const [error, setError] = useState(token ? "" : "The verification link is missing its token.");

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    confirmEmail(token)
      .then(() => active && setStatus("verified"))
      .catch((requestError) => {
        if (!active) return;
        setStatus("invalid");
        setError(requestError.message || "Email verification failed.");
      });
    return () => { active = false; };
  }, [token]);

  return (
    <AuthLayout backTo="/pages/auth/login.html" backLabel="Back to login">
      <main className="auth-shell">
        <section className="auth-card">
          <span className="eyebrow">Email verification</span>
          <h1>{status === "verified" ? "Email verified" : "Verify your email"}</h1>
          {status === "verifying" && <p role="status">Verifying your email address...</p>}
          {status === "invalid" && <p role="alert">{error}</p>}
          {status === "verified" && (
            <>
              <p>Your email address is verified. You can now sign in.</p>
              <Link className="btn btn-primary" to="/pages/auth/login.html">Continue to login</Link>
            </>
          )}
        </section>
      </main>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const token = readSensitiveParam(searchParams, hash, "token");
  const [error, setError] = useState(token ? "" : "The password reset link is missing its token.");
  const [complete, setComplete] = useState(false);

  async function handleReset(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirmPassword")) {
      setError("Passwords do not match.");
      return;
    }
    try {
      await apiRequest("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        body: { token, password: form.get("password") },
      });
      setComplete(true);
    } catch (requestError) {
      setError(requestError.message || "Password reset failed.");
    }
  }

  return (
    <AuthLayout backTo="/pages/auth/login.html" backLabel="Back to login">
      <main className="auth-shell">
        <section className="auth-card">
          <span className="eyebrow">Password recovery</span>
          <h1>Choose a new password</h1>
          {complete ? (
            <>
              <p>Your password has been updated and existing sessions were signed out.</p>
              <Link className="btn btn-primary" to="/pages/auth/login.html">Continue to login</Link>
            </>
          ) : (
            <form className="auth-form" onSubmit={handleReset}>
              <div className="form-field">
                <label className="form-label" htmlFor="reset-password">New password</label>
                <input className="form-control" id="reset-password" name="password" type="password" minLength="12" maxLength="128" required />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="reset-confirm-password">Confirm new password</label>
                <input className="form-control" id="reset-confirm-password" name="confirmPassword" type="password" minLength="12" maxLength="128" required />
              </div>
              {error && <p role="alert" className="form-status">{error}</p>}
              <button className="btn btn-primary" type="submit" disabled={!token}>Update password</button>
            </form>
          )}
        </section>
      </main>
    </AuthLayout>
  );
}

function describeLimit(value, singular, plural) {
  if (value === null || value === undefined) return `Unlimited ${plural}`;
  return `${value} ${value === 1 ? singular : plural}`;
}

export function PlanChoices({ plans, value, onChange, name = "planId" }) {
  return (
    <fieldset className="plan-choices" style={{ border: 0, padding: 0, display: "grid", gap: "8px" }}>
      <legend className="form-label">Plan</legend>
      {plans.map((plan) => (
        <label
          key={plan.id}
          className={`card${value === plan.id ? " card-yellow" : ""}`}
          style={{ display: "flex", gap: "12px", alignItems: "flex-start", padding: "12px", cursor: "pointer" }}
        >
          <input
            type="radio"
            name={name}
            value={plan.id}
            checked={value === plan.id}
            onChange={() => onChange(plan.id)}
          />
          <span>
            <strong>{plan.name}</strong> <span className="tag">{plan.priceLabel}</span>
            <br />
            <small>
              {describeLimit(plan.limits.instructors, "instructor", "instructors")},{" "}
              {describeLimit(plan.limits.learners, "student", "students")},{" "}
              {describeLimit(plan.limits.classes, "class", "classes")}
            </small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function OrganisationSignup() {
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [planId, setPlanId] = useState("free");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest("/api/v1/plans")
      .then((payload) => setPlans(payload.plans || []))
      .catch(() => setPlans([]));
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirmPassword")) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiRequest("/api/v1/auth/register-organisation", {
        method: "POST",
        body: {
          organisationName: form.get("organisationName"),
          organisationType: form.get("organisationType"),
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          planId,
          termsAccepted: form.get("terms") === "on",
          privacyAccepted: form.get("privacy") === "on",
        },
      });
      navigate(result.verification?.token
        ? `/pages/auth/verify-email.html?token=${encodeURIComponent(result.verification.token)}`
        : "/pages/organisation/settings.html");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card card-blue">
      <div className="icon-container icon-container-blue">
        <i className="fas fa-building" aria-hidden="true" />
      </div>
      <h2>Organisation sign up</h2>
      <form data-organisation-signup onSubmit={handleSubmit}>
        <div className="form-field">
          <label className="form-label" htmlFor="org-name">Organisation name</label>
          <input className="form-control" id="org-name" name="organisationName" minLength="2" required />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="org-type">Organisation type</label>
          <select className="select-control" id="org-type" name="organisationType" defaultValue="school">
            <option value="school">School</option>
            <option value="ngo">NGO</option>
            <option value="training_centre">Training centre</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="contact-person">Your name</label>
          <input className="form-control" id="contact-person" name="name" required />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="org-email">Email</label>
          <input className="form-control" id="org-email" type="email" name="email" required />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="org-password">Password</label>
          <input className="form-control" id="org-password" type="password" name="password" minLength="12" required />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor="org-confirm">Confirm password</label>
          <input className="form-control" id="org-confirm" type="password" name="confirmPassword" minLength="12" required />
        </div>
        {plans.length > 0 && <PlanChoices plans={plans} value={planId} onChange={setPlanId} />}
        {isPaidPlan(plans.find((plan) => plan.id === planId)) && (
          <p className="form-status" data-payment-note>{PAYMENT_NOTE}</p>
        )}
        <label>
          <input type="checkbox" name="terms" required /> I accept the terms
        </label>
        <label>
          <input type="checkbox" name="privacy" required /> I accept the privacy notice
        </label>
        {error && <p className="form-status" role="alert">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Creating organisation..." : "Create organisation"}
        </button>
      </form>
    </section>
  );
}

const roleLabels = {
  learner: "a student",
  instructor: "an instructor",
  organisation_admin: "an organisation administrator",
};

function AcceptInvitationPage({ token }) {
  const navigate = useNavigate();
  const [invitation, setInvitation] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest("/api/v1/invitations/preview", {
      method: "POST",
      body: { token },
    })
      .then((payload) => setInvitation(payload.invitation))
      .catch((requestError) => setLoadError(requestError.message));
  }, [token]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    if (!invitation.accountExists && form.get("password") !== form.get("confirmPassword")) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiRequest("/api/v1/memberships/invitations/accept", {
        method: "POST",
        body: invitation.accountExists
          ? { token, password: form.get("password") }
          : {
            token,
            name: form.get("name"),
            password: form.get("password"),
            termsAccepted: form.get("terms") === "on",
            privacyAccepted: form.get("privacy") === "on",
          },
      });
      navigate(result.verification?.token
        ? `/pages/auth/verify-email.html#token=${encodeURIComponent(result.verification.token)}`
        : dashboardFor(result.memberships.map((membership) => ({ role: membership.role }))));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <main className="auth-shell">
        <section className="auth-card">
          <span className="eyebrow">Invitation</span>
          {!invitation && !loadError && <p role="status">Checking your invitation...</p>}
          {loadError && (
            <>
              <h1>Invitation unavailable</h1>
              <p role="alert">{loadError}</p>
              <p>Ask the person who invited you to send a new link.</p>
            </>
          )}
          {invitation && (
            <>
              <h1>Join {invitation.organisationName}</h1>
              <p>
                You have been invited as {roleLabels[invitation.role] || invitation.role} with{" "}
                <strong>{invitation.email}</strong>.
              </p>
              <form className="auth-form" data-accept-invitation onSubmit={handleSubmit}>
                {invitation.accountExists ? (
                  <p>You already have an account. Enter your password to accept.</p>
                ) : (
                  <div className="form-field">
                    <label className="form-label" htmlFor="invite-name">Full name</label>
                    <input className="form-control" id="invite-name" name="name" required />
                  </div>
                )}
                <div className="form-field">
                  <label className="form-label" htmlFor="invite-password">Password</label>
                  <input
                    className="form-control"
                    id="invite-password"
                    type="password"
                    name="password"
                    minLength={invitation.accountExists ? undefined : 12}
                    required
                  />
                </div>
                {!invitation.accountExists && (
                  <>
                    <div className="form-field">
                      <label className="form-label" htmlFor="invite-confirm">Confirm password</label>
                      <input className="form-control" id="invite-confirm" type="password" name="confirmPassword" minLength="12" required />
                    </div>
                    <label>
                      <input type="checkbox" name="terms" required /> I accept the terms
                    </label>
                    <label>
                      <input type="checkbox" name="privacy" required /> I accept the privacy notice
                    </label>
                  </>
                )}
                {error && <p className="form-status" role="alert">{error}</p>}
                <button className="btn btn-primary" type="submit" disabled={submitting}>
                  {submitting ? "Joining..." : "Accept invitation"}
                </button>
              </form>
            </>
          )}
        </section>
      </main>
    </AuthLayout>
  );
}
