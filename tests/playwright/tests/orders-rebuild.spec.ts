// Orders rebuild (2026-12-11): real-browser checks + screenshots for the
// compact inline detail card. Synthetic session + synthetic order payloads
// only (page.route) — no real account, no real backend, no payments.
// Screenshots land in tests/playwright/screenshots/orders-rebuild/.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(__dirname, '..', 'screenshots', 'orders-rebuild');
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

const PLAN_OFFER = {
  offerRef: 'offer_monthly_50gb',
  offerVersionRef: 'offerversion_monthly_50gb_1',
  category: 'plan',
  title: { zh: '月付 50 GB', en: 'Monthly 50 GB' },
  summary: { zh: '每月 50 GB', en: '50 GB each month' },
  importantNotices: { zh: ['购买后自动交付'], en: ['Delivered automatically after purchase'] },
  baseCoinUnits: 20,
  referencePrice: { currency: 'CNY', amountMinor: 2000 },
  acceptedCoinTypes: ['paid_coins'],
  delivery: {
    kind: 'subscription_plan',
    durationDays: 30,
    monthlyTrafficGb: 50,
    trafficGb: null,
    neverExpires: false,
    discountBasisPoints: 500,
  },
};

function consumptionOrder(orderRef: string, createdAt: string, paymentStatus: string, fulfillmentStatus: string) {
  return {
    orderRef,
    offer: PLAN_OFFER,
    amountUnits: 20,
    allocation: [{ coinType: 'paid_coins', amountUnits: 20 }],
    paymentStatus,
    cancelUntil: '2026-12-10T20:30:00.000Z',
    fulfillment: { status: fulfillmentStatus, safeCode: null },
    createdAt,
    updatedAt: createdAt,
  };
}

function rechargeOrder(
  orderRef: string,
  createdAt: string,
  expectedPaidCoinUnits: number,
  amountMinor: number,
  status: string,
) {
  return {
    orderRef,
    offerRef: 'coins_10',
    quoteVersion: 1,
    expectedPaidCoinUnits,
    amountMinor,
    currency: 'CNY',
    currencyExponent: 2,
    adapterKey: 'chaojipay_v1',
    paymentMethod: 'alipay',
    status,
    providerOrderRef: null,
    nextAction: null,
    walletOperationRef: null,
    walletLotRef: null,
    expiresAt: '2026-12-10T21:30:00.000Z',
    createdAt,
    updatedAt: createdAt,
  };
}

const CONSUMPTION_ORDERS = [
  consumptionOrder('order_consumption_50gb', '2026-12-10T20:00:00.000Z', 'captured', 'delivered'),
  consumptionOrder('order_consumption_failed', '2026-12-08T20:00:00.000Z', 'capture_failed', 'not_requested'),
];

const RECHARGE_ORDERS = [
  // Long ref on purpose: the concept's payorder_… (39 chars) must not break layout.
  rechargeOrder('payorder_7f2f8bc3a24249789d97d5d20bf9ec68', '2026-12-10T21:03:00.000Z', 10, 1000, 'expired'),
  rechargeOrder('payorder_9a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', '2026-12-10T19:00:00.000Z', 50, 5000, 'credited'),
];

const LEGACY_ORDERS = [
  {
    accessRequestRef: 'access_request_001',
    accessRequestStatus: 'subscription_ready',
    amountMinor: 2000,
    channel: 'alipay',
    checkoutUrl: 'https://example.test/checkout/pay_001',
    createdAt: '2026-12-09T13:00:00.000Z',
    currency: 'CNY',
    orderRef: 'pay_001',
    paidAt: '2026-12-09T13:01:00.000Z',
    paymentExpiresAt: '2026-12-09T13:30:00.000Z',
    planId: 'monthly_basic',
    planLabel: '基础月付',
    providerOrderRef: 'provider_pay_001',
    qrCode: 'https://example.test/qr/pay_001',
    status: 'payment_failed',
    urlScheme: 'alipay://pay_001',
    safety: { noRawMerchantKey: true, noRawProviderPayload: true },
  },
];

async function installOrdersMocks(page: import('@playwright/test').Page) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: LEGACY_ORDERS } }) }));
  await page.route('**/api/portal/coins/recharge/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: [] }) }));
  await page.route('**/api/portal/coins/recharge/orders', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ recharges: RECHARGE_ORDERS }) }));
  await page.route('**/api/portal/commerce/orders?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orders: CONSUMPTION_ORDERS, nextCursor: null }) }));
  await page.route('**/api/portal/commerce/orders/*', (r) => {
    const ref = decodeURIComponent(r.request().url().split('/').pop() ?? '');
    const order = CONSUMPTION_ORDERS.find((o) => o.orderRef === ref) ?? CONSUMPTION_ORDERS[0];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ order }) });
  });
}

