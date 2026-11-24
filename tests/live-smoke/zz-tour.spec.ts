import { test } from "@playwright/test";
// Visual audit: every main screen, top and one screen down. Not part of the smoke suite.
test("tour", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.fill('input[type="email"]', "fitos.test.smoke.1795512833061@example.com");
  await page.fill('input[type="password"]', "evalpass123");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  const routes = ["/", "/workout", "/workout/history", "/nutrition", "/nutrition/history", "/coach", "/activity", "/recovery", "/social", "/chat", "/profile", "/profile/body", "/profile/edit"];
  for (const path of routes) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(700);
    const name = path === "/" ? "home" : path.slice(1).replace(/\//g, "-");
    await page.screenshot({ path: `tests/live-smoke/tour/${name}-1.png` });
    await page.evaluate(() => window.scrollBy(0, 760));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `tests/live-smoke/tour/${name}-2.png` });
  }
});
