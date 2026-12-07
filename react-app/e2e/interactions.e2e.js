import { expect, test } from "@playwright/test";

const catalogue = [
  ["Digital Foundations", "beginner", "For anyone who is new to computers."],
  ["Files and Productivity", "beginner", "Stop losing your documents."],
  ["Internet and Communication", "beginner", "Use the internet with confidence."],
  ["Digital Safety", "intermediate", "Keep your phone, mobile money and online accounts safe."],
  ["Digital Problem Solving", "intermediate", "Put your skills to work on real tasks."],
].map(([title, difficulty, description], index) => ({
  id: `course-${index}`, title, difficulty, description, objectives: [], languages: ["en", "lg"],
  duration: "About 5 weeks, one lesson a week", moduleCount: 2, lessonCount: 5,
}));

test("catalogue filters, course routing, and landing modal work together", async ({
  page,
}) => {
  await page.route("**/api/v1/public/courses", (route) => route.fulfill({ json: { courses: catalogue } }));
  await page.goto("/pages/public/courses.html");
  await expect(page.locator("[data-course-card]")).toHaveCount(5);
  await page.getByRole("searchbox", { name: "Search courses" }).fill("mobile money");
  await expect(page.locator("[data-course-card]")).toHaveCount(1);
  await expect(page.locator("[data-course-card]")).toContainText("Digital Safety");
  await page.getByRole("searchbox", { name: "Search courses" }).fill("");
  await page.getByRole("combobox", { name: "Level" }).selectOption("intermediate");
  await expect(page.locator("[data-course-card]")).toHaveCount(2);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator("[data-course-card]")).toHaveCount(5);
  await expect(page.getByRole("link", { name: "View course" }).first())
    .toHaveAttribute("href", "/pages/public/course-detail.html?course=course-0");

  await page.goto("/");
  await page.getByRole("button", { name: /introduction|video/i }).click();
  await expect(page.locator("[data-video-modal]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-video-modal]")).toHaveCount(0);
});

// Signing in with a real account is covered by e2e/roles.workflow.js.
test("learner tabs and assessment feedback update", async ({
  page,
}) => {
  await page.goto("/pages/learner/my-learning.html");
  await page.locator('[data-tab="completed"]').click();
  await expect(page.locator('[data-tab-panel="completed"]')).toBeVisible();
  await expect(page.locator('[data-tab-panel="completed"]')).toContainText("No completed courses are recorded yet.");

  await page.goto("/pages/learner/lesson.html");
  await page.getByRole("button", { name: "Screen" }).click();
  await expect(page.locator("[data-exercise-feedback]")).toContainText("Not quite.");

  await page.goto("/pages/learner/assessment.html");
  await expect(page.getByRole("alert")).toContainText("Assessments could not be loaded.");
});

test("admin user filters work and translations show the lesson review queue", async ({
  page,
}) => {
  const people = [
    { id: "u1", name: "Grace Atim", email: "grace@example.org", status: "active", createdAt: "2026-12-01T10:00:00Z", memberships: [{ organisationName: "Mukono Youth Centre", role: "organisation_admin" }] },
    { id: "u2", name: "Peter Okello", email: "peter@example.org", status: "active", createdAt: "2026-12-02T10:00:00Z", memberships: [{ organisationName: "Mukono Youth Centre", role: "instructor" }] },
  ];
  await page.route("**/api/v1/admin/users?**", (route) => {
    const role = new URL(route.request().url()).searchParams.get("role");
    const users = role ? people.filter((person) => person.memberships.some((item) => item.role === role)) : people;
    return route.fulfill({ json: { total: users.length, users } });
  });
  await page.goto("/pages/admin/users.html");
  await expect(page.locator("[data-admin-row]")).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search users" }).fill("Peter");
  await expect(page.locator("[data-admin-row]")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Search users" }).fill("");
  await page.getByRole("combobox", { name: "Role" }).selectOption("organisation_admin");
  await expect(page.locator("[data-admin-row]")).toHaveCount(1);
  await expect(page.locator("[data-admin-row]")).toContainText("Grace Atim");

  await page.goto("/pages/admin/translations.html");
  await expect(page.getByRole("heading", { name: "Lessons awaiting review" })).toBeVisible();
});

test("instructor and organisation headers and programme colours match the source", async ({
  page,
}) => {
  await page.goto("/pages/instructor/classes.html");
  await expect(page.locator(".site-header")).not.toContainText("Learner view");
  await page.goto("/pages/instructor/dashboard.html");
  await expect(page.locator(".site-header")).toContainText("Learner view");

  await page.goto("/pages/organisation/programmes.html");
  await expect(page.locator(".site-header")).not.toContainText("Settings");
  await page.goto("/pages/organisation/dashboard.html");
  await expect(page.locator(".site-header")).toContainText("Settings");

  await page.goto("/pages/learner/my-learning.html");
  await expect(page.locator(".site-header")).not.toContainText("Profile");
  await page.goto("/pages/learner/dashboard.html");
  await expect(page.locator(".site-header")).toContainText("Profile");

  await page.goto("/pages/public/organisations.html");
  await expect(
    page.locator(".benefit-card").filter({ hasText: "Learner Management" }),
  ).toHaveClass(/card-yellow/);
});
