// Font convergence (Yi, 2026-12-12): the user portal speaks in four type
// tiers — title 20+, subtitle 16, body 14, aux 12 — with display
// exceptions (greeting, KPI values, prices) above the title tier.
// Synthetic session + synthetic catalog/wallet/order/referral payloads
// only (page.route) — no real account, no real backend, no payments.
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

function planOffer(offerRef: string, title: string, amount: number, days: number, gb: number) {
  return {
    offerRef,
    offerVersionRef: `${offerRef}_v1`,
    category: 'plan',
    title: { zh: title, en: title },
    summary: { zh: '服务端套餐说明', en: 'Server plan summary' },
    importantNotices: { zh: ['按订单状态交付'], en: ['Delivery follows the Order state'] },
    baseCoinUnits: amount,
    referencePrice: { currency: 'CNY', amountMinor: amount * 100 },
    acceptedCoinTypes: ['paid_coins'],
    delivery: {
      kind: 'subscription_plan',
      durationDays: days,
      monthlyTrafficGb: gb,
      trafficGb: null,
      neverExpires: false,
      discountBasisPoints: 0,
    },
  };
}

const OFFERS = [
  planOffer('offer_plan_100gb', '100 GB 月度套餐', 30, 30, 100),
  planOffer('offer_plan_50gb', '50 GB 月度套餐', 20, 30, 50),
  planOffer('offer_plan_200gb', '200 GB 年度套餐', 200, 365, 200),
];

const PLAN_SWITCH = {
  current: { offerRef: 'offer_plan_200gb', validUntil: '2027-09-05T00:04:00.000Z' },
  pendingSwitch: { toOfferRef: 'offer_plan_50gb', effectiveAt: '2027-09-05T00:04:00.000Z' },
  offers: [
    { offerRef: 'offer_plan_100gb', action: 'unavailable', chargeUnits: null, creditUnits: null, effectiveAt: null, reasonCode: null },
    { offerRef: 'offer_plan_50gb', action: 'downgrade', chargeUnits: 20, creditUnits: 0, effectiveAt: '2027-09-05T00:04:00.000Z', reasonCode: null },
    { offerRef: 'offer_plan_200gb', action: 'current_renew', chargeUnits: 200, creditUnits: 0, effectiveAt: null, reasonCode: null },
  ],
};

async function installMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  await page.route('**/api/portal/catalog/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: OFFERS }) }));
  await page.route('**/api/portal/commerce/plan-switch/state', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PLAN_SWITCH) }));
  await page.route('**/api/portal/coins/wallet', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ wallet: { status: 'active', version: 1, balances: { paidCoins: 330, bonusCoins: 0, rewardCoins: 0 }, spendableUnits: 330, heldUnits: 5, pendingUnits: 0 } }),
  }));
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      entries: [{
        entryRef: 'entry_credit_001', category: 'credit', coinType: 'paid_coins', amountUnits: 40,
        availableDeltaUnits: null, pendingDeltaUnits: null, heldDeltaUnits: null, totalDeltaUnits: 40,
        relatedOrderRef: null, occurredAt: '2026-12-10T21:30:00.000Z',
      }],
      nextCursor: null,
    }),
  }));
  await page.route('**/api/portal/coins/recharge/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: [] }) }));
  await page.route('**/api/portal/coins/recharge/orders', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      recharges: [{
        orderRef: 'payorder_9a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', offerRef: 'coins_10', quoteVersion: 1,
        expectedPaidCoinUnits: 50, amountMinor: 5000, currency: 'CNY', currencyExponent: 2,
        adapterKey: 'chaojipay_v1', paymentMethod: 'alipay', status: 'credited', providerOrderRef: null,
        nextAction: null, walletOperationRef: null, walletLotRef: null,
        expiresAt: '2026-12-10T21:30:00.000Z', createdAt: '2026-12-10T19:00:00.000Z', updatedAt: '2026-12-10T19:00:00.000Z',
      }],
    }),
  }));
  await page.route('**/api/portal/commerce/orders?*', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      orders: [{
        orderRef: 'order_consumption_50gb', offer: OFFERS[1], amountUnits: 20,
        allocation: [{ coinType: 'paid_coins', amountUnits: 20 }], paymentStatus: 'captured',
        cancelUntil: '2026-12-10T20:30:00.000Z', fulfillment: { status: 'delivered', safeCode: null },
        createdAt: '2026-12-10T20:00:00.000Z', updatedAt: '2026-12-10T20:00:00.000Z',
      }],
      nextCursor: null,
    }),
  }));
  await page.route('**/api/portal/referral/profile', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      profile: {
        eligible: true, linkPath: '/r/' + 'A'.repeat(32),
        policy: { policyRef: 'policy_1', version: 1, effectiveAt: '2026-01-01T00:00:00.000Z', rateBps: 1000, rounding: 'floor', attributionDays: 30, confirmationDays: 7 },
        attributionDays: 30,
      },
    }),
  }));
  await page.route('**/api/portal/referral/performance', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      performance: {
        registrations: 12, firstRechargeConversions: 5, creditedFirstRechargeCoins: 500,
        pendingRewardCoins: 20, availableRewardCoins: 50, reversedRewardCoins: 0,
        conversionRate: 5 / 12, reconciliationRequired: false,
      },
    }),
  }));
}

