import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { people, signIn } from "./helpers/accounts.js";

// Captures every page at the baseline viewports into docs/phase-10-screenshots.
// It runs after roles.workflow.js and video-upload.workflow.js, so each page is
// captured signed in as its role with the records those tests created.

const manifestPath = resolve(process.cwd(), "../docs/visual-baselines/manifest.json");
const outputDirectory = resolve(process.cwd(), "../docs/phase-10-screenshots");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : null;

const ROLE_BY_SECTION = {
  admin: people.admin,
  organisation: people.orgAdmin,
  instructor: people.instructor,
  learner: people.student,
};

function roleFor(pagePath) {
  return ROLE_BY_SECTION[pagePath.split("/")[1]] || null;
}

async function getJson(page, path) {
  if (!page.url().startsWith("http")) await page.goto("/");
  return page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "include" });
    return response.ok ? response.json() : null;
  }, path);
}

// Pages that show one record are opened with a real one.
async function queryFor(pagePath, page) {
  if (pagePath === "pages/public/course-detail.html") {
    const catalogue = await getJson(page, "/api/v1/public/courses");
    const course = catalogue?.courses.find((item) => item.title === "Digital Safety");
    return course ? `?course=${course.id}` : "";
  }
  if (pagePath === "pages/learner/lesson.html") {
    const lessons = await getJson(page, "/api/learner/lessons");
    return lessons?.lessons?.[0] ? `?id=${lessons.lessons[0].id}` : "";
  }
  if (pagePath === "pages/instructor/class-detail.html" || pagePath === "pages/instructor/learner-detail.html") {
    const classes = await getJson(page, "/api/v1/classes");
    const classId = classes?.classes?.find((item) => item.title === "Evening group")?.id;
    if (!classId) return "";
    if (pagePath === "pages/instructor/class-detail.html") return `?id=${classId}`;
    const results = await getJson(page, `/api/v1/classes/${classId}/results`);
    return results?.students?.[0] ? `?class=${classId}&student=${results.students[0].id}` : "";
  }
  if (pagePath === "pages/admin/lesson-editor.html") {
    const library = await getJson(page, "/api/v1/courses/manage");
    const course = library?.courses.find((item) => item.title === "Digital Safety");
    return course ? `?course=${course.id}` : "";
  }
  return "";
}

test("capture all pages at the baseline viewports", async ({ browser }) => {
  test.skip(!manifest, "The visual baseline manifest is not in the repository.");
  test.setTimeout(900_000);
  mkdirSync(outputDirectory, { recursive: true });

  const diagnostics = {
    browser: "Playwright Chromium",
    device_scale_factor: 1,
    language: "English",
    captures: [],
    retries: [],
  };
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  let currentAttempt = "";

  const pages = new Map();
  async function pageFor(person) {
    const key = person?.email || "visitor";
    if (pages.has(key)) return pages.get(key);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push({ attempt: currentAttempt, message: error.message }));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push({ attempt: currentAttempt, message: message.text() });
    });
    page.on("requestfailed", (request) => {
      failedRequests.push({ attempt: currentAttempt, message: `${request.url()}: ${request.failure()?.errorText}` });
    });
    await page.addInitScript(() => {
      localStorage.setItem("edtech-language", "English");
    });
    if (person) {
      await signIn(page, person.email);
      await expect(page).not.toHaveURL(/login\.html/);
    }
    pages.set(key, page);
    return page;
  }

  for (const viewport of manifest.viewports) {
    const captures = manifest.captures.filter((capture) => capture.viewport === viewport.name);
    expect(captures, `${viewport.name} baseline inventory`).toHaveLength(35);

    for (const capture of captures) {
      const page = await pageFor(roleFor(capture.page));
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const route = `/${capture.page}${await queryFor(capture.page, page)}`;
      const screenshot = resolve(outputDirectory, capture.screenshot);
      mkdirSync(dirname(screenshot), { recursive: true });

      let completed = false;
      for (let attempt = 1; attempt <= 3 && !completed; attempt += 1) {
        currentAttempt = `${viewport.name} ${route} attempt ${attempt}`;
        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(response?.status(), route).toBe(200);
        await expect(page.locator("main").first(), route).toBeVisible();
        await expect(page.locator("h1").first(), route).toBeVisible();
        await expect(page.locator("html"), route).toHaveAttribute("lang", "en");
        await page.waitForLoadState("networkidle");
        expect(await page.title(), route).toBe(capture.title);
        const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        const wideElements = documentWidth <= viewport.width ? [] : await page.evaluate((width) => [...document.querySelectorAll("body *")]
          .filter((element) => {
            if (element.getBoundingClientRect().right <= width + 1) return false;
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
              if (["auto", "scroll"].includes(getComputedStyle(parent).overflowX)) return false;
            }
            return true;
          })
          .slice(0, 5)
          .map((element) => `${element.tagName.toLowerCase()}.${element.className} ${Math.round(element.getBoundingClientRect().right)}px`), viewport.width);
        expect(documentWidth, `${route} horizontal overflow at ${viewport.name}: ${wideElements.join(", ")}`)
          .toBeLessThanOrEqual(viewport.width);
        await page.evaluate(async () => {
          await document.fonts.ready;
        });

        const retryableErrors = [...consoleErrors, ...failedRequests]
          .filter((error) => error.attempt === currentAttempt);
        if (retryableErrors.length > 0 && attempt < 3) {
          diagnostics.retries.push({
            page: capture.page,
            viewport: viewport.name,
            attempt,
            errors: retryableErrors.map((error) => error.message),
          });
          continue;
        }
        if (retryableErrors.length > 0) {
          diagnostics.retries.push({
            page: capture.page,
            viewport: viewport.name,
            attempt,
            errors: retryableErrors.map((error) => error.message),
            exhausted: true,
          });
        }

        await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });
        completed = true;
      }

      diagnostics.captures.push({
        page: capture.page,
        route,
        signed_in_as: roleFor(capture.page)?.email || null,
        viewport: viewport.name,
        width: viewport.width,
        height: viewport.height,
        screenshot: `docs/phase-10-screenshots/${capture.screenshot}`,
        title: await page.title(),
        lang: await page.locator("html").getAttribute("lang"),
      });
    }
  }

  diagnostics.page_errors = pageErrors.map((error) => `${error.attempt}: ${error.message}`);
  const lastAttempts = new Set(diagnostics.captures.map((capture) => `${capture.viewport} ${capture.route} attempt 3`));
  diagnostics.console_errors = consoleErrors
    .filter((error) => lastAttempts.has(error.attempt))
    .map((error) => `${error.attempt}: ${error.message}`);
  diagnostics.failed_requests = failedRequests
    .filter((error) => lastAttempts.has(error.attempt))
    .map((error) => `${error.attempt}: ${error.message}`);
  writeFileSync(resolve(outputDirectory, "diagnostics.json"), `${JSON.stringify(diagnostics, null, 2)}\n`);

  expect(diagnostics.page_errors).toEqual([]);
  expect(diagnostics.console_errors).toEqual([]);
  expect(diagnostics.failed_requests).toEqual([]);
  expect(diagnostics.retries.filter((retry) => retry.exhausted)).toEqual([]);
});
