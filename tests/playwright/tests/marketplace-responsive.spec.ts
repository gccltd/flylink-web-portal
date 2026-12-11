// Marketplace responsive matrix (2026-12-11): real browser, mocked
// session + catalog + plan-switch state (page.route only — no real
// account, no real backend, no payments). The three offers mirror the
// concept: 100 GB monthly 30 Coins, 50 GB monthly 20 Coins, 200 GB
// annual 200 Coins as the current plan, with a pending downgrade to
// the 50 GB plan effective 2027-09-05 00:04. Asserts the layout the
// task asks for: three columns where the container fits, centred
// content without dead whitespace, compact banner, bottom-aligned
// buttons, no horizontal overflow, and the downgrade label uncut.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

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

function planOffer(offerRef: string, title: string, amount: number, days: number, gb: number) {
  return {
    offerRef,
    offerVersionRef: `${offerRef}_v1`,
    category: 'plan',
    title: { zh: title, en: title },
    summary: { zh: '服务端套餐说明', en: 'Server plan summary' },
    // importantNotices must be non-empty: the client projection
    // rejects an empty list as invalid.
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
    // Non-"unavailable" entries must carry non-null chargeUnits +
    // creditUnits or the client projection rejects the whole state.
    { offerRef: 'offer_plan_50gb', action: 'downgrade', chargeUnits: 20, creditUnits: 0, effectiveAt: '2027-09-05T00:04:00.000Z', reasonCode: null },
    { offerRef: 'offer_plan_200gb', action: 'current_renew', chargeUnits: 200, creditUnits: 0, effectiveAt: null, reasonCode: null },
  ],
};

async function installMallMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration
  // order, so the specific routes below win over it. (Verified by
  // probe: with the catch-all registered last it swallows the
  // browser-session call with '{}' and the page stays logged out.)
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/catalog/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: OFFERS }) }));
  await page.route('**/api/portal/catalog/offers/*', (r) => {
    const offerRef = r.request().url().split('/').pop() ?? '';
    const offer = OFFERS.find((o) => o.offerRef === offerRef) ?? OFFERS[0];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offer }) });
  });
  await page.route('**/api/portal/commerce/checkout-preview', async (r) => {
    const body = r.request().postDataJSON() as { offerRef?: string };
    const offer = OFFERS.find((o) => o.offerRef === body?.offerRef) ?? OFFERS[2];
    const amount = offer.baseCoinUnits;
    const quote = {
      quoteRef: `quote_${offer.offerRef}`,
      offer,
      amountUnits: amount,
      appliedDiscountBasisPoints: 0,
      purchaseAvailability: 'available',
      shortfallUnits: 0,
      allocation: [{ coinType: 'paid_coins', amountUnits: amount }],
      balances: {
        before: { bonusCoins: 0, paidCoins: 500, rewardCoins: 0, heldCoins: 0 },
        after: { bonusCoins: 0, paidCoins: 500 - amount, rewardCoins: 0, heldCoins: amount },
      },
      expiresAt: new Date(now.getTime() + 600_000).toISOString(),
      planSwitch: {
        kind: 'renewal',
        creditUnits: 0,
        chargeUnits: amount,
        effectiveAt: null,
        cancelsPendingDowngrade: true,
      },
    };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ quote }) });
  });
  await page.route('**/api/portal/commerce/plan-switch/state', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PLAN_SWITCH) }));
  await page.route('**/api/portal/commerce/orders*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orders: [], nextCursor: null }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
}

async function openMall(page: import('@playwright/test').Page) {
  await installMallMocks(page);
  await page.goto('/#portal=marketplace', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '套餐商城', level: 2 })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('暂无已拥有的流量包。')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('100 GB 月度套餐').first()).toBeVisible();
  await expect(page.getByText('200 GB 年度套餐').first()).toBeVisible();
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.beforeEach(async ({ page }, testInfo) => {
  // One matrix run on the desktop project; the mobile project would
  // duplicate every viewport.
  test.skip(testInfo.project.name !== 'desktop', 'responsive matrix runs on desktop project only');
  await page.setViewportSize({ width: 1280, height: 800 });
});

const CASES: Array<{ name: string; width: number; height: number; columns: number }> = [
  { name: '1920', width: 1920, height: 1080, columns: 3 },
  { name: '1600', width: 1600, height: 900, columns: 3 },
  { name: '1440', width: 1440, height: 900, columns: 3 },
  { name: '1440-zoom80', width: 1800, height: 1000, columns: 3 },
  { name: '1366', width: 1366, height: 768, columns: 3 },
  { name: '1280', width: 1280, height: 800, columns: 3 },
  { name: '1024', width: 1024, height: 768, columns: 2 },
  { name: '768', width: 768, height: 1024, columns: 2 },
  { name: '390', width: 390, height: 844, columns: 1 },
];

