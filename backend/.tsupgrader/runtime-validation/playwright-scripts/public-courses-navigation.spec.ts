import { test, expect } from '@playwright/test';

test.use({ channel: 'msedge' });

test('public-courses-navigation', async ({ page }) => {
  await page.route("**/*", async route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === "http://localhost:5173") {
      await route.continue();
    } else {
      await route.abort("blockedbyclient");
    }
  });
  await page.goto('http://localhost:5173');
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Courses' }).click();
  await expect(page.getByRole('heading', { name: 'Explore Your Learning Path' })).toBeVisible();
});
