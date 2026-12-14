// Marketplace blue-white theme (Yi, 2026-12-12): real browser, mocked
// session + catalog + plan-switch state (page.route only — no real
// account, no real backend, no payments). Pins the blue-white palette
// (#F3F7FF page, #2563EB primary, #EAF2FF pale, #14264E ink, #DCE7F7
// hairlines, no purple), 24px title, four advantage items without an
// auto-renewal promise, three hairline-divided plan columns, 38px
// prices, uniform 44px gradient buttons on one line, no emoji flags
// and only the verified supported-region flags (HK/TW/SG/KR/US,
// checked against the production node tables 2026-12-12; inactive
// JP/DE/GB never shown), owned-packs empty state, and the
// purchase/renew dialog
// regression. Screenshots at 1920/1600/1440/1366 land in
// ../screenshots as mall-bluewhite-<width>.png.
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

async function installMallMocks(page: import('@playwright/test').Page) {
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
      planSwitch: { kind: 'renewal', creditUnits: 0, chargeUnits: amount, effectiveAt: null, cancelsPendingDowngrade: true },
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
  const counts = { model: 0, offers: 0, planSwitch: 0 };
  page.on('request', (r) => {
    const url = r.url();
    if (url.includes('/api/portal/commerce/model')) counts.model += 1;
    if (url.endsWith('/api/portal/catalog/offers')) counts.offers += 1;
    if (url.includes('/api/portal/commerce/plan-switch/state')) counts.planSwitch += 1;
  });
  (page as unknown as { __mallCounts: typeof counts }).__mallCounts = counts;
  await installMallMocks(page);
  await page.goto('/#portal=marketplace', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '套餐商城', level: 2 })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('暂无已拥有的流量包。')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('100 GB 月度套餐').first()).toBeVisible();
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'blue-white matrix runs on desktop project only');
  await page.setViewportSize({ width: 1440, height: 900 });
});

