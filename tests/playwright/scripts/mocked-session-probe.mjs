// Mocked-session probe (NOT part of the pass/fail suite): can the portal views
// render at all without a real account, by mocking ONLY the session-restore
// and hydration endpoints with synthetic empty-state payloads?
// No real credentials, no real account, no network backend — page.route only.
// If it works, per-view metrics are labelled "mocked-session (synthetic API
// payloads)" in the report; if it fails, the gap is recorded honestly.
import { chromium } from 'playwright-core';

const exe = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const BASE = 'http://127.0.0.1:4173';

const now = new Date();
const session = {
  sessionRef: 'portalctx_' + 'a'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-user-0001',
  displayName: 'Mock User',
  authMethod: 'password',
  status: 'active',
};

const browser = await chromium.launch({ headless: true, executablePath: exe, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE-ERR', m.text().slice(0, 200)); });

// NOTE: Playwright matches routes in REVERSE registration order, so the
// catch-all must be registered FIRST and the specific mocks after it.
await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session }) }));
await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));

for (const view of ['dashboard', 'marketplace', 'orders', 'wallet', 'referrals', 'profile']) {
  await page.goto(`${BASE}/#portal=${view}`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(3000);
  const text = await page.evaluate(() => document.body.innerText.slice(0, 300).replace(/\n+/g, ' | '));
  const loginVisible = await page.getByText('账号登录', { exact: true }).first().isVisible().catch(() => false);
  console.log(`--- #portal=${view} loginVisible=${loginVisible}\n    ${text}`);
  await page.screenshot({ path: `mocked-${view}.png` });
}
await browser.close();
console.log('PROBE DONE');
