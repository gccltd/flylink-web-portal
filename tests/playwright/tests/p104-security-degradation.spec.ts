// P1-04 regression: /api/portal/security/current must never break hydration.
//
// Legacy path (Cognito flag off): fetchCurrentState awaits security/current
// serially, and the walletFirst path awaits it inside Promise.all — with no
// timeout and no fallback. A 503 (or a hang) there used to fail the whole
// hydration: the portal fell to the "unavailable" screen (503) or sat on
// "restoring" forever (hang). After the fix the security read is bounded to
// 15 s and degrades to fallback flags marked degraded, so hydration
// completes and the profile page says the security state is temporarily
// unavailable instead of showing a false "not bound".
//
// Synthetic session only (page.route, no real account, no real backend).
// The walletFirst Promise.all branch is covered at the unit level in
// tests/load/load-http-business-timeout.test.ts; this spec pins the
// page-level outcome for the legacy fetchCurrentState path.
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
}

test('P1-04: security/current 503 still hydrates to the dashboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  // Override registered last so it wins over the base mock above.
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'portal request failed' }) }));
  const started = Date.now();
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });
  await expect(page.getByText('账户概览').first()).toBeVisible({ timeout: 20000 });
  const elapsedMs = Date.now() - started;
  // eslint-disable-next-line no-console
  console.log(`P1-04 503-case: dashboard visible after ${elapsedMs} ms`);
  await expect(page.getByText('暂时无法恢复登录')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(elapsedMs).toBeLessThan(20000);
});

test('P1-04: security/current hang still hydrates within the 15 s bound', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  await page.route('**/api/portal/security/current', () => new Promise(() => {}));
  const started = Date.now();
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });
  await expect(page.getByText('账户概览').first()).toBeVisible({ timeout: 30000 });
  const elapsedMs = Date.now() - started;
  // eslint-disable-next-line no-console
  console.log(`P1-04 hang-case: dashboard visible after ${elapsedMs} ms`);
  await expect(page.getByText('暂时无法恢复登录')).toHaveCount(0);
  expect(errors).toEqual([]);
  // 15 s read bound + hydration overhead; must not sit on "restoring" past ~25 s.
  expect(elapsedMs).toBeLessThan(25000);
});

test('P1-04: security/current 503 shows a degraded notice on the profile page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'portal request failed' }) }));
  await page.goto('/#portal=profile', { waitUntil: 'load' });
  await expect(page.getByText('个人中心').first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('安全状态暂不可用').first()).toBeVisible({ timeout: 5000 });
  // Degraded state must not present a false "not bound" + live bind button.
  await expect(page.getByRole('button', { name: '立即绑定' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
