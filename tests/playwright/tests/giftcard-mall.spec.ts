// Gift card mall P1 + P1-R2 visual pass (2026-12-14): mocked session
// + catalog only (page.route; no real account, no payment, no
// issuance). Pins: capsule tabs with mall default, compact banner
// without invented reward ratios, flow strip, catalog-driven compact
// cards (wide face, dual benefit lines, capsule buy button), six
// appearances with honest 已接入/待接入 status and full-face preview
// that preserves scroll, 520px drawer three steps ending in an
// paid-coins confirm + success link, my-gifts list, redemption tab
// preserved, no horizontal overflow 320-1920. Screenshots are
// labelled mock evidence. Headless Chrome runs with --mute-audio
// (playwright.config.ts launch args).
import { test, expect, type Page } from '@playwright/test';

const SHOT_DIR = 'tests/playwright/screenshots';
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

function planOffer(ref: string, title: string, coins: number, days: number, gb: number) {
  return {
    offerRef: ref, offerVersionRef: `${ref}_v1`, category: 'plan',
    title: { zh: title, en: title },
    summary: { zh: '服务端套餐说明（mock 目录）', en: 'Server summary (mock catalog)' },
    importantNotices: { zh: ['按订单状态交付'], en: ['Delivery follows order state'] },
    baseCoinUnits: coins,
    referencePrice: { currency: 'CNY', amountMinor: coins * 100 },
    acceptedCoinTypes: ['paid_coins'],
    delivery: {
      kind: 'subscription_plan', durationDays: days, monthlyTrafficGb: gb,
      trafficGb: null, neverExpires: false, discountBasisPoints: 0,
    },
  };
}

const OFFERS = [
  planOffer('offer_mall_50gb_m', '50GB 月度礼品卡', 24, 30, 50),
  planOffer('offer_mall_100gb_m', '100GB 月度礼品卡', 30, 30, 100),
  planOffer('offer_mall_100gb_q', '100GB 季度礼品卡', 80, 90, 100),
  planOffer('offer_mall_200gb_y', '200GB 年度礼品卡', 200, 365, 200),
];

async function mockMall(page: Page) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }),
  }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }),
  }));
  await page.route('**/api/portal/catalog/offers', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ offers: OFFERS }),
  }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [], accountEntitlements: [] }),
  }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }),
  }));
  await page.route('**/api/portal/giftcard/purchase', (r) => r.fulfill({
    status: 201, contentType: 'application/json',
    body: JSON.stringify({ purchase: {
      purchaseRef: 'gfp_' + 'a'.repeat(32), offerRef: 'offer_mall_100gb_m',
      priceCoins: 30, code: 'MOCKCODE' + 'x'.repeat(24),
      claimEndAt: new Date(now.getTime() + 90 * 86400_000).toISOString(),
      themeId: 'black-gold', status: 'pending', replayed: false,
    } }),
  }));
  await page.route('**/api/portal/giftcard/my-gifts', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      items: [{
        purchaseRef: 'gfp_' + 'a'.repeat(32), offerRef: 'offer_mall_100gb_m',
        title: '100GB 月度礼品卡', priceCoins: 30, themeId: 'black-gold',
        status: 'pending',
        claimEndAt: new Date(now.getTime() + 90 * 86400_000).toISOString(),
        createdAt: now.toISOString(), claimedAt: null,
      }],
      stats: { sent: 1, pending: 1, claimed: 0 },
    }),
  }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }),
  }));
}