async function openOrders(page: import('@playwright/test').Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await installOrdersMocks(page);
  await page.goto('/#portal=orders', { waitUntil: 'load' });
  await expect(page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).first()).toBeVisible({ timeout: 20000 });
  return errors;
}

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => {
    const wrap = document.querySelector('.portal-order-table-wrap');
    const lastView = document.querySelector('.portal-order-view:last-of-type');
    const btn = lastView?.getBoundingClientRect();
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      wrapScroll: wrap?.scrollWidth ?? 0,
      wrapClient: wrap?.clientWidth ?? 0,
      btnRight: btn ? Math.round(btn.right) : null,
    };
  });
  expect(overflow.scrollWidth, `document horizontal overflow at ${overflow.innerWidth}px`).toBeLessThanOrEqual(overflow.innerWidth + 1);
  // Wrap-level: the orders table must fit its own scroll container, and
  // the last 查看 button must be fully inside the viewport (no scrolling
  // to reach the action column). Mobile (390px) keeps an internally
  // scrolling table by design, so this half only runs at desktop widths.
  if (overflow.innerWidth >= 1280) {
    expect(overflow.wrapScroll, 'orders table overflows its wrap').toBeLessThanOrEqual(overflow.wrapClient + 1);
    expect(overflow.btnRight, 'last 查看 button is cut off').not.toBeNull();
    expect(overflow.btnRight as number).toBeLessThanOrEqual(overflow.innerWidth);
  }
}

