// Wallet/orders merge (2026-12-12): one unified table + record-kind
// filter on the orders view, reached from the wallet's "查看全部".
// Synthetic session + synthetic order/ledger payloads only (page.route) —
// no real account, no real backend, no payments.
// Screenshots land in tests/playwright/screenshots/wallet-orders-merge/.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(__dirname, '..', 'screenshots', 'wallet-orders-merge');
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

// Ledger rows interleaved in time order: credit 21:30 is newest, the held
// row 20:30 sits between the expired recharge (21:03) and the consumption
// order (20:00). The held row points at the consumption order on purpose:
// its coin type must never read as that order's status.
const LEDGER_ENTRIES = [
  {
    entryRef: 'entry_credit_001',
    category: 'credit',
    coinType: 'paid_coins',
    amountUnits: 40,
    availableDeltaUnits: null,
    pendingDeltaUnits: null,
    heldDeltaUnits: null,
    totalDeltaUnits: 40,
    relatedOrderRef: null,
    occurredAt: '2026-12-10T21:30:00.000Z',
  },
  {
    entryRef: 'entry_held_002',
    category: 'available_to_held',
    coinType: 'bonus_coins',
    amountUnits: 5,
    availableDeltaUnits: -5,
    pendingDeltaUnits: 0,
    heldDeltaUnits: 5,
    totalDeltaUnits: 0,
    relatedOrderRef: 'order_consumption_50gb',
    occurredAt: '2026-12-10T20:30:00.000Z',
  },
];

const WALLET_SUMMARY = {
  wallet: {
    status: 'active',
    version: 1,
    balances: { paidCoins: 100, bonusCoins: 0, rewardCoins: 0 },
    spendableUnits: 100,
    heldUnits: 5,
    pendingUnits: 0,
  },
};

async function installMergeMocks(page: import('@playwright/test').Page) {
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
  await page.route('**/api/portal/coins/wallet', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WALLET_SUMMARY) }));
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: LEDGER_ENTRIES, nextCursor: null }) }));
}

