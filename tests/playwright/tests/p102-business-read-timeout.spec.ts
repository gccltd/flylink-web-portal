// P1-02 regression: business reads must time out instead of hanging forever.
//
// The commerce client and the generic business reads in user-portal-http.ts
// had no timeout: a hung listOffers / listOrders / fetchCurrentResource /
// fetchPaymentOrders stayed pending past 60 s (pinned in Phase 2 track A).
// Since the fix, every GET business read is bounded to 15 s (the same bound
// wallet/referral already had): the marketplace panel reaches its error +
// retry state, and hydration no longer stalls on the orders read.
//
// Synthetic session only (page.route, no real account, no real backend).
// Business POST writes are deliberately NOT bounded here — aborting a
// mutation mid-flight needs a per-endpoint retry-safety audit first.
import { test, expect } from '@playwright/test';

const now = new Date();
const SESSION = {
  sessionRef: 'portalctx_' + 'a'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-user-0001',
  displayName: 'Mock User',
  authMethod: 'password',
  status: 'active',
};

async function installBaseMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  await page.route('**/api/portal/catalog/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: [] }) }));
}

test('P1-02: hung catalog offers reach the marketplace error + retry state within 25 s', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  await page.route('**/api/portal/catalog/offers', () => new Promise(() => {}));
  const started = Date.now();
  await page.goto('/#portal=marketplace', { waitUntil: 'load' });
  await expect(page.locator('[data-state="error"]').first()).toBeVisible({ timeout: 25000 });
  const elapsedMs = Date.now() - started;
  // eslint-disable-next-line no-console
  console.log(`P1-02 marketplace hang: error state visible after ${elapsedMs} ms`);
  await expect(page.getByRole('button', { name: '重试' }).first()).toBeVisible();
  expect(errors).toEqual([]);
  expect(elapsedMs).toBeLessThan(25000);
});

test('P1-02: hung payments/current no longer stalls hydration past 25 s', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  await page.route('**/api/portal/payments/current*', () => new Promise(() => {}));
  const started = Date.now();
  await page.goto('/#portal=orders', { waitUntil: 'load' });
  // "订单记录" is the orders view heading — the login shell shown while
  // hydration is pending does not contain it, so this proves hydration
  // finished instead of stalling on the hung orders read.
  await expect(page.getByText('订单记录').first()).toBeVisible({ timeout: 25000 });
  const elapsedMs = Date.now() - started;
  // eslint-disable-next-line no-console
  console.log(`P1-02 orders hang: orders view visible after ${elapsedMs} ms`);
  expect(errors).toEqual([]);
  expect(elapsedMs).toBeLessThan(25000);
});
