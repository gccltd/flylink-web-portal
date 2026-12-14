// Gift card mall P1 (2026-12-14): mocked session + catalog only
// (page.route; no real account, no payment, no issuance). Pins:
// capsule tabs with mall default, banner without invented reward
// ratios, catalog-driven grid, drawer three steps ending in an
// honest not-connected confirm, my-gifts frame, redemption tab
// preserved. Screenshots are labelled mock evidence.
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
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }),
  }));
}

test('mall default tab, catalog grid, drawer steps, honest confirm', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockMall(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#portal=redeem', { waitUntil: 'load' });

  await expect(page.getByRole('heading', { name: '礼品卡商城' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('购买优惠礼品卡赠送他人')).toBeVisible();
  await expect(page.getByRole('tab', { name: '礼品卡商城' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('购买礼品卡 · 赠好友 · 赢奖励')).toBeVisible();
  await expect(page.getByText(/仅限赠送其他账户/)).toBeVisible();
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('100%');
  expect(body).not.toContain('8折');

  await expect(page.getByText('100GB 月度礼品卡')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('30 Coins')).toBeVisible();
  if (testInfo.project.name === 'desktop') {
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-1440.png` });
  }

  await page.getByRole('button', { name: '赠送' }).nth(1).click();
  const drawer = page.getByRole('dialog', { name: '购买礼品卡' });
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(480);
  expect(box!.width).toBeLessThanOrEqual(560);
  for (const name of ['科技未来', '场景氛围', '萌系动物', '黑色经典商务', '全息科技', '节日限定']) {
    await expect(drawer.getByRole('button', { name })).toBeVisible();
  }
  await drawer.getByRole('button', { name: '全息科技' }).click();
  if (testInfo.project.name === 'desktop') {
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-drawer-1440.png` });
  }
  await drawer.getByRole('button', { name: '下一步' }).click();
  await drawer.getByRole('button', { name: /二维码赠送/ }).click();
  await drawer.getByRole('button', { name: '下一步' }).click();
  await expect(drawer.getByText(/赠礼购买尚未接入支付与发卡/)).toBeVisible();
  await expect(drawer.getByRole('button', { name: /确认订单（未接入）/ })).toBeDisabled();
  await drawer.getByRole('button', { name: '关闭' }).click();
  await expect(drawer).toBeHidden();

  // My gifts frame, no fabricated numbers.
  await page.getByRole('tab', { name: '我的赠礼' }).click();
  await expect(page.getByText(/我的赠礼记录接口尚未接入/)).toBeVisible();

  // Redemption preserved on its tab.
  await page.getByRole('tab', { name: '礼品卡兑换' }).click();
  await expect(page.getByLabel('礼品卡码')).toBeVisible({ timeout: 15000 });
});

test('mall responsive: 390 and 320 widths, single column, drawer fits', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'viewport-driven');
  test.setTimeout(120_000);
  await mockMall(page);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#portal=redeem', { waitUntil: 'load' });
    await expect(page.getByText('100GB 月度礼品卡')).toBeVisible({ timeout: 15000 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${SHOT_DIR}/giftcard-mall-${width}.png` });
  }
  await page.getByRole('button', { name: '赠送' }).first().click();
  const drawer = page.getByRole('dialog', { name: '购买礼品卡' });
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(320);
});