type TextRow = { size: number; weight: string; color: string; label: string };

async function visibleTextRows(page: import('@playwright/test').Page): Promise<TextRow[]> {
  return page.evaluate(() => {
    const rows: { size: number; weight: string; color: string; label: string }[] = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('.sr-only')) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
      if (!own) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
      rows.push({
        size: parseFloat(cs.fontSize),
        weight: cs.fontWeight,
        color: cs.color,
        label: `${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
      });
    }
    return rows;
  });
}

async function fontOf(page: import('@playwright/test').Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), weight: cs.fontWeight, color: cs.color };
  }, selector);
}

const VIEWS: Record<string, RegExp> = {
  dashboard: /订阅链接|多端客户端，轻松连接飞连VPN/,
  marketplace: /套餐商城/,
  wallet: /Coins 钱包|钱包规则指南/,
  orders: /订单流水/,
  referrals: /邀请好友，共享奖励/,
  redeem: /领取礼品卡/,
  start: /使用 Coins 购买并完成交付后|只需几分钟，我们将一步步指引您完成配置/,
  profile: /账户与安全/,
  support: /我的工单|联系客服/,
};

for (const [view, marker] of Object.entries(VIEWS)) {
  test(`font tiers only on #portal=${view}`, async ({ page }) => {
    await installMocks(page);
    await page.goto(`/web/?v=${view}#portal=${view}`, { waitUntil: 'load' });
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(1200);
    const rows = await visibleTextRows(page);
    expect(rows.length, `${view}: visible text elements`).toBeGreaterThan(10);
    const offTier = rows.filter((r) => ![12, 14, 16].includes(r.size) && r.size < 20);
    expect(offTier, `${view}: off-tier sizes ${JSON.stringify(offTier)}`).toEqual([]);
  });
}

test('dashboard six convergence points', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop dashboard layout; mobile tiers covered by the per-view scan');
  await installMocks(page);
  await page.goto('/web/?v=dashboard#portal=dashboard', { waitUntil: 'load' });
  await expect(page.getByText('多端客户端，轻松连接飞连VPN')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1200);

  // 1. Former in-between heading: subtitle 16 in heading navy.
  const heading = await fontOf(page, '.portal-recommend-heading');
  expect(heading?.size).toBe(16);
  expect(heading?.color).toBe('rgb(21, 36, 65)');

  // 2. Descriptions one口径: card description body 14, sub-card small
  //    aux 12, footnote aux 12.
  expect((await fontOf(page, '.portal-recommend-description'))?.size).toBe(14);
  expect((await fontOf(page, '.portal-subscription-intro'))?.size).toBe(14);
  expect((await fontOf(page, '.portal-subscription-section-heading small'))?.size).toBe(12);
  expect((await fontOf(page, '.portal-subscription-import-disclaimer'))?.size).toBe(12);

  // 3. Buttons: hero actions and the guide primary are 16; the
  //    subscription peer row, QR download, client buttons and link
  //    buttons share the secondary 14.
  const heroSizes = await page.evaluate(() =>
    [...document.querySelectorAll('.portal-v2-hero-action')].map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(heroSizes.length).toBeGreaterThanOrEqual(2);
  expect(new Set(heroSizes)).toEqual(new Set([16]));
  expect((await fontOf(page, '.portal-v2-dashboard-start .portal-primary-button'))?.size).toBe(16);
  const actionSizes = await page.evaluate(() =>
    [...document.querySelectorAll('.portal-subscription-action')].map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(actionSizes.length).toBeGreaterThanOrEqual(4);
  expect(new Set(actionSizes)).toEqual(new Set([14]));
  expect((await fontOf(page, '.portal-subscription-qr-download'))?.size).toBe(14);
  const clientSizes = await page.evaluate(() =>
    [...document.querySelectorAll('.portal-subscription-client span')].map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(clientSizes.length).toBeGreaterThanOrEqual(2);
  expect(new Set(clientSizes)).toEqual(new Set([14]));

  // 4. Inline emphasis: order sub-line is one aux weight/colour;
  //    the usage-tip sentence is not bolded.
  const detail = await page.evaluate(() =>
    [...document.querySelectorAll('.portal-v2-dashboard-order-detail small')].map((el) => {
      const cs = getComputedStyle(el);
      return { size: parseFloat(cs.fontSize), weight: cs.fontWeight, color: cs.color };
    }));
  expect(detail.length).toBeGreaterThanOrEqual(1);
  for (const d of detail) {
    expect(d.size).toBe(12);
    expect(d.weight).toBe('400');
  }
  expect(new Set(detail.map((d) => d.color)).size).toBe(1);

  // 5. Usage tip: subtitle 16 / body 14.
  expect((await fontOf(page, '.portal-subscription-hint strong'))?.size).toBe(16);
  const hintBody = await fontOf(page, '.portal-subscription-hint span');
  expect(hintBody?.size).toBe(14);
  expect(hintBody?.weight).toBe('400');
  expect((await fontOf(page, '.portal-subscription-section-heading strong'))?.size).toBe(16);

  // 6. KPI optical compensation: numeric values 28, plan name 26.
  const kpi = await page.evaluate(() =>
    [...document.querySelectorAll('.portal-v2-hero-card__cell strong')].map((el) => ({
      numeric: el.classList.contains('portal-kpi-value--numeric'),
      size: parseFloat(getComputedStyle(el).fontSize),
    })));
  expect(kpi.filter((k) => !k.numeric).map((k) => k.size)).toEqual([26]);
  expect(kpi.filter((k) => k.numeric).map((k) => k.size)).toEqual([28, 28]);
});

test('peer buttons and descriptions share sizes across pages', async ({ page }) => {
  await installMocks(page);

  await page.goto('/web/?v=marketplace#portal=marketplace', { waitUntil: 'load' });
  await expect(page.getByText('套餐商城').first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1000);
  expect((await fontOf(page, '.portal-marketplace-card__badge'))?.size).toBe(12);
  expect((await fontOf(page, '.portal-marketplace-card__unit'))?.size).toBe(14);
  expect((await fontOf(page, '.portal-marketplace-card__amount'))?.size).toBeGreaterThanOrEqual(20);

  await page.goto('/web/?v=wallet#portal=wallet', { waitUntil: 'load' });
  await expect(page.getByText('钱包规则指南')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1000);
  expect((await fontOf(page, '.portal-wallet-guide li > strong'))?.size).toBe(16);
  expect((await fontOf(page, '.portal-wallet-view-all'))?.size).toBe(14);

  await page.goto('/web/?v=orders#portal=orders', { waitUntil: 'load' });
  await expect(page.getByText('订单流水').first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1000);
  expect((await fontOf(page, '.portal-order-toolbar label > span'))?.size).toBe(14);
  expect((await fontOf(page, '.portal-order-table-wrap th'))?.size).toBe(12);

  await page.goto('/web/?v=referrals#portal=referrals', { waitUntil: 'load' });
  await expect(page.getByText('邀请好友，共享奖励')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1000);
  expect((await fontOf(page, '.portal-referral-btn--primary'))?.size).toBe(16);
  expect((await fontOf(page, '.portal-referral-btn--secondary'))?.size).toBe(14);
  expect((await fontOf(page, '.portal-referral-stat dd'))?.size).toBe(20);
  expect((await fontOf(page, '.portal-referral-summary span'))?.size).toBe(14);

  await page.goto('/web/?v=redeem#portal=redeem', { waitUntil: 'load' });
  await expect(page.getByText('领取礼品卡').first()).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  expect((await fontOf(page, '.portal-giftcard-btn--primary'))?.size).toBe(16);
  expect((await fontOf(page, '.portal-giftcard-note'))?.size).toBe(12);
});
