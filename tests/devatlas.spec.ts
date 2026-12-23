import { expect, test } from '@playwright/test';

test.describe('DevAtlas UI, Theme & Responsive Verification', () => {
  test('renders auth, toggles light/dark theme, preserves reduced-motion and has zero overflow', async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    await page.goto('/');

    await expect(page.getByRole('heading', { name: /personal corner of the developer internet/i })).toBeVisible({
      timeout: 10_000,
    });

    // Core navigation previews present on auth screen
    await expect(page.getByText('Library', { exact: true })).toBeVisible();
    await expect(page.getByText('Discover', { exact: true })).toBeVisible();
    await expect(page.getByText('Projects', { exact: true })).toBeVisible();

    // No horizontal overflow
    const lightOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(lightOverflow).toBe(false);

    await page.waitForTimeout(250);
    await page.screenshot({
      path: `test-results/theme-light-${testInfo.project.name}.png`,
      fullPage: true,
    });

    // Toggle light -> dark theme via animated ThemeToggle
    const themeBtn = page.getByRole('button', { name: /switch to (dark|light) theme/i });
    await expect(themeBtn).toBeVisible();
    const initiallyDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    await themeBtn.click();

    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(!initiallyDark);

    // Ensure dark mode persists across page reload cleanly (zero flash / state preserved)
    await page.reload();
    await expect(page.getByRole('heading', { name: /personal corner of the developer internet/i })).toBeVisible();
    const afterReloadDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    expect(afterReloadDark).toBe(!initiallyDark);

    const darkOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(darkOverflow).toBe(false);

    await page.waitForTimeout(250);
    await page.screenshot({
      path: `test-results/theme-dark-${testInfo.project.name}.png`,
      fullPage: true,
    });

    // Toggle Sign In / Create Account tabs
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await expect(page.getByLabel('Display Name')).toBeVisible();
    await page.getByRole('button', { name: 'Sign In' }).first().click();
    await expect(page.getByLabel('Email')).toBeVisible();

    // Respect reduced motion emulation cleanly
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('form').getByRole('button', { name: 'Sign In' })).toBeVisible();

    // Legacy routes redirect cleanly to /auth when unauthenticated (never 404)
    for (const legacy of ['/stash', '/stash/123', '/rabbit-holes', '/rabbit-holes/123', '/workshop']) {
      await page.goto(legacy);
      await expect(page).toHaveURL(/\/auth$/);
    }

    expect(errors).toEqual([]);
  });
});
