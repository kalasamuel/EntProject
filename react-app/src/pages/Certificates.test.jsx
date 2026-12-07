import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider } from "../context/LanguageContext.jsx";
import { CertificatesPage as LearnerCertificatesPage } from "./LearnerPages.jsx";
import { CertificatesPage as OrganisationCertificatesPage } from "./OrganisationPages.jsx";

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("certificates", () => {
  it("tells a learner with no certificate how to earn one", async () => {
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/certificates/me": jsonResponse({ certificates: [] }),
    }));
    renderPage(<LearnerCertificatesPage currentPath="/pages/learner/certificates.html" />);
    const empty = (await screen.findByRole("heading", { name: "No certificates yet" })).closest("[data-certificate-empty]");
    expect(within(empty).getByText("passed the course assessment,")).toBeInTheDocument();
    expect(within(empty).getByRole("link", { name: "Go to your assessments" }))
      .toHaveAttribute("href", "/pages/learner/assessment.html");
  });

  it("lets an organisation admin issue a certificate and explains a refusal", async () => {
    let certificates = [];
    const issued = [];
    vi.stubGlobal("fetch", routeFetch({
      "GET /api/v1/organisations": jsonResponse({ organisations: [{ id: "org-1", name: "Mukono Youth Centre" }] }),
      "GET /api/v1/organisations/org-1/certificates": () => jsonResponse({ certificates }),
      "GET /api/v1/organisations/org-1/members": jsonResponse({
        members: [
          { id: "s1", email: "amina@example.org", display_name: "Amina", role: "learner", membership_status: "active" },
          { id: "s2", email: "peter@example.org", display_name: "Peter", role: "learner", membership_status: "active" },
          { id: "t1", email: "teacher@example.org", display_name: "Teacher", role: "instructor", membership_status: "active" },
        ],
      }),
      "GET /api/v1/classes/course-options?organisationId=org-1": jsonResponse({
        courses: [{ id: "course-1", title: "Digital Safety", ownership: "platform" }],
      }),
      "POST /api/v1/certificates/issuances": (options) => {
        const body = JSON.parse(options.body);
        issued.push(body);
        if (body.learnerId === "s2") return jsonResponse({ error: "Learner does not meet configured certificate eligibility." }, 409);
        certificates = [{ id: "cert-1", status: "valid", courseTitle: "Digital Safety", learnerName: "Amina", certificateNumber: "EDT-2026-AB12", verificationCode: "abc", issuedAt: "2026-12-07T10:00:00Z" }];
        return jsonResponse({ certificate: { id: "cert-1" } }, 201);
      },
    }));
    renderPage(<OrganisationCertificatesPage currentPath="/pages/organisation/certificates.html" />);

    const form = await screen.findByRole("form", { name: "Issue a certificate" });
    await within(form).findByRole("option", { name: "Amina (amina@example.org)" });
    expect(within(form).queryByRole("option", { name: /Teacher/ })).toBeNull();
    await within(form).findByRole("option", { name: "Digital Safety" });

    fireEvent.change(within(form).getByLabelText("Learner"), { target: { value: "s2" } });
    fireEvent.change(within(form).getByLabelText("Course"), { target: { value: "course-1" } });
    fireEvent.click(within(form).getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText("This learner has not finished the course yet, so a certificate cannot be issued.")).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText("Learner"), { target: { value: "s1" } });
    fireEvent.change(within(form).getByLabelText("Course"), { target: { value: "course-1" } });
    fireEvent.click(within(form).getByRole("button", { name: "Issue certificate" }));
    expect(await screen.findByText("Certificate issued to Amina.")).toBeInTheDocument();
    expect(await screen.findByText("Amina · EDT-2026-AB12")).toBeInTheDocument();
    expect(issued.at(-1)).toEqual({ organisationId: "org-1", learnerId: "s1", courseId: "course-1", achievementType: "completion" });
  });
});
