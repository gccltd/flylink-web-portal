// Cardless unified home (2026-12-12): one LOADING skeleton -> one READY
// swap, core requests in parallel, no duplicate core reads, snapshot cache
// on refresh, unified ERROR + retry, four desktop viewports, measured CLS.
// Synthetic session + synthetic payloads only (page.route).
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { installPerfObservers, collectMetrics } from './helpers/perf';

const SHOTS = path.join(__dirname, '..', 'screenshots', 'home-unified');
const now = new Date();
const SESSION = {
  sessionRef: 'portalctx_' + 'b'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-home-user-0001',
  displayName: 'Mock User',
  authMethod: 'password',
  status: 'active',
};
const ENTITLEMENT = {
  id: 'ent_home_001', plan: 'yearly', status: 'active', usable: true,
  validUntil: new Date(now.getTime() + 300 * 86_400_000).toISOString(),
  quota: { trafficGb: 100 },
  usage: { uploadBytes: 2 * 1024 ** 3, downloadBytes: 8 * 1024 ** 3, usedBytes: 10 * 1024 ** 3 },
};
const WALLET = { wallet: { status: 'active', version: 1, balances: { paidCoins: 330, bonusCoins: 0, rewardCoins: 0 }, spendableUnits: 330, heldUnits: 0, pendingUnits: 0 } };

type Probe = { starts: Record<string, number>; counts: Record<string, number> };

async function installMocks(page: import('@playwright/test').Page, opts: {
  walletDelayMs?: number; stateDelayMs?: number; walletStatus?: () => number;
} = {}): Promise<Probe> {
  const probe: Probe = { starts: {}, counts: {} };
  const mark = (key: string) => {
    probe.counts[key] = (probe.counts[key] ?? 0) + 1;
    if (!(key in probe.starts)) probe.starts[key] = Date.now();
  };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', (r) => r.fulfill(json({})));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill(json({ session: SESSION })));
  await page.route('**/api/portal/commerce/model', async (r) => { mark('model'); await r.fulfill(json({ commerceModel: 'legacy' })); });
  await page.route('**/api/portal/access-requests/current*', async (r) => {
    mark('state');
    if (opts.stateDelayMs) await new Promise((res) => setTimeout(res, opts.stateDelayMs));
    await r.fulfill(json({ items: [], accountEntitlements: [ENTITLEMENT] }));
  });
  await page.route('**/api/portal/security/current', (r) => r.fulfill(json({ security: {} })));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill(json({ payments: { orders: [] } })));
  await page.route('**/api/portal/coins/wallet', async (r) => {
    mark('wallet');
    if (opts.walletDelayMs) await new Promise((res) => setTimeout(res, opts.walletDelayMs));
    const status = opts.walletStatus ? opts.walletStatus() : 200;
    await r.fulfill(json(status === 200 ? WALLET : { error: 'wallet_unavailable' }, status));
  });
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => r.fulfill(json({ entries: [], nextCursor: null })));
  await page.route('**/api/portal/commerce/orders?*', async (r) => { mark('coinOrders'); await r.fulfill(json({ orders: [], nextCursor: null })); });
  await page.route('**/api/portal/coins/recharge/orders', async (r) => { mark('rechargeOrders'); await r.fulfill(json({ recharges: [] })); });
  return probe;
}

test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));

