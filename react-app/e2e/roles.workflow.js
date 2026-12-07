import { expect, test } from "@playwright/test";

// One pass through the roles: a platform admin publishes a seeded lesson, an
// organisation signs up and invites an instructor, the instructor makes a class
// and assigns the lesson, and a student opens it and takes its quiz.

const PASSWORD = "workflow-password-123";
const LESSON = "Strong passwords and PINs";
const people = {
  admin: { name: "Platform Admin", email: "platform.admin@example.org" },
  orgAdmin: { name: "Grace Atim", email: "grace.atim@example.org" },
  instructor: { name: "Peter Okello", email: "peter.okello@example.org" },
  student: { name: "Amina Nakato", email: "amina.nakato@example.org" },
};

test.describe.configure({ mode: "serial" });

function summaryCard(page, title) {
  return page.locator(".summary-card").filter({ has: page.getByText(title, { exact: true }) });
}

async function signIn(page, email) {
  await page.goto("/pages/auth/login.html");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Login" }).click();
}

async function acceptInvitation(page, inviteUrl, name) {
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

async function acceptAndSignIn(page, inviteUrl, person) {
  await acceptInvitation(page, inviteUrl, person.name);
  await signIn(page, person.email);
}

test("platform admin, organisation, instructor and student complete the lesson workflow", async ({ browser, request }) => {
  const pageErrors = [];
  const newPage = async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    return page;
  };

  await test.step("the first platform admin is created with the bootstrap token", async () => {
    const response = await request.post("/api/v1/auth/bootstrap", {
      headers: { "X-CSRF-Token": "workflow", Cookie: "edtech_csrf=workflow" },
      data: {
        bootstrapToken: process.env.WORKFLOW_BOOTSTRAP_TOKEN,
        name: people.admin.name,
        email: people.admin.email,
        password: PASSWORD,
      },
    });
    expect(response.status()).toBe(201);
  });

  const admin = await newPage();
  await test.step("the platform admin reviews and publishes a seeded lesson", async () => {
    await signIn(admin, people.admin.email);
    await expect(admin).toHaveURL(/\/pages\/admin\/dashboard\.html$/);
    await admin.goto("/pages/admin/translations.html");
    const card = admin.locator("article").filter({ has: admin.getByRole("heading", { name: LESSON }) });
    await expect(card).toContainText("Digital Safety, Protect your accounts");
    await card.getByRole("button", { name: "Read lesson" }).click();
    await expect(card.getByRole("heading", { name: /Luganda: Passwords ne PINs/ })).toBeVisible();
    await card.getByRole("button", { name: "Approve English" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "English version" })).toBeVisible();
    await card.getByRole("button", { name: "Approve Luganda" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "Luganda version" })).toBeVisible();
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(admin.getByRole("status").filter({ hasText: `"${LESSON}" is published` })).toBeVisible();
    await expect(admin.getByRole("button", { name: `Unpublish ${LESSON}` })).toBeVisible();
  });

  const orgAdmin = await newPage();
  let instructorInvite;
  await test.step("an organisation signs up and invites an instructor", async () => {
    await orgAdmin.goto("/pages/auth/register.html");
    const form = orgAdmin.locator("[data-organisation-signup]");
    await form.getByLabel("Organisation name").fill("Mukono Youth Centre");
    await form.getByLabel("Organisation type").selectOption("ngo");
    await form.getByLabel("Your name").fill(people.orgAdmin.name);
    await form.getByLabel("Email").fill(people.orgAdmin.email);
    await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await form.getByLabel("Confirm password").fill(PASSWORD);
    await form.getByLabel("I accept the terms").check();
    await form.getByLabel("I accept the privacy notice").check();
    await form.getByRole("button", { name: "Create organisation" }).click();
    await expect(orgAdmin).not.toHaveURL(/register\.html/);

    await orgAdmin.goto("/pages/organisation/settings.html");
    await orgAdmin.getByLabel("Instructor emails").fill(people.instructor.email);
    await orgAdmin.getByRole("button", { name: "Send invitations" }).click();
    const link = orgAdmin.getByLabel(`Invitation link for ${people.instructor.email}`);
    await expect(link).toHaveValue(/#invite=/);
    instructorInvite = await link.inputValue();
  });

  const instructor = await newPage();
  let studentInvite;
  await test.step("the instructor joins, makes a class and assigns the platform lesson", async () => {
    await acceptAndSignIn(instructor, instructorInvite, people.instructor);
    await expect(instructor).toHaveURL(/\/pages\/instructor\/dashboard\.html$/);

    await instructor.goto("/pages/instructor/classes.html");
    await instructor.getByLabel("Class name").fill("Evening group");
    await instructor.getByRole("button", { name: "Create class" }).click();
    const card = instructor.locator("[data-class-card]").filter({ hasText: "Evening group" });
    await card.getByRole("link", { name: "View details" }).click();
    await expect(instructor.getByRole("heading", { name: "Evening group" })).toBeVisible();

    await instructor.getByLabel("Student emails").fill(people.student.email);
    await instructor.getByRole("button", { name: "Add students" }).click();
    const link = instructor.getByLabel(`Invitation link for ${people.student.email}`);
    await expect(link).toHaveValue(/#invite=/);
    studentInvite = await link.inputValue();

    const picker = instructor.getByLabel("Assign a lesson");
    const option = picker.locator("optgroup[label='Platform library'] option", { hasText: LESSON });
    await expect(option).toHaveText(`Digital Safety: ${LESSON}`);
    await picker.selectOption({ label: `Digital Safety: ${LESSON}` });
    await expect(instructor.getByText("Lesson assigned.")).toBeVisible();
  });

  const student = await newPage();
  await test.step("the student joins, opens the written lesson and passes its quiz", async () => {
    await acceptAndSignIn(student, studentInvite, people.student);
    await expect(student).toHaveURL(/\/pages\/learner\/dashboard\.html$/);

    await student.goto("/pages/learner/my-learning.html");
    const lessonCard = student.locator("article").filter({ has: student.getByRole("heading", { name: LESSON }) });
    await lessonCard.getByRole("link", { name: "Open lesson" }).click();
    await expect(student.getByRole("heading", { name: LESSON, level: 1 })).toBeVisible();
    await expect(student.locator("video")).toHaveCount(0);
    await expect(student.getByRole("navigation", { name: "Lesson sections" })).toBeVisible();

    await student.getByRole("radio", { name: "blue mango river drum" }).check();
    await student.getByRole("radio", { name: "Refuse and hang up" }).check();
    await student.getByRole("radio", { name: "No, use a different one for each important account" }).check();
    await student.getByRole("button", { name: "Submit answers" }).click();
    await expect(student.getByText(/Score: 3 \/ 3 \(100%\)/)).toBeVisible();

    await student.getByRole("combobox", { name: "Lesson language" }).selectOption("lg");
    await expect(student.getByRole("heading", { name: "Passwords ne PINs ez'amaanyi", level: 1 })).toBeVisible();
  });

  await test.step("the instructor sees the student's score", async () => {
    await instructor.reload();
    await expect(instructor.getByText("100% (1 attempt)")).toBeVisible();
    await instructor.getByRole("link", { name: people.student.name }).click();
    await expect(instructor.getByRole("heading", { name: people.student.name })).toBeVisible();
    await expect(instructor.getByRole("cell", { name: "100%" })).toBeVisible();

    await instructor.goto("/pages/instructor/dashboard.html");
    await expect(instructor.getByRole("heading", { name: "Evening group" })).toBeVisible();
    await expect(summaryCard(instructor, "Students")).toContainText("1");
    await expect(instructor.getByText("100% average best score")).toBeVisible();
  });

  await test.step("the dashboards count the real organisation, learner and lessons", async () => {
    await orgAdmin.goto("/pages/organisation/dashboard.html");
    await expect(orgAdmin.getByText("Mukono Youth Centre")).toBeVisible();
    await expect(summaryCard(orgAdmin, "Learners")).toContainText("1");
    await expect(summaryCard(orgAdmin, "Instructors")).toContainText("1");
    await orgAdmin.goto("/pages/organisation/reports.html");
    await expect(orgAdmin.getByRole("heading", { name: "Class learners who took a lesson quiz: 1/1" })).toBeVisible();
    await orgAdmin.goto("/pages/organisation/learners.html");
    await expect(orgAdmin.getByRole("row").filter({ hasText: people.student.email })).toContainText("Evening group");

    await admin.goto("/pages/admin/dashboard.html");
    await expect(admin.getByRole("heading", { name: "23 lessons waiting for review" })).toBeVisible();
    await expect(summaryCard(admin, "Organisations")).toContainText("1");
    await expect(summaryCard(admin, "Learners")).toContainText("1");
    await expect(admin.getByRole("row").filter({ hasText: "Mukono Youth Centre" })).toContainText("NGO");

    await admin.locator("[data-language-label]").click();
    await expect(admin.getByRole("heading", { name: "23 amasomo agalinda okukeberebwa" })).toBeVisible();
    await expect(admin.getByRole("row").filter({ hasText: "Mukono Youth Centre" })).toBeVisible();
  });

  expect(pageErrors).toEqual([]);
});
