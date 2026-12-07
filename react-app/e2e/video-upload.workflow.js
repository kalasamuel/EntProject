import { expect, test } from "@playwright/test";
import {
  acceptAndSignIn,
  createClassWithStudent,
  signUpOrganisation,
} from "./helpers/accounts.js";

// An instructor uploads a video, the stand-in AI services turn it into an
// English and Luganda draft, the organisation admin approves and publishes it,
// and a student in the class watches it. A video with no speech fails and can
// be retried.

const TITLE = "Checking mobile money messages";
const people = {
  orgAdmin: { name: "Sarah Namubiru", email: "sarah.namubiru@example.org" },
  instructor: { name: "David Ssemakula", email: "david.ssemakula@example.org" },
  student: { name: "Joseph Kato", email: "joseph.kato@example.org" },
};

// The first bytes of a WebM file, which the upload check looks for.
const webmHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const video = (name, extra = "") => ({
  name,
  mimeType: "video/webm",
  buffer: Buffer.concat([webmHeader, Buffer.from(`test video ${extra}`)]),
});

test.describe.configure({ mode: "serial" });

test("an uploaded video becomes a reviewed bilingual lesson that students can watch", async ({ browser }) => {
  const pageErrors = [];
  const newPage = async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    return page;
  };

  const orgAdmin = await newPage();
  const instructorInvite = await signUpOrganisation(orgAdmin, {
    name: "Kawempe Skills Centre",
    type: "training_centre",
    admin: people.orgAdmin,
    instructorEmail: people.instructor.email,
  });

  const instructor = await newPage();
  let studentInvite;
  await test.step("the instructor joins and makes a class", async () => {
    await acceptAndSignIn(instructor, instructorInvite, people.instructor);
    await expect(instructor).toHaveURL(/\/pages\/instructor\/dashboard\.html$/);
    studentInvite = await createClassWithStudent(instructor, {
      title: "Saturday group",
      course: "Digital Safety",
      studentEmail: people.student.email,
    });
  });

  let lesson;
  await test.step("the instructor uploads a video and the draft is generated", async () => {
    await instructor.goto("/pages/instructor/classes.html");
    const upload = instructor.locator("form").filter({ has: instructor.locator("#instructor-lesson-video") });
    await upload.getByLabel("Lesson title").fill(TITLE);
    await upload.getByLabel("Class (optional)").selectOption({ label: "Saturday group" });
    await upload.getByLabel("Module").selectOption({ index: 1 });
    await upload.getByLabel("What is this video about? (optional)").fill("How to tell a real mobile money SMS from a fake one.");
    await instructor.locator("#instructor-lesson-video").setInputFiles(video("mobile-money.webm"));
    await upload.getByRole("button", { name: "Upload and create lesson" }).click();
    await expect(instructor.getByText(`"${TITLE}" was uploaded and is being processed.`)).toBeVisible();

    lesson = instructor.locator("article").filter({ has: instructor.getByRole("heading", { name: TITLE }) });
    await expect(lesson.getByText("Draft", { exact: true })).toBeVisible({ timeout: 30_000 });
    await lesson.getByRole("button", { name: "View lesson" }).click();
    await expect(lesson.getByRole("heading", { name: "Check a mobile money message" })).toBeVisible();
    await expect(lesson.getByText("A real message comes from the network's short code, not from a personal phone number.")).toBeVisible();
    await lesson.getByLabel("Preview language").selectOption("lg");
    await expect(lesson.getByRole("heading", { name: "Kebera obubaka bwa mobile money" })).toBeVisible();

    await lesson.getByRole("button", { name: "Submit for review" }).click();
    await expect(lesson.getByText("Waiting for review")).toBeVisible();
  });

  await test.step("the organisation admin approves both languages and publishes", async () => {
    await orgAdmin.goto("/pages/organisation/dashboard.html");
    const card = orgAdmin.locator("article").filter({ has: orgAdmin.getByRole("heading", { name: TITLE }) });
    await expect(card).toContainText(`From ${people.instructor.name}`);
    await card.getByRole("button", { name: "Read lesson" }).click();
    await expect(card.getByRole("heading", { name: "Luganda: Kebera obubaka bwa mobile money" })).toBeVisible();
    await card.getByRole("button", { name: "Approve English" }).click();
    await expect(orgAdmin.getByRole("status").filter({ hasText: "English version" })).toBeVisible();
    await card.getByRole("button", { name: "Approve translations" }).click();
    await expect(orgAdmin.getByRole("status").filter({ hasText: "translations of" })).toBeVisible();
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(orgAdmin.getByRole("status").filter({ hasText: `"${TITLE}" is published` })).toBeVisible();
  });

  await test.step("the student in the class opens the video lesson", async () => {
    const student = await newPage();
    await acceptAndSignIn(student, studentInvite, people.student);
    await expect(student).toHaveURL(/\/pages\/learner\/dashboard\.html$/);
    await student.goto("/pages/learner/my-learning.html");
    const card = student.locator("article").filter({ has: student.getByRole("heading", { name: TITLE }) });
    await card.getByRole("link", { name: "Open lesson" }).click();
    await expect(student.getByRole("heading", { name: "Check a mobile money message", level: 1 })).toBeVisible();
    await expect(student.locator("video")).toHaveCount(1);
    await expect(student.locator("video")).toHaveAttribute("src", /\/api\/learner\/lessons\/.+\/video/);
    await expect(student.getByText("A real message comes from the network's short code, not from a personal phone number.")).toBeVisible();
  });

  await test.step("a video with no speech fails and offers a retry", async () => {
    await instructor.goto("/pages/instructor/classes.html");
    const upload = instructor.locator("form").filter({ has: instructor.locator("#instructor-lesson-video") });
    await upload.getByLabel("Lesson title").fill("Silent recording");
    await upload.getByLabel("Module").selectOption({ index: 1 });
    await instructor.locator("#instructor-lesson-video").setInputFiles(video("silent.webm", "silent"));
    await upload.getByRole("button", { name: "Upload and create lesson" }).click();

    const failed = instructor.locator("article").filter({ has: instructor.getByRole("heading", { name: "Silent recording" }) });
    await expect(failed.getByText("Processing failed", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(failed.getByText("Lesson processing failed during transcribing.")).toBeVisible();
    await expect(failed.getByText(/Failed during transcription\./)).toBeVisible();
    await expect(failed.getByRole("button", { name: "Retry transcription" })).toBeVisible();
  });

  expect(pageErrors).toEqual([]);
});
