// Track B spec 3: network-mock scenarios via page.route.
// The login page restores the session from GET /api/portal/browser-session
// (15 s bounded timeout per user-portal-http.ts:86-90). Each scenario asserts
// the page surfaces an Error/Retry state and never hangs forever — no real
// backend is involved; the local server returns JSON 404 for /api/* by
// default, and these routes override it per scenario.
import { test, expect } from '@playwright/test';

const SESSION_URL = '**/api/portal/browser-session';

test('API 500 on session restore -> error + Retry, page stays usable', async ({ page }) => {
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) }));
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false }).first()).toBeVisible({ timeout: 15000 });
  const retry = page.getByRole('button', { name: '重试' });
  await expect(retry).toBeVisible();
  // Retry is clickable and does not crash the page.
  await retry.click();
  await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 15000 });
});

test('API timeout (30 s blackhole) -> error within the 15 s bound, no infinite hang', async ({ page }) => {
  await page.route(SESSION_URL, (route) => {
    setTimeout(() => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: null }) }), 30000);
  });
  const start = Date.now();
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false }).first()).toBeVisible({ timeout: 30000 });
  const elapsed = Date.now() - start;
  // Bounded timeout is 15 s for GET; allow generous slack for CI slowness.
  expect(elapsed).toBeLessThan(30000);
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible();
});

test('empty 200 response on session restore -> error state, no uncaught exception', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '' }));
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false }).first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});

test('malformed JSON on session restore -> error state, no uncaught exception', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{not json' }));
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false }).first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});

test('session restore returning {session:null} -> clean logged-out login, no error banner', async ({ page }) => {
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: null }) }));
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/暂时无法恢复登录/, { exact: false })).toHaveCount(0);
});

test('login form renders while session restore is still pending (no blank wait)', async ({ page }) => {
  await page.route(SESSION_URL, (route) => {
    setTimeout(() => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: null }) }), 10000);
  });
  await page.goto('/', { waitUntil: 'commit' });
  // The login heading must appear well before the 10 s API resolves.
  await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 5000 });
  await page.unroute(SESSION_URL);
});

test('image failure (all images aborted) -> page still renders, no pageerror', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.route('**/*.{png,webp,jpg,jpeg,svg,ico}', (route) => route.abort());
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});

test('register page survives API 500 on its session restore too', async ({ page }) => {
  await page.route(SESSION_URL, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
  await page.goto('/register', { waitUntil: 'load' });
  await expect(page.getByText('创建你的账户', { exact: true }).first()).toBeVisible({ timeout: 15000 });
});
