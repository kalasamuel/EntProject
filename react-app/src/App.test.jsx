import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "./context/LanguageContext.jsx";
import { DashboardPage } from "./pages/InstructorPages.jsx";
import { DashboardPage as OrganisationDashboardPage } from "./pages/OrganisationPages.jsx";
import { vi } from "vitest";
import "@testing-library/jest-dom/vitest";

describe("EdTech dashboard pages", () => {
  it("renders the instructor dashboard route content", () => {
    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/pages/instructor/dashboard.html"]}>
          <DashboardPage currentPath="/pages/instructor/dashboard.html" />
        </MemoryRouter>
      </LanguageProvider>
    );

    expect(screen.getByText(/Good Morning/i)).toBeInTheDocument();
  });

  it("renders the organisation dashboard route content", () => {
    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/pages/organisation/dashboard.html"]}>
          <OrganisationDashboardPage currentPath="/pages/organisation/dashboard.html" />
        </MemoryRouter>
      </LanguageProvider>
    );

    expect(
      screen.getByRole("heading", { name: /Organisation Overview/i })
    ).toBeInTheDocument();
  });

  it("greets the instructor and names the organisation from the signed-in account", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path) => {
      const payloads = {
        "/api/v1/auth/session": { user: { id: "u1", name: "Peter Okello" }, memberships: [] },
        "/api/v1/organisations": { organisations: [{ id: "org-1", name: "Mukono Youth Centre" }] },
      };
      const payload = payloads[path] || {};
      return { ok: true, status: 200, json: async () => payload };
    }));
    render(
      <LanguageProvider>
        <MemoryRouter>
          <DashboardPage currentPath="/pages/instructor/dashboard.html" />
          <OrganisationDashboardPage currentPath="/pages/organisation/dashboard.html" />
        </MemoryRouter>
      </LanguageProvider>
    );

    expect(await screen.findByRole("heading", { name: "Good Morning, Peter" })).toBeInTheDocument();
    expect(await screen.findByText("Mukono Youth Centre")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