test('unified skeleton -> single READY swap, parallel core, no duplicates, CLS', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop only');
  await page.setViewportSize({ width: 1440, height: 900 });
  const probe = await installMocks(page, { walletDelayMs: 1500, stateDelayMs: 400 });
  await installPerfObservers(page);
  await page.goto('/web/#portal=dashboard', { waitUntil: 'load' });
  // Skeleton first; no core value may appear piecemeal.
  await expect(page.locator('[data-home-phase="LOADING"]')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('330 Coins')).toHaveCount(0);
  await expect(page.getByText('一键导入')).toHaveCount(0);
  // One swap to READY with every core element visible together.
  await expect(page.locator('[data-home-phase="READY"]')).toBeVisible({ timeout: 15000 });
  for (const text of ['当前套餐', '流量额度', '钱包余额', '330 Coins', '订阅链接', '一键导入', 'Clash Verge Rev', 'Clash Mi', 'Hiddify', 'sing-box', '更多客户端', '使用中']) {
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
  }
  // QR column carries no left/right divider lines (Yi 2026-12-12).
  const qrBorders = await page.locator('.portal-home-connect__qr').evaluate((el) => {
    const s = getComputedStyle(el);
    return { left: `${s.borderLeftWidth} ${s.borderLeftStyle}`, right: `${s.borderRightWidth} ${s.borderRightStyle}` };
  });
  expect(qrBorders).toEqual({ left: '0px none', right: '0px none' });
  // Subscription link: single frame, page-coloured, inner input frameless.
  const linkBox = await page.locator('.portal-home-connect__link .portal-subscription-url-field').evaluate((el) => {
    const input = el.querySelector('input')!;
    const fs = getComputedStyle(el);
    const is = getComputedStyle(input);
    const fr = el.getBoundingClientRect();
    const ir = input.getBoundingClientRect();
    return {
      fieldBg: fs.backgroundColor,
      pageBg: getComputedStyle(document.querySelector('.portal-v2-shell')!).backgroundColor,
      inputBorder: `${is.borderTopWidth} ${is.borderTopStyle}`,
      inputBg: is.backgroundColor,
      inputInside: ir.left >= fr.left && ir.right <= fr.right && ir.top >= fr.top && ir.bottom <= fr.bottom,
    };
  });
  expect(linkBox.inputBorder).toBe('0px none');
  expect(linkBox.inputBg).toBe('rgba(0, 0, 0, 0)');
  // Transparent frame background = page colour shows through (同色).
  expect(['rgba(0, 0, 0, 0)', linkBox.pageBg]).toContain(linkBox.fieldBg);
  expect(linkBox.inputInside).toBe(true);
  await page.screenshot({ path: path.join(SHOTS, 'home-qr-no-dividers.png') });
  await expect(page.getByText(/剩余 \d+ 天/)).toBeVisible();
  await expect(page.getByText(/已使用 10%/)).toBeVisible();
  // Removed layers stay removed.
  for (const gone of ['近期订单', '连接管理', '扫码导入订阅', '导入到客户端', '使用提示']) {
    await expect(page.getByText(gone)).toHaveCount(0);
  }
  // Parallel evidence: wallet started before the state read finished
  // (state was delayed 400ms), not serially after it.
  expect(probe.starts.wallet).toBeDefined();
  expect(probe.starts.state).toBeDefined();
  expect(probe.starts.wallet - probe.starts.state).toBeLessThan(400);
  // No duplicate core reads; no recent-orders reads on the web home.
  expect(probe.counts.wallet).toBe(1);
  expect(probe.counts.state).toBe(1);
  expect(probe.counts.coinOrders ?? 0).toBe(0);
  expect(probe.counts.rechargeOrders ?? 0).toBe(0);
  await page.waitForTimeout(600);
  const metrics = await collectMetrics(page, 'home-unified', testInfo.project.name);
  fs.writeFileSync(path.join(SHOTS, 'metrics.json'), JSON.stringify({ metrics, probe }, null, 2));
  console.log('HOME_METRICS', JSON.stringify({ cls: metrics.cls, fcpMs: metrics.fcpMs, lcpMs: metrics.lcpMs, requests: metrics.requests }));
  expect(metrics.cls).not.toBeNull();
  expect(metrics.cls!).toBeLessThan(0.1);
});

test('snapshot cache shows whole home on refresh, then swaps to fresh once', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop only');
  await page.setViewportSize({ width: 1440, height: 900 });
  await installMocks(page, { walletDelayMs: 0 });
  await page.goto('/web/#portal=dashboard', { waitUntil: 'load' });
  await expect(page.locator('[data-home-phase="READY"][data-home-source="fresh"]')).toBeVisible({ timeout: 15000 });
  const cached = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('home-snapshot')));
  expect(cached).toHaveLength(1);
  expect(cached[0]).not.toContain(SESSION.userRef);
  const raw = await page.evaluate((k) => localStorage.getItem(k) ?? '', cached[0]);
  expect(raw).not.toMatch(/https?:\/\//);
  // Refresh with a slow wallet: cached snapshot presents immediately.
  await page.unrouteAll({ behavior: 'wait' }).catch(() => undefined);
  await installMocks(page, { walletDelayMs: 1500 });
  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('[data-home-phase="READY"][data-home-source="cache"]')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('330 Coins')).toBeVisible();
  await expect(page.locator('[data-home-phase="READY"][data-home-source="fresh"]')).toBeVisible({ timeout: 15000 });
});

test('core failure shows unified ERROR and retry recovers', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop only');
  let walletStatus = 500;
  await installMocks(page, { walletStatus: () => walletStatus });
  await page.goto('/web/#portal=dashboard', { waitUntil: 'load' });
  await expect(page.locator('[data-home-phase="ERROR"]')).toBeVisible({ timeout: 20000 });
  walletStatus = 200;
  await page.getByRole('button', { name: '重新加载' }).click();
  await expect(page.locator('[data-home-phase="READY"]')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('330 Coins')).toBeVisible();
});

for (const [w, h] of [[1920, 1080], [1600, 900], [1440, 900], [1366, 768]] as const) {
  test(`viewport ${w}x${h} no overflow`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop only');
    await page.setViewportSize({ width: w, height: h });
    await installMocks(page, {});
    await page.goto('/web/#portal=dashboard', { waitUntil: 'load' });
    await expect(page.locator('[data-home-phase="READY"]')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    await page.screenshot({ path: path.join(SHOTS, `home-${w}x${h}.png`) });
  });
}
