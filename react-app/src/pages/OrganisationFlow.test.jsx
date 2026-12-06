import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { RegisterPage, ResetPasswordPage, VerifyEmailPage } from "./AuthPages.jsx";
import { SettingsPage } from "./OrganisationPages.jsx";
import { NotificationBell } from "../components/SiteHeaders.jsx";

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

const plans = [
  { id: "free", name: "Free", priceLabel: "Free", limits: { instructors: 2, learners: 30, classes: 2 } },
  { id: "standard", name: "Standard", priceLabel: "Billing not enabled yet", limits: { instructors: 10, learners: 300, classes: null } },
];

// Answers fetch calls by "METHOD path" so each test can describe the API it needs.
function routeFetch(routes) {
  return vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return typeof handler === "function" ? handler(options) : handler;
  });
}

function renderAt(url, element) {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/pages/auth/register.html" element={element} />
          <Route path="/pages/organisation/settings.html" element={<p>Settings landing</p>} />
          <Route path="/pages/instructor/dashboard.html" element={<p>Instructor landing</p>} />
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("organisation signup", () => {
  it("creates the organisation on the chosen plan and opens settings", async () => {
    let sent;
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/plans": jsonResponse({ plans }),
      "POST /api/v1/auth/register-organisation": (options) => {
        sent = JSON.parse(options.body);
        return jsonResponse({ organisation: { id: "org-1" } }, 201);
      },
    }));
    renderAt("/pages/auth/register.html", <RegisterPage />);

    fireEvent.click(await screen.findByRole("radio", { name: /Standard/ }));
    fireEvent.change(screen.getByLabelText("Organisation name"), { target: { value: "Mukono Youth Centre" } });
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ruth" } });
    fireEvent.change(screen.getByLabelText("Email", { selector: "#org-email" }), { target: { value: "ruth@example.org" } });
    fireEvent.change(screen.getByLabelText("Password", { selector: "#org-password" }), { target: { value: "CorrectHorseBattery!" } });
    fireEvent.change(screen.getByLabelText("Confirm password", { selector: "#org-confirm" }), { target: { value: "CorrectHorseBattery!" } });
    const form = screen.getByRole("button", { name: "Create organisation" }).closest("form");
    form.querySelectorAll("input[type=checkbox]").forEach((box) => fireEvent.click(box));
    fireEvent.submit(form);

    expect(await screen.findByText("Settings landing")).toBeInTheDocument();
    expect(sent).toMatchObject({
      organisationName: "Mukono Youth Centre",
      planId: "standard",
      termsAccepted: true,
      privacyAccepted: true,
    });
  });
});

describe("invitation links", () => {
  it("lets a new instructor create an account from the link", async () => {
    let accepted;
    let preview;
    vi.stubGlobal("fetch", routeFetch({
      "POST /api/v1/invitations/preview": (options) => {
        preview = JSON.parse(options.body);
        return jsonResponse({
        invitation: { email: "teacher@example.org", role: "instructor", organisationName: "Mukono Youth Centre", accountExists: false },
        });
      },
      "POST /api/v1/memberships/invitations/accept": (options) => {
        accepted = JSON.parse(options.body);
        return jsonResponse({ memberships: [{ role: "instructor" }] }, 201);
      },
    }));
    renderAt("/pages/auth/register.html#invite=token-123", <RegisterPage />);

    expect(await screen.findByRole("heading", { name: "Join Mukono Youth Centre" })).toBeInTheDocument();
    expect(preview).toEqual({ token: "token-123" });
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Peter" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "CorrectHorseBattery!" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "CorrectHorseBattery!" } });
    const form = screen.getByRole("button", { name: "Accept invitation" }).closest("form");
    form.querySelectorAll("input[type=checkbox]").forEach((box) => fireEvent.click(box));
    fireEvent.submit(form);

    expect(await screen.findByText("Instructor landing")).toBeInTheDocument();
    expect(accepted).toMatchObject({ token: "token-123", name: "Peter", termsAccepted: true });
  });

  it("explains when a link no longer works", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "POST /api/v1/invitations/preview": jsonResponse({ error: "This invitation is invalid, expired or already used." }, 404),
    }));
    renderAt("/pages/auth/register.html?invite=old", <RegisterPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("expired or already used");
  });
});

