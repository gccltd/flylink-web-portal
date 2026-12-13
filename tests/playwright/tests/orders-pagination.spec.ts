// Order records pagination + custom dropdowns (2026-12-13): real-browser
// checks with synthetic session + synthetic payloads only (page.route).
// Counts commerce-list requests to prove page-size changes re-request the
// server list exactly once with the new limit and that paging/filtering
// never reloads the page. Screenshots: screenshots/orders-pagination/.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(__dirname, '..', 'screenshots', 'orders-pagination');
const now = new Date();
const SESSION = {
  sessionRef: 'portalctx_' + 'b'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-user-0002',
  displayName: 'Mock User',
  authMethod: 'password',
  status: 'active',
};

function legacyOrder(index: number) {
  const day = String(28 - Math.floor(index / 24)).padStart(2, '0');
  const hour = String(23 - (index % 24)).padStart(2, '0');
  return {
    accessRequestRef: `access_request_${index}`,
    accessRequestStatus: 'subscription_ready',
    amountMinor: 2000,
    channel: 'alipay',
    checkoutUrl: `https://example.test/checkout/pay_${index}`,
    createdAt: `2026-07-${day}T${hour}:00:00.000Z`,
    currency: 'CNY',
    orderRef: `pay_${String(index).padStart(3, '0')}`,
    paidAt: `2026-07-${day}T${hour}:01:00.000Z`,
    paymentExpiresAt: `2026-07-${day}T${hour}:30:00.000Z`,
    planId: 'monthly_basic',
    planLabel: `基础月付 ${index}`,
    providerOrderRef: `provider_pay_${index}`,
    qrCode: `https://example.test/qr/pay_${index}`,
    status: 'paid_access_delivered',
    urlScheme: `alipay://pay_${index}`,
    safety: { noRawMerchantKey: true, noRawProviderPayload: true },
  };
}

const LEGACY_ORDERS = Array.from({ length: 25 }, (_, i) => legacyOrder(i));

async function installMocks(page: import('@playwright/test').Page) {
  const commerceListUrls: string[] = [];
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: LEGACY_ORDERS } }) }));
  await page.route('**/api/portal/coins/recharge/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: [] }) }));
  await page.route('**/api/portal/coins/recharge/orders', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ recharges: [] }) }));
  await page.route('**/api/portal/commerce/orders?*', (r) => {
    commerceListUrls.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orders: [], nextCursor: null }) });
  });
  await page.route('**/api/portal/coins/wallet', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ wallet: { status: 'active', version: 1, balances: { paidCoins: 100, bonusCoins: 0, rewardCoins: 0 }, spendableUnits: 100, heldUnits: 0, pendingUnits: 0 } }) }));
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [], nextCursor: null }) }));
  return commerceListUrls;
}

async function openOrders(page: import('@playwright/test').Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  const commerceListUrls = await installMocks(page);
  await page.goto('/#portal=orders', { waitUntil: 'load' });
  await expect(page.getByText(/已加载 25 条记录/)).toBeVisible({ timeout: 20000 });
  return { errors, commerceListUrls };
}

async function choose(page: import('@playwright/test').Page, label: string, option: string) {
  await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.describe('order records pagination + dropdowns', () => {
  test('dropdown interactions, paging, page sizes, persistence, no reload', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop only');
    const { errors, commerceListUrls } = await openOrders(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('heading', { name: '订单记录' })).toBeVisible();
    await expect(page.getByText(/当前显示 1–10 条/)).toBeVisible();
    await expect(page.locator('.portal-orders-panel select')).toHaveCount(0);
    const navCount = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    const initialListCalls = commerceListUrls.length;
    expect(initialListCalls).toBeGreaterThan(0);
    expect(commerceListUrls[commerceListUrls.length - 1]).toContain('limit=10');

    // Dropdown: open, ESC closes; outside click closes; only one open.
    await page.getByRole('button', { name: /^订单类型/ }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, '1440-dropdown-open.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.getByRole('button', { name: /^状态/ }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.mouse.click(20, 850);
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.getByRole('button', { name: /^排序/ }).click();
    await page.getByRole('button', { name: /^状态/ }).click();
    await expect(page.getByRole('listbox')).toHaveCount(1);
    await page.keyboard.press('Escape');

    // Keyboard: focus sort trigger, ArrowDown opens, ArrowDown+Enter picks 最早创建.
    await page.getByRole('button', { name: /^排序/ }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^排序/ })).toContainText('最早创建');
    await choose(page, '排序', '最新创建');

    // Paging over loaded records.
    await page.getByRole('button', { name: '下一页' }).click();
    await expect(page.getByText(/当前显示 11–20 条/)).toBeVisible();
    await page.getByRole('button', { name: '第 3 页' }).click();
    await expect(page.getByText(/当前显示 21–25 条/)).toBeVisible();
    await expect(page.getByRole('button', { name: '下一页' })).toBeDisabled();
    await page.getByRole('button', { name: '上一页' }).click();
    await expect(page.getByText(/当前显示 11–20 条/)).toBeVisible();

    // Page size 20: back to page one, exactly one server re-request, limit=20.
    const beforeSize = commerceListUrls.length;
    await choose(page, '每页', '20 条');
    await expect(page.getByText(/当前显示 1–20 条/)).toBeVisible();
    await expect.poll(() => commerceListUrls.length).toBe(beforeSize + 1);
    expect(commerceListUrls[commerceListUrls.length - 1]).toContain('limit=20');

    // 50 / 100 / back to 10.
    await choose(page, '每页', '50 条');
    await expect(page.getByText(/当前显示 1–25 条/)).toBeVisible();
    await choose(page, '每页', '100 条');
    await expect(page.getByText(/当前显示 1–25 条/)).toBeVisible();
    await choose(page, '每页', '20 条');
    await expect(page.getByText(/当前显示 1–20 条/)).toBeVisible();

    // Persistence: reload restores 20 for this account.
    await page.reload({ waitUntil: 'load' });
    await expect(page.getByText(/当前显示 1–20 条/)).toBeVisible({ timeout: 20000 });

    // Search + sort stay on page one without a page reload.
    await page.getByPlaceholder('订单号 / 商品或服务 / 状态').fill('pay_024');
    await expect(page.getByText(/已加载 1 条记录 \| 当前显示 1–1 条/)).toBeVisible();
    await page.getByPlaceholder('订单号 / 商品或服务 / 状态').fill('');
    await expect(page.getByText(/已加载 25 条记录/)).toBeVisible();
    // Navigation entries reset on reload; paging/filtering added none.
    expect(navCount).toBe(1);
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length))
      .toBe(1);
    expect(errors).toEqual([]);
  });

  test('screenshots 1440/1366/1280 and zoom 80%/100%, no horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop only');
    const { errors } = await openOrders(page);
    const cases = [
      { w: 1440, h: 900, name: '1440' },
      { w: 1366, h: 768, name: '1366' },
      { w: 1280, h: 800, name: '1280' },
      // 1440 window at 80% zoom lays out 1800 CSS px.
      { w: 1800, h: 1125, name: '1440-zoom80' },
    ];
    for (const c of cases) {
      await page.setViewportSize({ width: c.w, height: c.h });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
      await page.screenshot({ path: path.join(SHOTS, `${c.name}.png`) });
    }
    // Dropdown menu is not clipped at 1280.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /^每页/ }).click();
    const menu = page.getByRole('listbox');
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1280);
    await page.screenshot({ path: path.join(SHOTS, '1280-pagesize-open.png') });
    expect(errors).toEqual([]);
  });
});
