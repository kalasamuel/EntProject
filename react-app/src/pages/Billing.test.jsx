import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { SubscriptionsPage } from "./AdminPages.jsx";
import { RegisterPage } from "./AuthPages.jsx";
import { SettingsPage } from "./OrganisationPages.jsx";

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function routeFetch(routes) {
  return vi.fn(async (path, options = {}) => {
    const key = `${options.method || "GET"} ${path}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return typeof handler === "function" ? handler(options) : handler;
  });
}

function renderPage(element) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{element}</MemoryRouter>
    </LanguageProvider>,
  );
}

const plans = [
  { id: "free", name: "Free trial", priceLabel: "Free", annualPriceUgx: null, limits: { instructors: 2, learners: 30, classes: 2 } },
  { id: "small", name: "Small", priceLabel: "UGX 1,000,000 a year", annualPriceUgx: 1000000, limits: { instructors: 5, learners: 100, classes: null } },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("billing", () => {
  it("tells an organisation choosing a paid plan how payment works", async () => {
    vi.stubGlobal("fetch", routeFetch({ "GET /api/v1/plans": jsonResponse({ plans }) }));
    const { container } = renderPage(<RegisterPage />);
    await screen.findByRole("radio", { name: /Small/ });
    expect(container.querySelector("[data-payment-note]")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Small/ }));
    expect(container.querySelector("[data-payment-note]")).toHaveTextContent("Paid plans start once the payment is recorded.");
  });

  it("shows an unpaid plan as waiting, with the free limits in use", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/organisations": jsonResponse({ organisations: [{ id: "org-1", name: "Mukono Youth Centre" }] }),
      "GET /api/v1/organisations/org-1/settings": jsonResponse({ organisation: { id: "org-1", name: "Mukono Youth Centre" }, settings: {} }),
      "GET /api/v1/organisations/org-1/members": jsonResponse({ members: [] }),
      "GET /api/v1/plans": jsonResponse({ plans }),
      "GET /api/v1/organisations/org-1/subscription": jsonResponse({
        subscription: { plan: plans[1], effectivePlan: plans[0], status: "pending_payment", kind: "standard", currentPeriodEnd: null, requestedPlan: null },
        usage: { instructors: 1, learners: 4, classes: 0 },
      }),
      "GET /api/v1/organisations/org-1/invitations?role=instructor": jsonResponse({ invitations: [] }),
    }));
    const { container } = renderPage(<SettingsPage currentPath="/pages/organisation/settings.html" />);

    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
    expect(container.querySelector("[data-plan-status]")).toHaveTextContent("Status: Waiting for payment");
    expect(screen.getByText("Your organisation uses the Free trial limits until the Small plan is paid for.")).toBeInTheDocument();
  });

  it("lets a platform admin record a payment and give demo access", async () => {
    let subscriptions = [
      {
        organisationId: "org-1",
        organisationName: "Mukono Youth Centre",
        subscription: { plan: plans[1], status: "pending_payment", kind: "standard", currentPeriodEnd: null, requestedPlan: null },
        lastPayment: null,
      },
      {
        organisationId: "org-2",
        organisationName: "Jinja Skills Hub",
        subscription: { plan: plans[0], status: "active", kind: "standard", currentPeriodEnd: null, requestedPlan: null },
        lastPayment: null,
      },
    ];
    const sent = [];
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/admin/subscriptions": () => jsonResponse({ subscriptions, plans }),
      "POST /api/v1/admin/organisations/org-1/payments": (options) => {
        sent.push(JSON.parse(options.body));
        const subscription = { plan: plans[1], status: "active", kind: "standard", currentPeriodEnd: "2027-12-07T10:00:00Z", requestedPlan: null };
        subscriptions = [{ ...subscriptions[0], subscription, lastPayment: { amountUgx: 1000000, method: "mobile_money", paidAt: "2026-12-07T10:00:00Z" } }, subscriptions[1]];
        return jsonResponse({ subscription }, 201);
      },
      "POST /api/v1/admin/organisations/org-2/demo": (options) => {
        sent.push(JSON.parse(options.body));
        return jsonResponse({ subscription: { plan: plans[1], status: "active", kind: "demo", currentPeriodEnd: "2027-01-06T10:00:00Z" } });
      },
    }));
    renderPage(<SubscriptionsPage currentPath="/pages/admin/subscriptions.html" />);

    const waiting = (await screen.findByText("Mukono Youth Centre", { selector: "td" })).closest("tr");
    expect(waiting).toHaveTextContent("Waiting for payment");

    const payment = screen.getByRole("form", { name: "Record a payment" });
    expect(within(payment).queryByRole("option", { name: /Free trial/ })).toBeNull();
    fireEvent.change(within(payment).getByLabelText("Organisation"), { target: { value: "org-1" } });
    fireEvent.change(within(payment).getByLabelText("Plan"), { target: { value: "small" } });
    expect(within(payment).getByLabelText("Amount paid (UGX)")).toHaveValue(1000000);
    fireEvent.change(within(payment).getByLabelText("Receipt or transaction number"), { target: { value: "MM-42" } });
    fireEvent.click(within(payment).getByRole("button", { name: "Record payment" }));
    expect(await within(payment).findByRole("status")).toHaveTextContent("Payment recorded. Mukono Youth Centre is on the Small plan until 07 Dec 2027.");
    expect(await screen.findByText("UGX 1,000,000, Mobile money, 07 Dec 2026")).toBeInTheDocument();

    const demo = screen.getByRole("form", { name: "Give demo access" });
    fireEvent.change(within(demo).getByLabelText("Organisation"), { target: { value: "org-2" } });
    fireEvent.change(within(demo).getByLabelText("Plan"), { target: { value: "small" } });
    fireEvent.change(within(demo).getByLabelText("Number of days (1 to 90)"), { target: { value: "30" } });
    fireEvent.click(within(demo).getByRole("button", { name: "Give demo access" }));
    expect(await within(demo).findByRole("status")).toHaveTextContent("Jinja Skills Hub can use the Small plan until 06 Jan 2027.");

    expect(sent).toEqual([
      { planId: "small", amountUgx: 1000000, method: "mobile_money", reference: "MM-42" },
      { planId: "small", days: 30 },
    ]);
  });
});