for (const c of CASES) {
  test(`mall responsive ${c.name}: ${c.columns} column(s), no overflow, buttons aligned`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    await page.setViewportSize({ width: c.width, height: c.height });
    await openMall(page);
    await page.screenshot({ path: path.join(SHOTS, `mall-responsive-${c.name}.png`), fullPage: false });

    const layout = await page.evaluate(() => {
      const grid = document.querySelector('.portal-marketplace-grid') as HTMLElement;
      const layoutEl = document.querySelector('.portal-commerce-layout--marketplace') as HTMLElement;
      const banner = document.querySelector('.portal-marketplace-plan-switch') as HTMLElement;
      const buttons = Array.from(document.querySelectorAll('.portal-marketplace-card__purchase')) as HTMLElement[];
      const cards = Array.from(document.querySelectorAll('.portal-marketplace-card')) as HTMLElement[];
      const header = document.querySelector('.portal-marketplace-header') as HTMLElement;
      const rect = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, bottom: r.bottom };
      };
      return {
        viewportWidth: window.innerWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
        layoutWidth: rect(layoutEl)?.width ?? 0,
        layoutX: rect(layoutEl)?.x ?? 0,
        bannerHeight: rect(banner)?.height ?? 0,
        headerHeight: rect(header)?.height ?? 0,
        cardWidths: cards.map((el) => Math.round(el.getBoundingClientRect().width)),
        cardTops: cards.map((el) => Math.round(el.getBoundingClientRect().top)),
        titles: Array.from(document.querySelectorAll('.portal-marketplace-card__head h3')).map((el) => ({
          text: (el as HTMLElement).textContent ?? '',
          scrollW: el.scrollWidth,
          clientW: el.clientWidth,
        })),
        buttonBoxes: buttons.map((el) => {
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight };
        }),
      };
    });

    // No horizontal overflow anywhere.
    expect(layout.documentScrollWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
    expect(layout.bodyScrollWidth).toBeLessThanOrEqual(layout.viewportWidth + 1);
    // Column count follows the container, not the viewport.
    expect(layout.columns).toBe(c.columns);
    // Three cards share the row evenly (within 2px).
    if (c.columns === 3) {
      expect(Math.max(...layout.cardWidths) - Math.min(...layout.cardWidths)).toBeLessThanOrEqual(2);
    }
    // Plan names are fully visible, never cut to "100 GB 月度…".
    expect(layout.titles.map((t) => t.text)).toEqual([
      '100 GB 月度套餐',
      '50 GB 月度套餐',
      '200 GB 年度套餐',
    ]);
    for (const t of layout.titles) {
      expect(t.scrollW).toBeLessThanOrEqual(t.clientW + 1);
    }
    // Buttons: same height and bottom-aligned WITHIN each grid row
    // (with two columns the third card wraps to a second row, so its
    // button is legitimately lower; alignment is per row, not global).
    expect(layout.buttonBoxes).toHaveLength(3);
    const rows = new Map<number, typeof layout.buttonBoxes>();
    layout.buttonBoxes.forEach((b, i) => {
      const key = layout.cardTops[i];
      const group = rows.get(key) ?? [];
      group.push(b);
      rows.set(key, group);
    });
    expect(rows.size).toBe(c.columns === 3 ? 1 : c.columns === 2 ? 2 : 3);
    for (const group of rows.values()) {
      const bottoms = group.map((b) => b.bottom);
      const heights = group.map((b) => b.height);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(1);
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    }
    for (const b of layout.buttonBoxes) {
      expect(b.scrollW).toBeLessThanOrEqual(b.clientW + 1);
      expect(b.scrollH).toBeLessThanOrEqual(b.clientH + 1);
    }
    // Compact banner and header: no tall hero block. On a phone the
    // banner title wraps to three lines, so the band is wider there.
    expect(layout.bannerHeight).toBeLessThanOrEqual(c.width >= 768 ? 90 : 115);
    expect(layout.headerHeight).toBeLessThanOrEqual(110);
    // Content is centred: at wide viewports the layout does not hug
    // the left rail, and it never touches the viewport edges.
    if (c.width >= 1440) {
      expect(layout.layoutX).toBeGreaterThan(200);
    }
    expect(errors).toEqual([]);
  });
}

test('mall responsive 1280: downgrade label fully visible, current plan named once', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openMall(page);
  const downgrade = page.getByRole('button', { name: /期末降级（2027年9月5日）/ });
  await expect(downgrade).toBeVisible();
  await expect(downgrade).toHaveText('期末降级（2027年9月5日）');
  // Current plan + expiry appears once (header), not once per card.
  await expect(page.getByText(/当前套餐：200 GB 年度套餐，有效期至/)).toHaveCount(1);
  await expect(page.getByText('待生效降级：50 GB 月度套餐，2027年9月5日 00:04 生效。')).toBeVisible();
  // Purchase / renew actions still open the Coins dialog flow.
  await page.getByRole('button', { name: /续费/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20000 });
});