describe("organisation settings", () => {
  it("shows plan usage and returns a copyable link for each invited instructor", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/organisations": jsonResponse({ organisations: [{ id: "org-1", name: "Mukono Youth Centre" }] }),
      "GET /api/v1/organisations/org-1/settings": jsonResponse({ organisation: { id: "org-1", name: "Mukono Youth Centre" }, settings: {} }),
      "GET /api/v1/organisations/org-1/members": jsonResponse({ members: [] }),
      "GET /api/v1/plans": jsonResponse({ plans }),
      "GET /api/v1/organisations/org-1/subscription": jsonResponse({
        subscription: { plan: plans[0] },
        usage: { instructors: 1, learners: 4, classes: 0 },
      }),
      "GET /api/v1/organisations/org-1/invitations?role=instructor": jsonResponse({ invitations: [] }),
      "POST /api/v1/organisations/org-1/invitations": jsonResponse({
        results: [
          { email: "a@example.org", inviteUrl: "http://localhost/pages/auth/register.html#invite=abc", delivery: { sent: false } },
          { email: "b@example.org", error: "The Free plan allows 2 instructor seats.", code: "PLAN_LIMIT_EXCEEDED" },
        ],
      }, 201),
    }));
    render(
      <LanguageProvider>
        <MemoryRouter>
          <SettingsPage currentPath="/pages/organisation/settings.html" />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByText("4 of 30")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Instructor emails"), { target: { value: "a@example.org, b@example.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invitations" }));

    expect(await screen.findByLabelText("Invitation link for a@example.org"))
      .toHaveValue("http://localhost/pages/auth/register.html#invite=abc");
    expect(screen.getByText(/Share the link instead/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("The Free plan allows 2 instructor seats.")).toBeInTheDocument());
  });
});

describe("account recovery", () => {
  it("confirms an email verification token", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "POST /api/v1/auth/email-verification/confirm": jsonResponse({ message: "Email address verified." }),
    }));
    renderAt("/pages/auth/verify-email.html#token=valid-token", <VerifyEmailPage />);

    expect(await screen.findByText("Your email address is verified. You can now sign in.")).toBeInTheDocument();
  });

  it("sends a verification token once when React runs the effect twice", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", routeFetch({
      "POST /api/v1/auth/email-verification/confirm": () => {
        calls += 1;
        return calls === 1
          ? jsonResponse({ message: "Email address verified." })
          : jsonResponse({ error: "Verification token is invalid or expired." }, 400);
      },
    }));
    render(
      <StrictMode>
        <LanguageProvider>
          <MemoryRouter initialEntries={["/pages/auth/verify-email.html#token=strict-token"]}>
            <VerifyEmailPage />
          </MemoryRouter>
        </LanguageProvider>
      </StrictMode>,
    );

    expect(await screen.findByRole("heading", { name: "Email verified" })).toBeInTheDocument();
    expect(calls).toBe(1);
  });

  it("submits a matching password reset and shows completion", async () => {
    let submitted;
    vi.stubGlobal("fetch", routeFetch({
      "POST /api/v1/auth/password-reset/confirm": (options) => {
        submitted = JSON.parse(options.body);
        return jsonResponse({ message: "Password updated." });
      },
    }));
    renderAt("/pages/auth/reset-password.html#token=reset-token", <ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "NewSecurePassword123!" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "NewSecurePassword123!" } });
    fireEvent.submit(screen.getByRole("button", { name: "Update password" }).closest("form"));

    expect(await screen.findByText("Your password has been updated and existing sessions were signed out.")).toBeInTheDocument();
    expect(submitted).toEqual({ token: "reset-token", password: "NewSecurePassword123!" });
  });
});

describe("notifications", () => {
  it("loads persisted notifications and marks an item read", async () => {
    const fetchMock = routeFetch({
      "GET /api/v1/notifications": jsonResponse({
        unreadCount: 1,
        notifications: [{
          id: "notification-1",
          title: "Course assigned",
          body: "A course was assigned to you.",
          read_at: null,
          destination: "/pages/learner/my-learning.html",
        }],
      }),
      "PATCH /api/v1/notifications/notification-1/read": jsonResponse({ notification: { id: "notification-1" } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    renderAt("/", <NotificationBell />);

    fireEvent.click(screen.getByRole("button", { name: "0 unread notifications" }));
    expect(await screen.findByText("Course assigned")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1 unread notifications" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Open" }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([path]) =>
      path === "/api/v1/notifications/notification-1/read")).toBe(true));
  });
});