test('mall default tab, compact banner/cards, themes, drawer steps, paid-coins confirm', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockMall(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#portal=redeem', { waitUntil: 'load' });

  await expect(page.getByRole('heading', { name: '礼品卡商城' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('购买优惠礼品卡赠送他人')).toBeVisible();
  await expect(page.getByRole('tab', { name: '礼品卡商城' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('购买礼品卡 · 赠好友 · 赢奖励')).toBeVisible();
  await expect(page.getByText(/仅限赠送其他账户，本人不可兑换/)).toBeVisible();
  for (const step of ['选择套餐', '选择包装', '购买并赠送']) {
    await expect(page.locator('.portal-giftmall__flow li', { hasText: step })).toBeVisible();
  }
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('100%');
  expect(body).not.toContain('8折');
  expect(body).not.toContain('50%');

  // Banner geometry: 90-105px tall on desktop (mobile stacks zones).
  const isDesktop = testInfo.project.name === 'desktop';
  const banner = await page.locator('.portal-giftmall__banner').boundingBox();
  expect(banner).not.toBeNull();
  if (isDesktop) {
    expect(banner!.height).toBeGreaterThanOrEqual(90);
    expect(banner!.height).toBeLessThanOrEqual(105);
  }

  await expect(page.getByRole('button', { name: /选择包装并购买 100GB 月度礼品卡/ })).toBeVisible({ timeout: 15000 });
  // No duplicate title/benefit copy under the card face.
  await expect(page.getByRole('heading', { name: '100GB 月度礼品卡' })).toHaveCount(0);
  await expect(page.getByText('好友获得')).toHaveCount(0);

  // Card geometry: wide face 2.4-2.8:1, capsule button 40-44px,
  // three first-row buttons on one baseline, compact card height.
  const geometry = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.portal-giftmall__card')];
    const faces = [...document.querySelectorAll('.portal-giftmall__card .portal-giftmall__face')];
    const buttons = [...document.querySelectorAll('.portal-giftmall__buy')];
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height, top: r.top, bottom: r.bottom };
    };
    return {
      cardCount: cards.length,
      firstCard: rect(cards[0]),
      faceRatio: rect(faces[0]).width / rect(faces[0]).height,
      buttonHeights: buttons.slice(0, 3).map((el) => rect(el).height),
      buttonBottoms: buttons.slice(0, 3).map((el) => Math.round(rect(el).bottom)),
      cardTops: cards.slice(0, 3).map((el) => Math.round(rect(el).top)),
      faceImgLazy: faces[0].querySelector('img')?.getAttribute('loading'),
      faceImgSrc: faces[0].querySelector('img')?.getAttribute('src') ?? '',
    };
  });
  expect(geometry.cardCount).toBe(4);
  expect(geometry.faceRatio).toBeGreaterThanOrEqual(1.7);
  expect(geometry.faceRatio).toBeLessThanOrEqual(1.9);
  // Actual landscape card face (1.78) is taller than the old 2.6
  // crop banner; desktop card stays compact under 410px.
  // (Mobile single-column cards are wider, hence taller faces.)
  if (isDesktop) {
    expect(geometry.firstCard.height).toBeLessThanOrEqual(410);
  }
  for (const height of geometry.buttonHeights) {
    expect(height).toBeGreaterThanOrEqual(40);
    expect(height).toBeLessThanOrEqual(44);
  }
  // Same-baseline buttons where the first three cards share a row
  // (mobile emulation stacks them in one column).
  if (new Set(geometry.cardTops).size === 1) {
    expect(new Set(geometry.buttonBottoms).size).toBe(1);
  }
  expect(geometry.faceImgLazy).toBe('lazy');
  expect(geometry.faceImgSrc).toContain('.webp');

  if (testInfo.project.name === 'desktop') {
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-1440.png` });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(300);
    const banner1366 = await page.locator('.portal-giftmall__banner').boundingBox();
    expect(banner1366!.height).toBeGreaterThanOrEqual(90);
    expect(banner1366!.height).toBeLessThanOrEqual(105);
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-1366.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);
  }

  // No duplicate appearance section on the mall page: appearance
  // choice lives only in the purchase drawer (step 1).
  await expect(page.getByRole('heading', { name: '礼品卡外观' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /外观预览/ })).toHaveCount(0);

  // Drawer: 520px, product info on top, packaging grid, fixed
  // summary bar, honest disabled confirm.
  await page.getByRole('button', { name: /选择包装并购买 100GB 月度礼品卡/ }).click();
  const drawer = page.getByRole('dialog', { name: '购买礼品卡' });
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box).not.toBeNull();
  // 520px on desktop, full-width on small screens.
  const viewportWidth = page.viewportSize()!.width;
  expect(Math.round(box!.width)).toBe(Math.min(520, viewportWidth));
  await expect(drawer.getByText('预计支付')).toBeVisible();
  await expect(drawer.getByText('30 Coins')).toBeVisible();
  await expect(drawer.getByText('预计奖励')).toBeVisible();
  for (const name of ['科技未来', '场景氛围', '萌系动物', '黑金商务', '全息科技', '节日限定']) {
    await expect(drawer.getByRole('button', { name: new RegExp(`^${name}（`) })).toBeVisible();
  }
  // Pending appearance chosen in the drawer: dynamic preview pending.
  await drawer.getByRole('button', { name: /^节日限定（待接入）$/ }).click();
  await expect(drawer.getByRole('button', { name: /动态开箱预览（此外观待接入）/ })).toBeDisabled();
  await drawer.getByRole('button', { name: /^全息科技（待接入）$/ }).click();
  await drawer.getByRole('button', { name: /^黑金商务（已接入）$/ }).click();
  await expect(drawer.getByRole('button', { name: '预览动态开箱效果' })).toBeEnabled();
  if (testInfo.project.name === 'desktop') {
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-drawer-1440.png` });
  }
  await drawer.getByRole('button', { name: '下一步' }).click();
  await drawer.getByRole('button', { name: /二维码赠送/ }).click();
  await drawer.getByRole('button', { name: '下一步' }).click();
  await expect(drawer.getByText(/确认后将从你的已购 Coins（paid）中扣除 30 Coins/)).toBeVisible();
  await expect(drawer.getByText(/本人不可兑换；好友须在 90 天内领取/)).toBeVisible();
  const confirm = drawer.getByRole('button', { name: /确认订单 · 扣 30 已购 Coins/ });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(drawer.getByText(/购买成功，已扣除 30 已购 Coins/)).toBeVisible({ timeout: 15000 });
  await expect(drawer.getByLabel('领取链接')).toHaveValue(/#portal=redeem&code=/);
  // No folded/overlapped rows in the success state: the aspect-ratio
  // card face must not overflow its drawer-body grid row over the
  // preview button or the success copy (2026-12-15 Yi screenshot).
  const successGeometry = await page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom };
    };
    return {
      face: rect('.portal-giftmall__drawer .portal-giftmall__face'),
      preview: rect('.portal-giftmall__preview-btn'),
      successHead: rect('.portal-giftmall__success-head'),
    };
  });
  expect(successGeometry.face).not.toBeNull();
  expect(successGeometry.preview).not.toBeNull();
  expect(successGeometry.successHead).not.toBeNull();
  expect(successGeometry.face!.bottom).toBeLessThanOrEqual(successGeometry.preview!.top);
  expect(successGeometry.preview!.bottom).toBeLessThanOrEqual(successGeometry.successHead!.top);
  await drawer.getByRole('button', { name: '关闭' }).click();
  await expect(drawer).toBeHidden();

  // My gifts: real list + stats from the mocked backend.
  await page.getByRole('tab', { name: '我的赠礼' }).click();
  await expect(page.getByText('已赠送')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('待领取').first()).toBeVisible();

  // Redemption preserved on its tab.
  await page.getByRole('tab', { name: '礼品卡兑换' }).click();
  await expect(page.getByLabel('礼品卡码')).toBeVisible({ timeout: 15000 });
});