// The detail card opens with a 0.22s grid-rows animation whose start is
// deferred to requestAnimationFrame, so "visible" can resolve while the
// card is still ~0px tall (especially on a loaded machine). Screenshots
// and assertions that need the open card must wait for the settled height.
async function waitForDetailSettled(page: import('@playwright/test').Page) {
  await page.waitForFunction(
    () => {
      const wrap = document.querySelector('.portal-order-detail-expand');
      const region = document.querySelector('.portal-order-detail');
      return (
        wrap?.getAttribute('data-expanded') === 'true' &&
        (wrap?.getBoundingClientRect().height ?? 0) > 100 &&
        (region?.getBoundingClientRect().height ?? 0) > 100
      );
    },
    undefined,
    { timeout: 15000 },
  );
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.describe('orders rebuild: desktop interactions', () => {
  test('list loads, expand/collapse/copy work, no console errors', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const errors = await openOrders(page);
    const table = page.getByRole('table', { name: '订单流水' });
    await expect(table.getByText('50 Coins')).toBeVisible();
    await expect(table.getByText('CNY 10.00')).toBeVisible();
    await expect(table.getByText('已过期')).toBeVisible();

    const firstRef = 'payorder_7f2f8bc3a24249789d97d5d20bf9ec68';
    // The button's accessible name flips 查看 <-> 收起 on toggle, so a
    // locator pinned to one name goes stale after the click; match on the
    // order ref, which is in the name in both states.
    const firstAction = () => page.getByRole('button', { name: new RegExp(firstRef) });
    const action = page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ });
    await action.click();
    const detail = page.getByRole('region', { name: 'Coins 充值订单详情' });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('heading', { name: '订单详情' })).toBeVisible();
    await expect(detail.getByText('预计到账')).toBeVisible();
    await expect(detail.getByText('10 Coins').first()).toBeVisible();
    // Expired is its own state: never a payment failure, never "actually credited".
    await expect(detail).not.toContainText('已到账');
    await expect(detail).not.toContainText('支付失败');
    await waitForDetailSettled(page);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-1920-expanded.png') });

    await detail.getByRole('button', { name: '复制订单编号' }).click();
    await expect(page.getByText('已复制')).toBeVisible();
    await expect(firstAction()).toContainText('收起');

    // Switch to another order: exactly one detail row stays open.
    await page.getByRole('button', { name: /查看：payorder_9a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/ }).click();
    await expect(page.locator('.portal-order-detail-row')).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Coins 充值订单详情' })).toContainText('payorder_9a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6');
    await expect(firstAction()).toContainText('查看');

    // Type filter, search, status filter, sort (custom dropdowns).
    const choose = async (label: string, option: string) => {
      await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
      await page.getByRole('option', { name: option }).click();
    };
    await choose('订单类型', 'Coins充值订单');
    await expect(table.getByText('50 Coins')).toBeVisible();
    await expect(table.getByText('月付 50 GB')).toHaveCount(0);
    await choose('订单类型', '全部');
    await page.getByPlaceholder('订单号 / 商品或服务 / 状态').fill('50 Coins');
    await expect(table.getByText('CNY 50.00')).toBeVisible();
    await expect(table.getByText('CNY 10.00')).toHaveCount(0);
    await page.getByPlaceholder('订单号 / 商品或服务 / 状态').fill('');
    await choose('状态', '已关闭');
    await expect(table.getByText('CNY 10.00')).toBeVisible();
    await expect(table.getByText('CNY 50.00')).toHaveCount(0);
    await choose('状态', '全部状态');
    await choose('排序', '最早创建');
    const firstRow = table.locator('tbody tr.portal-order-summary-row').first();
    await expect(firstRow).toContainText('需要处理');

    expect(errors).toEqual([]);
  });

  test('screenshots across desktop widths and zoom levels', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const errors = await openOrders(page);
    const cases: Array<{ w: number; h: number; name: string; zoom?: number }> = [
      { w: 1920, h: 1080, name: '1920-collapsed' },
      { w: 1600, h: 900, name: '1600-collapsed' },
      { w: 1440, h: 900, name: '1440-collapsed' },
      { w: 1366, h: 768, name: '1366-collapsed' },
      { w: 1280, h: 800, name: '1280-collapsed' },
    ];
    for (const c of cases) {
      await page.setViewportSize({ width: c.w, height: c.h });
      await page.waitForTimeout(400);
      await assertNoHorizontalOverflow(page);
      await page.screenshot({ path: path.join(SHOTS, `desktop-${c.name}.png`) });
    }
    // Expanded card at the widths the task names.
    for (const c of [
      { w: 1920, h: 1080, name: '1920-expanded' },
      { w: 1440, h: 900, name: '1440-expanded' },
      { w: 1366, h: 768, name: '1366-expanded' },
      { w: 1280, h: 800, name: '1280-expanded' },
    ]) {
      await page.setViewportSize({ width: c.w, height: c.h });
      await page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).click();
      await expect(page.getByRole('region', { name: 'Coins 充值订单详情' })).toBeVisible();
      await waitForDetailSettled(page);
      await assertNoHorizontalOverflow(page);
      await page.screenshot({ path: path.join(SHOTS, `desktop-${c.name}.png`) });
      await page.getByRole('button', { name: /收起：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).click();
      await expect(page.getByRole('region', { name: 'Coins 充值订单详情' })).toHaveCount(0);
    }
    // Browser zoom 90% / 80% at 1440x900. A manual CDP metrics override
    // changes window.innerWidth but Playwright's screenshot re-applies the
    // context viewport, so the zoom shots came out byte-identical to the
    // 100% shot; Emulation.setPageScaleFactor has the same problem. Zoom
    // is therefore done through Playwright's own viewport: a 1440px window
    // at 90% zoom lays out 1600 CSS px (1440 / 0.9), at 80% it lays out
    // 1800 CSS px, so those are the viewport sizes used. The overflow
    // assertion below runs against the zoomed layout width either way.
    for (const [zoom, cssW, cssH] of [
      [0.9, 1600, 1000],
      [0.8, 1800, 1125],
    ] as const) {
      await page.setViewportSize({ width: cssW, height: cssH });
      await page.waitForTimeout(400);
      await assertNoHorizontalOverflow(page);
      await page.screenshot({ path: path.join(SHOTS, `desktop-1440-zoom${Math.round(zoom * 100)}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(errors).toEqual([]);
  });
});

test.describe('orders rebuild: mobile', () => {
  test('390px: list + expanded card fit without horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile size only');
    const errors = await openOrders(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-390-collapsed.png') });
    await page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).click();
    const detail = page.getByRole('region', { name: 'Coins 充值订单详情' });
    await expect(detail).toBeVisible();
    await expect(detail.getByText('预计到账')).toBeVisible();
    await waitForDetailSettled(page);
    // The expanded 收起 button must stay a filled button: the collapsed
    // hover tint used to repaint it pale while its text stayed white.
    // Its color transitions 0.15s from accent to white on expand, so
    // read the computed style only after that transition has settled:
    // a fast runner reads it mid-flight (rgb(199,212,245) at ~90ms)
    // while a slow one happens to read it after. This waits out the
    // transition; the assertions below are unchanged.
    await page.waitForTimeout(250);
    const expandedBtn = await page.evaluate(() => {
      const btn = document.querySelector('.portal-order-view[data-expanded="true"]') as HTMLElement | null;
      const cs = btn ? getComputedStyle(btn) : null;
      return { backgroundColor: cs?.backgroundColor ?? null, color: cs?.color ?? null };
    });
    // Order-records redesign (2026-12-13): 查看/收起 is blue text with a
    // chevron, no filled button in either state.
    expect(expandedBtn.color).toBe('rgb(29, 78, 216)');
    expect(expandedBtn.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    await page.waitForTimeout(400);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-390-expanded.png') });
    await detail.getByRole('button', { name: '复制订单编号' }).click();
    await expect(page.getByText('已复制')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
