// Track B spec 1: every real hash view loads while logged out.
// Ground truth (portal-browser-session.ts:131): VIEWS =
// start, dashboard, usage, marketplace, orders, wallet, referrals, profile,
// settings, support. Phase-1 called the shop view "commerce"; the code name
// is "marketplace" — both are covered here (#portal=commerce is invalid and
// must fall back without crashing).
// Logged-out expectation: the login page renders for every view (the portal
// shell is behind the session); the hash is preserved and no pageerror /
// failed JS-CSS request occurs.
import { test, expect } from '@playwright/test';

const VIEWS = ['start', 'dashboard', 'usage', 'marketplace', 'orders', 'wallet', 'referrals', 'profile', 'settings', 'support'];
const INVALID = ['commerce', 'bogus', ''];

for (const view of VIEWS) {
  test(`logged-out #portal=${view} renders login, no page errors`, async ({ page }) => {
    const errors: string[] = [];
    const failed: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    page.on('requestfailed', (r) => {
      // The Ads tag (stubbed below) can be aborted by the app's own
      // device-redirect reload; that is not an app asset failure.
      if (r.url().includes('googletagmanager.com')) return;
      failed.push(`${r.url()} :: ${r.failure()?.errorText}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && /\.(js|css)(\?|$)/.test(r.url())) failed.push(`${r.status()} ${r.url()}`);
    });
    // Advanced Consent Mode loads the Google Ads tag on every page
    // (cookieless until consent). Stub it locally: the suite must
    // not depend on external egress, and a blocked tag request is
    // not an app asset failure.
    await page.route(/googletagmanager\.com\/gtag\/js/, (r) => r.fulfill({
      status: 200, contentType: 'application/javascript', body: '',
    }));
    await page.goto(`/#portal=${view}`, { waitUntil: 'load' });
    // Login heading is the logged-out shell for every view.
    await expect(page.getByText('欢迎回来', { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#root').locator('> *').first()).toBeVisible();
    expect(page.url()).toContain(`#portal=${view}`);
    expect(errors, `pageerrors on ${view}`).toEqual([]);
    expect(failed, `failed requests on ${view}`).toEqual([]);
  });
}

for (const view of INVALID) {
  test(`logged-out #portal=${view || '(empty)'} does not crash`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    await page.goto(view ? `/#portal=${view}` : '/', { waitUntil: 'load' });
    await expect(page.getByText('欢迎回来', { exact: true }).first()).toBeVisible({ timeout: 15000 });
    expect(errors).toEqual([]);
  });
}

test('register page loads logged-out with 3-step wizard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto('/register', { waitUntil: 'load' });
  await expect(page.getByText('创建账户', { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('验证邮箱', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('完成', { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('login page shows session-restore error state with Retry (local no-backend)', async ({ page }) => {
  // Local server returns JSON 404 for /api/*, so restoreSession fails and the
  // login page must surface an error + retry instead of hanging on a spinner.
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible();
});