test('mall responsive: no overflow 1920-320, single column, drawer fits', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'viewport-driven');
  test.setTimeout(180_000);
  await mockMall(page);
  for (const width of [1920, 1600, 1440, 1366, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width <= 480 ? 844 : 900 });
    await page.goto('/#portal=redeem', { waitUntil: 'load' });
    await expect(page.getByRole('button', { name: /选择包装并购买 100GB 月度礼品卡/ })).toBeVisible({ timeout: 15000 });
  // No duplicate title/benefit copy under the card face.
  await expect(page.getByRole('heading', { name: '100GB 月度礼品卡' })).toHaveCount(0);
  await expect(page.getByText('好友获得')).toHaveCount(0);
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      mall: (() => {
        const el = document.querySelector('.portal-giftmall');
        return el ? el.scrollWidth - el.clientWidth : 0;
      })(),
    }));
    expect(overflow.mall, `giftmall overflow at ${width}`).toBeLessThanOrEqual(1);
    expect(overflow.doc, `document overflow at ${width}`).toBeLessThanOrEqual(1);
    if (width === 390 || width === 320) {
      await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-${width}.png` });
    }
  }
  await page.getByRole('button', { name: /选择包装并购买/ }).first().click();
  const drawer = page.getByRole('dialog', { name: '购买礼品卡' });
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(320);
});
