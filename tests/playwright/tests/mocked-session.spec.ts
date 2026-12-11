// Track B spec 5: mocked-session per-view rendering + performance.
// Same synthetic session mocks as scripts/mocked-session-probe.mjs (a fake
// sessionRef + empty-state hydration payloads, page.route only — no real
// account, no real backend). Measures the portal views themselves (which are
// unreachable logged-out) and records each view's panel error/retry states.
// Metrics are labelled "mocked-session" in the baseline JSON: they describe
// empty-state rendering with synthetic API payloads, NOT production data.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { installPerfObservers, collectMetrics } from './helpers/perf';

const OUT = path.join(__dirname, '..', 'metrics-mocked');
const SHOTS = path.join(__dirname, '..', 'screenshots');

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

async function installSessionMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
}

// View -> a heading/marker that proves the view itself rendered.
const VIEWS: Record<string, RegExp> = {
  dashboard: /账户概览/,
  marketplace: /商城/,
  orders: /我的订单|订单/,
  wallet: /Coins 钱包/,
  referrals: /推荐奖励|邀请奖励中心/,
  profile: /个人中心/,
};

test.beforeAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
});

for (const [view, marker] of Object.entries(VIEWS)) {
  test(`mocked-session perf #portal=${view}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    let requests = 0;
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    page.on('request', () => requests++);
    await installSessionMocks(page);
    await installPerfObservers(page);
    await page.goto(`/#portal=${view}`, { waitUntil: 'load' });
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('账号登录', { exact: true })).toHaveCount(0);
    await page.waitForTimeout(2500);
    const m = await collectMetrics(page, `mocked-${view}`, testInfo.project.name);
    m.requests = requests;
    m.pageErrors = errors;
    // Record which retry/error affordances the view shows under synthetic payloads.
    const retryButtons = await page.getByRole('button', { name: /重试|重新加载/ }).count();
    (m as any).retryButtonsVisible = retryButtons;
    (m as any).session = 'mocked-synthetic-empty-state';
    fs.writeFileSync(path.join(OUT, `${testInfo.project.name}-mocked-${view}.json`), JSON.stringify(m, null, 2));
    await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-mocked-${view}.png`) });
    expect(errors).toEqual([]);
    expect(m.fcpMs).not.toBeNull();
  });
}