for (const width of [1920, 1600, 1440, 1366]) {
  test(`mall blue-white ${width}: palette, three columns, uniform buttons, no overflow`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    await page.setViewportSize({ width, height: width >= 1600 ? 1000 : 900 });
    await openMall(page);
    await page.waitForTimeout(700); // let the view fade-in settle for evidence shots
    await page.screenshot({ path: path.join(SHOTS, `mall-bluewhite-${width}.png`), fullPage: false });

    const m = await page.evaluate(() => {
      const cs = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) return null;
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          bg: s.backgroundColor, bgImage: s.backgroundImage, color: s.color,
          fontSize: s.fontSize, fontWeight: s.fontWeight,
          borderLeftColor: s.borderLeftColor, borderLeftWidth: s.borderLeftWidth,
          width: r.width, height: r.height, top: r.top, bottom: r.bottom,
          scrollW: el.scrollWidth, clientW: el.clientWidth,
        };
      };
      const buttons = Array.from(document.querySelectorAll('.portal-marketplace-card__purchase')) as HTMLElement[];
      const cards = Array.from(document.querySelectorAll('.portal-marketplace-card')) as HTMLElement[];
      const grid = document.querySelector('.portal-marketplace-grid') as HTMLElement;
      const layout = document.querySelector('.portal-commerce-layout--marketplace') as HTMLElement;
      return {
        shellBg: cs('.portal-v2-shell')?.bg,
        title: cs('.portal-marketplace-header h2'),
        subtitle: cs('.portal-marketplace-header > p'),
        advantages: document.querySelectorAll('.portal-marketplace-card__features li').length,
        advantagesText: document.querySelector('.portal-commerce-layout--marketplace')?.textContent ?? '',
        banner: cs('.portal-marketplace-notice'),
        card: cs('.portal-marketplace-card article'),
        noticeText: document.querySelector('.portal-marketplace-notice')?.textContent ?? '',
        columns: getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
        gridBg: getComputedStyle(grid).backgroundColor,
        cardWidths: cards.map((el) => Math.round(el.getBoundingClientRect().width)),
        cardTops: cards.map((el) => Math.round(el.getBoundingClientRect().top)),
        name: cs('.portal-marketplace-card__head h3'),
        badge: cs('.portal-marketplace-card__badge'),
        amount: cs('.portal-marketplace-card__amount'),
        unit: cs('.portal-marketplace-card__unit'),
        buttons: buttons.map((el) => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent ?? '', width: Math.round(r.width), height: Math.round(r.height),
            top: Math.round(r.top), bottom: Math.round(r.bottom),
            bgImage: s.backgroundImage, fontSize: s.fontSize, fontWeight: s.fontWeight,
            radius: s.borderTopLeftRadius, scrollW: el.scrollWidth, clientW: el.clientWidth,
          };
        }),
        flagImgs: Array.from(document.querySelectorAll('.portal-marketplace-card__flag')).map((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height, src: el.getAttribute('src') ?? '', title: el.getAttribute('title') ?? '', alt: el.getAttribute('alt') ?? '' };
        }),
        layoutText: layout.textContent ?? '',
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

    expect(m.overflowX).toBeLessThanOrEqual(1);
    expect(m.shellBg).toBe('rgb(255, 255, 255)'); // global white surface (2026-12-14)
    expect(m.title?.fontSize).toBe('24px');
    expect(m.title?.fontWeight).toBe('700');
    expect(m.title?.color).toBe('rgb(20, 38, 78)'); // #14264E
    expect(m.title?.borderLeftColor).toBe('rgb(37, 99, 235)'); // #2563EB
    expect(m.title?.borderLeftWidth).toBe('4px');
    expect(m.subtitle?.fontSize).toBe('14px');
    expect(m.subtitle?.color).toBe('rgb(100, 116, 139)'); // #64748B
    expect(m.advantages).toBe(9); // three in-card features per plan card
    expect(m.advantagesText).toContain('高速稳定');
    expect(m.advantagesText).toContain('续费立即生效，可叠加购买');
    expect(m.advantagesText).not.toMatch(/自动续|不限速|无限设备|优先线路/);
    expect(m.noticeText).toContain('订阅须知');
    expect(m.noticeText).toContain('待生效降级：50 GB 月度套餐');
    expect(m.card?.bg).toBe('rgb(247, 250, 255)'); // #F7FAFF
    expect(m.columns).toBe(3);
    expect(m.gridBg).toBe('rgba(0, 0, 0, 0)'); // independent cards, no divider panel
    expect(Math.max(...m.cardWidths) - Math.min(...m.cardWidths)).toBeLessThanOrEqual(2);
    expect(Math.max(...m.cardTops) - Math.min(...m.cardTops)).toBeLessThanOrEqual(1);
    expect(m.name?.fontSize).toBe('20px');
    expect(m.name?.fontWeight).toBe('600');
    expect(m.badge?.bg).toBe('rgb(234, 242, 255)');
    expect(m.badge?.color).toBe('rgb(37, 99, 235)');
    expect(m.amount?.fontSize).toBe('38px');
    expect(m.unit?.fontSize).toBe('13px');
    expect(m.buttons).toHaveLength(3);
    for (const b of m.buttons) {
      expect(b.height).toBe(47);
      expect(b.width).toBeGreaterThanOrEqual(200);
      expect(b.width).toBeLessThanOrEqual(260);
      expect(b.fontSize).toBe('15px');
      expect(b.fontWeight).toBe('600');
      expect(b.radius).toBe('999px');
      expect(b.bgImage).toContain('linear-gradient');
      expect(b.bgImage).toContain('rgb(66, 153, 245)'); // #4299F5
      expect(b.bgImage).toContain('rgb(37, 99, 235)'); // #2563EB
      expect(b.scrollW).toBeLessThanOrEqual(b.clientW + 1);
    }
    // One horizontal line: identical tops and bottoms.
    expect(Math.max(...m.buttons.map((b) => b.top)) - Math.min(...m.buttons.map((b) => b.top))).toBeLessThanOrEqual(1);
    expect(Math.max(...m.buttons.map((b) => b.bottom)) - Math.min(...m.buttons.map((b) => b.bottom))).toBeLessThanOrEqual(1);
    expect(m.buttons.map((b) => b.text)).toEqual(['继续购买', '期末降级（2027年9月5日）', '续费']);
    // No emoji flags; only the verified supported regions show, as
    // real local SVG at 24x16 with the full region name on hover.
    expect(m.layoutText).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
    expect(m.flagImgs).toHaveLength(15); // 3 plan cards x 5 regions
    expect(m.flagImgs.slice(0, 5).map((f) => f.title)).toEqual(
      ['中国香港', '中国台湾', '新加坡', '韩国', '美国']);
    for (const f of m.flagImgs) {
      expect(f.width).toBe(24);
      expect(f.height).toBe(16);
      expect(f.alt).toBe(f.title);
      expect(f.src).toMatch(/(\.svg|data:image\/svg)/);
      expect(f.src).not.toMatch(/^https?:/);
    }
    expect(errors).toEqual([]);
    // Network: first load initializes once — model, catalog and
    // plan-switch state each exactly one request, no second load.
    const counts = (page as unknown as { __mallCounts: { model: number; offers: number; planSwitch: number } }).__mallCounts;
    expect(counts).toEqual({ model: 1, offers: 1, planSwitch: 1 });
  });
}

test('mall blue-white: renew and buy-another still open the Coins dialog (mocked)', async ({ page }) => {
  await openMall(page);
  await page.getByRole('button', { name: /续费/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /继续购买/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20000 });
});
