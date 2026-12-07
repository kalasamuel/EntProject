import { expect } from "@playwright/test";

export const PASSWORD = "workflow-password-123";

// The people the roles workflow creates. The screenshot capture signs in as them.
export const people = {
  admin: { name: "Platform Admin", email: "platform.admin@example.org" },
  orgAdmin: { name: "Grace Atim", email: "grace.atim@example.org" },
  instructor: { name: "Peter Okello", email: "peter.okello@example.org" },
  student: { name: "Amina Nakato", email: "amina.nakato@example.org" },
};

export function summaryCard(page, title) {
  return page.locator(".summary-card").filter({ has: page.getByText(title, { exact: true }) });
}

export async function signIn(page, email) {
  await page.goto("/pages/auth/login.html");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Login" }).click();
}

export async function acceptInvitation(page, inviteUrl, name) {
  const { pathname, hash } = new URL(inviteUrl);
  await page.goto(`${pathname}${hash}`);
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByLabel("I accept the terms").check();
  await page.getByLabel("I accept the privacy notice").check();
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.getByRole("link", { name: "Continue to login" }).click();
}

export async function acceptAndSignIn(page, inviteUrl, person) {
  await acceptInvitation(page, inviteUrl, person.name);
  await signIn(page, person.email);
}

// Signs up an organisation from the register page and invites one instructor.
// Returns the instructor's invitation link.
export async function signUpOrganisation(page, { name, type, admin, instructorEmail }) {
  await page.goto("/pages/auth/register.html");
  const form = page.locator("[data-organisation-signup]");
  await form.getByLabel("Organisation name").fill(name);
  await form.getByLabel("Organisation type").selectOption(type);
  await form.getByLabel("Your name").fill(admin.name);
  await form.getByLabel("Email").fill(admin.email);
  await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await form.getByLabel("Confirm password").fill(PASSWORD);
  await form.getByLabel("I accept the terms").check();
  await form.getByLabel("I accept the privacy notice").check();
  await form.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).not.toHaveURL(/register\.html/);

  await page.goto("/pages/organisation/settings.html");
  await page.getByLabel("Instructor emails").fill(instructorEmail);
  await page.getByRole("button", { name: "Send invitations" }).click();
  const link = page.getByLabel(`Invitation link for ${instructorEmail}`);
  await expect(link).toHaveValue(/#invite=/);
  return link.inputValue();
}

// Creates a class for a course on the instructor's classes page, opens it and
// adds one student by email. Returns the student's invitation link.
export async function createClassWithStudent(page, { title, course, studentEmail }) {
  await page.goto("/pages/instructor/classes.html");
  await page.getByLabel("Class name").fill(title);
  const courseSelect = page.getByLabel("Course", { exact: true });
  await expect(courseSelect.locator("option", { hasText: course }).first()).toBeAttached();
  await courseSelect.selectOption({ label: course });
  await page.getByRole("button", { name: "Create class" }).click();
  const card = page.locator("[data-class-card]").filter({ hasText: title });
  await card.getByRole("link", { name: "View details" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();

  await page.getByLabel("Student emails").fill(studentEmail);
  await page.getByRole("button", { name: "Add students" }).click();
  const link = page.getByLabel(`Invitation link for ${studentEmail}`);
  await expect(link).toHaveValue(/#invite=/);
  return link.inputValue();
}
