import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  acceptAndSignIn,
  createClassWithStudent,
  people,
  signIn,
  signUpOrganisation,
  summaryCard,
} from "./helpers/accounts.js";

// One pass through the roles: a platform admin publishes a seeded lesson, an
// organisation signs up and invites an instructor, the instructor makes a class
// for its course, and a student opens the lesson and takes its quiz.

const LESSON = "Strong passwords and PINs";

test.describe.configure({ mode: "serial" });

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
    await card.getByRole("button", { name: "Approve translations" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "translations of" })).toBeVisible();
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(admin.getByRole("status").filter({ hasText: `"${LESSON}" is published` })).toBeVisible();
    await expect(admin.getByRole("button", { name: `Unpublish ${LESSON}` })).toBeVisible();
  });

  const orgAdmin = await newPage();
  let instructorInvite;
  await test.step("an organisation signs up and invites an instructor", async () => {
    instructorInvite = await signUpOrganisation(orgAdmin, {
      name: "Mukono Youth Centre",
      type: "ngo",
      admin: people.orgAdmin,
      instructorEmail: people.instructor.email,
    });
  });

  const instructor = await newPage();
  let studentInvite;
  await test.step("the instructor joins and makes a class for the course", async () => {
    await acceptAndSignIn(instructor, instructorInvite, people.instructor);
    await expect(instructor).toHaveURL(/\/pages\/instructor\/dashboard\.html$/);

    studentInvite = await createClassWithStudent(instructor, {
      title: "Evening group",
      course: "Digital Safety",
      studentEmail: people.student.email,
    });

    const courseLessons = instructor.getByLabel("Course lessons");
    const row = courseLessons.locator("[data-course-lesson]").filter({ hasText: LESSON });
    await expect(row).toContainText("Visible to students");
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

  await test.step("the platform admin publishes the course assessment", async () => {
    await admin.goto("/pages/admin/content-library.html");
    const row = admin.locator("[data-assessment-row]").filter({ hasText: "Digital Safety check" });
    await expect(row).toContainText("Draft");
    await row.getByRole("button", { name: "Publish Digital Safety check" }).click();
    await expect(admin.getByRole("status").filter({ hasText: "is published" })).toBeVisible();
    await expect(row).toContainText("Published");
  });

  await test.step("the student finishes the lesson and takes the assessment with its practical task", async () => {
    await student.getByRole("button", { name: "Complete lesson" }).click();
    await expect(student.getByText("Lesson completion saved.")).toBeVisible();

    await student.getByRole("link", { name: "Assessments" }).first().click();
    const card = student.locator("[data-assessment-card]").filter({ hasText: "Digital Safety check" });
    await expect(card).toContainText("Not started");
    await card.getByRole("link", { name: "Start assessment" }).click();

    const answers = [
      ["river chair mango cloud"],
      ["False / Si kituufu"],
      [
        "It says act now or your account will close / Bugamba nti kola kati oba akawunti yo ejja kuggalwa",
        "It asks for a verification code / Busaba code ya verification",
      ],
      ["Check your balance through the official menu / Kebera ssente zo ng'oyita mu menu entongole"],
      ["A code as well as your password / Code wamu ne password yo"],
      ["A photo of your National ID / Ekifaananyi kya National ID yo"],
    ];
    for (const choices of answers) {
      for (const choice of choices) await student.getByRole("button", { name: choice, exact: true }).click();
      await student.getByRole("button", { name: "Next question" }).click();
    }
    await student.getByLabel("Your answer").fill("I turned on two-step verification and set my Profile photo and Last seen to My contacts.");
    await student.getByRole("button", { name: "Finish" }).click();
    await expect(student.getByText(/Your lecturer will mark your practical work/)).toBeVisible();
  });

  await test.step("the lecturer marks the practical work and records the skill", async () => {
    await instructor.goto("/pages/instructor/practical-work.html");
    const submission = instructor.locator("[data-practical-submission]").filter({ hasText: people.student.name });
    await expect(submission).toContainText("two-step verification");
    await submission.getByRole("button", { name: "Mark this work" }).click();
    const form = instructor.getByRole("form", { name: `Mark the work of ${people.student.name}` });
    await form.getByLabel("Score (out of 100)").fill("90");
    await form.getByLabel("Feedback for the student").fill("Clear steps. Well done.");
    await form.getByRole("checkbox").first().check();
    await form.getByRole("button", { name: "Save mark" }).click();
    await expect(instructor.getByText(`Mark saved for ${people.student.name}.`)).toBeVisible();
    await instructor.getByRole("button", { name: "Marked", exact: true }).click();
    await expect(instructor.locator("[data-practical-submission]")).toContainText("Skill shown, 90%.");
  });

  await test.step("the student sees the skill and the certificate", async () => {
    await student.goto("/pages/learner/progress.html");
    await expect(student.locator("[data-skill]").first()).toContainText("Shown");
    await student.goto("/pages/learner/assessment.html");
    await expect(student.locator("[data-assessment-card]").filter({ hasText: "Digital Safety check" })).toContainText("Passed with");
    await student.goto("/pages/learner/certificates.html");
    const certificate = student.locator(".certificate-card").filter({ hasText: "Digital Safety" });
    await expect(certificate).toContainText("Assessed competency");
    await expect(certificate).toContainText("Valid");
  });

  await test.step("the organisation asks for the Small plan and the platform admin records the payment", async () => {
    await orgAdmin.goto("/pages/organisation/settings.html");
    const plan = orgAdmin.locator("section").filter({ has: orgAdmin.getByRole("heading", { name: "Plan and usage" }) });
    await plan.getByRole("radio", { name: /^Small/ }).check();
    await plan.getByRole("button", { name: "Change plan" }).click();
    await expect(plan.getByRole("status")).toHaveText("The Small plan starts once it is paid for.");
    await expect(plan.locator("[data-plan-status]")).toContainText("Waiting for payment");

    await admin.goto("/pages/admin/subscriptions.html");
    await expect(admin.locator("[data-subscription-row]").filter({ hasText: "Mukono Youth Centre" })).toContainText("Waiting for payment");
    const form = admin.getByRole("form", { name: "Record a payment" });
    await form.getByLabel("Organisation").selectOption({ label: "Mukono Youth Centre" });
    await form.getByLabel("Plan").selectOption({ label: "Small (UGX 1,000,000 a year)" });
    await expect(form.getByLabel("Amount paid (UGX)")).toHaveValue("1000000");
    await form.getByLabel("Receipt or transaction number").fill("MM-2026-0042");
    await form.getByRole("button", { name: "Record payment" }).click();
    await expect(form.getByRole("status")).toContainText("Mukono Youth Centre is on the Small plan until");
    await expect(admin.locator("[data-subscription-row]").filter({ hasText: "Mukono Youth Centre" })).toContainText("UGX 1,000,000, Mobile money");

    await orgAdmin.reload();
    await expect(plan.locator("[data-plan-status]")).toContainText("Active");
    await expect(plan.locator("[data-plan-status]")).toContainText("Paid until");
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

    await admin.locator("[data-language-select]").selectOption("Luganda");
    await expect(admin.getByRole("heading", { name: "23 amasomo agalinda okukeberebwa" })).toBeVisible();
    await expect(admin.getByRole("row").filter({ hasText: "Mukono Youth Centre" })).toBeVisible();
  });

  expect(pageErrors).toEqual([]);
});