async function openMerged(page: import('@playwright/test').Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await installMergeMocks(page);
  await page.goto('/#portal=orders', { waitUntil: 'load' });
  await expect(page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Coins 入账')).toBeVisible({ timeout: 20000 });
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
  if (overflow.innerWidth >= 1280) {
    expect(overflow.wrapScroll, 'orders table overflows its wrap').toBeLessThanOrEqual(overflow.wrapClient + 1);
    expect(overflow.btnRight, 'last 查看 button is cut off').not.toBeNull();
    expect(overflow.btnRight as number).toBeLessThanOrEqual(overflow.innerWidth);
  }
}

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

test.describe('wallet-orders merge: desktop interactions', () => {
  test('merged list, record-kind filter, ledger expand, order expand/copy, no console errors', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const errors = await openMerged(page);
    const table = page.getByRole('table', { name: '订单流水' });
    // 2 consumption + 2 recharge + 1 legacy + 2 ledger = 7 rows, newest first.
    await expect(table.locator('tbody tr.portal-order-summary-row')).toHaveCount(7);
    await expect(table.getByText('50 Coins')).toBeVisible();
    await expect(table.getByText('CNY 10.00')).toBeVisible();
    await expect(table.getByText('Coins 入账')).toBeVisible();
    await expect(table.getByText('+40')).toBeVisible();
    // The ledger row shows its coin type, never an order status.
    const ledgerRow = table.getByText('Coins 入账').locator('xpath=ancestor::tr[1]');
    await expect(ledgerRow).toContainText('已购 Coins');
    await expect(ledgerRow).not.toContainText('已完成');
    await expect(ledgerRow).not.toContainText('已到账');
    // Time order: the 21:30 credit sits above the 21:03 expired recharge.
    const firstRow = table.locator('tbody tr.portal-order-summary-row').first();
    await expect(firstRow).toContainText('Coins 入账');
    await expect(table.locator('tbody tr.portal-order-summary-row').nth(1)).toContainText('CNY 10.00');

    // Record-kind filter: activity only, then orders only, then all.
    await page.getByRole('button', { name: /^记录类型/ }).click();
    await page.getByRole('option', { name: '账变记录' }).click();
    await expect(table.locator('tbody tr.portal-order-summary-row')).toHaveCount(2);
    await expect(table.getByText('月付 50 GB')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^订单类型/ })).toBeDisabled();
    await page.getByRole('button', { name: /^记录类型/ }).click();
    await page.getByRole('option', { name: '订单记录' }).click();
    await expect(table.locator('tbody tr.portal-order-summary-row')).toHaveCount(5);
    await expect(table.getByText('Coins 入账')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^订单类型/ })).toBeEnabled();
    await page.getByRole('button', { name: /^记录类型/ }).click();
    await page.getByRole('option', { name: '全部记录' }).click();
    await expect(table.locator('tbody tr.portal-order-summary-row')).toHaveCount(7);

    // Ledger expand: bucket breakdown, related order, no credit claim.
    await page.getByRole('button', { name: /查看：entry_held_002/ }).click();
    const ledgerDetail = page.getByRole('region', { name: '账变详情：entry_held_002' });
    await expect(ledgerDetail).toBeVisible();
    await expect(ledgerDetail.getByText('关联订单')).toBeVisible();
    await expect(ledgerDetail).toContainText('order_consumption_50gb');
    await expect(ledgerDetail).toContainText('-5');
    await expect(ledgerDetail).toContainText('+5');
    await expect(ledgerDetail).not.toContainText('已到账');
    await waitForDetailSettled(page);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-1920-ledger-expanded.png') });

    // Expanding an order collapses the ledger detail: exactly one stays open.
    await page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).click();
    const orderDetail = page.getByRole('region', { name: 'Coins 充值订单详情' });
    await expect(orderDetail).toBeVisible();
    await expect(orderDetail.getByText('预计到账')).toBeVisible();
    await expect(orderDetail).not.toContainText('已到账');
    await expect(page.locator('.portal-order-detail-row')).toHaveCount(1);
    await waitForDetailSettled(page);
    await orderDetail.getByRole('button', { name: '复制订单编号' }).click();
    await expect(page.getByText('已复制')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('wallet view-all navigates to the merged page', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
    await installMergeMocks(page);
    await page.goto('/#portal=wallet', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: '近期账单明细' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('table', { name: '近期 Coins 钱包流水' }).getByText(/Coins 入账$/)).toBeVisible();
    // The left nav no longer carries a "我的订单" entry.
    const nav = page.getByRole('navigation', { name: '用户中心导航' });
    await expect(nav.getByRole('button', { name: '我的订单' })).toHaveCount(0);
    await page.getByRole('button', { name: '查看全部' }).click();
    await expect(page.getByRole('table', { name: '订单流水' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Coins 入账')).toBeVisible();
    await expect(page.getByRole('button', { name: /查看：payorder_7f2f8bc3a24249789d97d5d20bf9ec68/ }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('screenshots across desktop widths and zoom levels', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const errors = await openMerged(page);
    const cases: Array<{ w: number; h: number; name: string }> = [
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
    // Ledger-expanded card at the widths the task names.
    for (const c of [
      { w: 1920, h: 1080, name: '1920-ledger-expanded' },
      { w: 1440, h: 900, name: '1440-ledger-expanded' },
      { w: 1366, h: 768, name: '1366-ledger-expanded' },
      { w: 1280, h: 800, name: '1280-ledger-expanded' },
    ]) {
      await page.setViewportSize({ width: c.w, height: c.h });
      await page.getByRole('button', { name: /查看：entry_held_002/ }).click();
      await expect(page.getByRole('region', { name: '账变详情：entry_held_002' })).toBeVisible();
      await waitForDetailSettled(page);
      await assertNoHorizontalOverflow(page);
      await page.screenshot({ path: path.join(SHOTS, `desktop-${c.name}.png`) });
      await page.getByRole('button', { name: /收起：entry_held_002/ }).click();
      await expect(page.getByRole('region', { name: '账变详情：entry_held_002' })).toHaveCount(0);
    }
    // Browser zoom 90% / 80% at 1440x900, expressed as wider CSS viewports
    // (1440 / 0.9 = 1600 CSS px, 1440 / 0.8 = 1800 CSS px).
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

test.describe('wallet-orders merge: mobile', () => {
  test('390px: merged list + ledger expand fit without horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile size only');
    const errors = await openMerged(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: path.join(SHOTS, 'mobile-390-collapsed.png') });
    await page.getByRole('button', { name: /查看：entry_held_002/ }).click();
    const detail = page.getByRole('region', { name: '账变详情：entry_held_002' });
    await expect(detail).toBeVisible();
    await expect(detail.getByText('关联订单')).toBeVisible();
    await waitForDetailSettled(page);
    // The expanded button's colours transition in; read them after it settles.
    await page.waitForTimeout(600);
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
    await page.screenshot({ path: path.join(SHOTS, 'mobile-390-ledger-expanded.png') });
    expect(errors).toEqual([]);
  });
});
