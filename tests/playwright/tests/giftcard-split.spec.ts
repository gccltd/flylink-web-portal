// Gift card redeem split layout (2026-12-12): left 60% redeem / right
// 40% guide + FAQ, no parent card, gate-off 503 shown honestly.
// All network is page.route mocks — no real card, no real account.
// The success path is covered by giftcard-claim.spec.ts (mock, labelled
// as such in the receipt); here the redeem endpoint answers the real
// gate-off shape: 503.
import { test, expect, type Page } from '@playwright/test';

const CODE = 'D'.repeat(32);
const SHOT_DIR = 'tests/playwright/screenshots';

async function mockSession(page: Page, redeemStatus: number) {
  const now = new Date();
  const session = {
    sessionRef: 'portalctx_' + 'b'.repeat(64),
    transport: 'cookie',
    expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
    issuedAt: now.toISOString(),
    userRef: 'mock-user-0002',
    displayName: 'Mock User',
    authMethod: 'password',
    status: 'active',
  };
  const apiCalls: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/api/')) apiCalls.push(`${r.method()} ${url.pathname}`);
  });
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ session }),
  }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }),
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
  let redeemCalls = 0;
  await page.route('**/api/portal/giftcard/redeem', (r) => {
    redeemCalls += 1;
    return r.fulfill({
      status: redeemStatus,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'giftcard_not_enabled' } }),
    });
  });
  return { apiCalls, redeemCalls: () => redeemCalls };
}

test('desktop split layout, FAQ, gate-off 503, network counts', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout only');
  const net = await mockSession(page, 503);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#portal=redeem', { waitUntil: 'load' });
    // Mall is the default tab now; redemption lives on its own tab.
    await page.getByRole('tab', { name: '礼品卡兑换' }).click();

  await expect(page.getByRole('heading', { name: '礼品卡兑换' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('使用礼品卡兑换 Coins 或订阅')).toBeVisible();
  await expect(page.getByText('兑换说明')).toBeVisible();
  await expect(page.getByText('常见问题')).toBeVisible();
  await expect(page.getByRole('button', { name: /前往支持中心/ })).toBeVisible();
  // Gift-by-email (optional delivery channel) entry is present.
  await expect(page.getByText('赠送给朋友（可选邮箱）')).toBeVisible();
  await expect(page.getByText(/邮箱只是投递方式/)).toBeVisible();
  await expect(page.getByRole('button', { name: '发送领取邮件' })).toBeVisible();

  // 60/40 split: main wider than side, side right of main, divider present.
  const main = await page.locator('.portal-giftcard-main').boundingBox();
  const side = await page.locator('.portal-giftcard-side').boundingBox();
  expect(main && side).toBeTruthy();
  expect(side!.x).toBeGreaterThan(main!.x + main!.width - 1);
  const ratio = main!.width / (main!.width + side!.width);
  expect(ratio).toBeGreaterThan(0.55);
  expect(ratio).toBeLessThan(0.66);
  const divider = await page.locator('.portal-giftcard-side').evaluate(
    (el) => getComputedStyle(el).borderLeftWidth + ' ' + getComputedStyle(el).borderLeftColor);
  expect(divider).toContain('1px');
  // No parent card: section has no border/shadow.
  const sectionStyle = await page.locator('.portal-giftcard-center').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { border: cs.borderTopWidth, shadow: cs.boxShadow };
  });
  expect(sectionStyle.border).toBe('0px');
  expect(sectionStyle.shadow).toBe('none');

  // Input/button same height, 52–56px, 14px gap.
  const inputBox = await page.locator('.portal-giftcard-form .portal-giftcard-input-box').boundingBox();
  const btnBox = await page.getByRole('button', { name: '立即兑换' }).boundingBox();
  expect(inputBox && btnBox).toBeTruthy();
  expect(Math.abs(inputBox!.height - btnBox!.height)).toBeLessThanOrEqual(1);
  expect(inputBox!.height).toBeGreaterThanOrEqual(52);
  expect(inputBox!.height).toBeLessThanOrEqual(56);
  expect(Math.round(btnBox!.x - (inputBox!.x + inputBox!.width))).toBe(14);

  await page.screenshot({ path: `${SHOT_DIR}/giftcard-split-1440.png`, fullPage: true });

  // Typing sends nothing; FAQ expand sends nothing.
  const before = net.apiCalls.length;
  await page.getByLabel('礼品卡码').fill(CODE);
  await page.getByText('礼品卡可以兑换什么？').click();
  await expect(page.getByText(/取决于卡的类型/)).toBeVisible();
  expect(net.apiCalls.length).toBe(before);
  expect(net.redeemCalls()).toBe(0);

  // Enter -> confirm step (still no request), confirm -> one 503 request,
  // honest gate-off copy, no fake success.
  await page.getByLabel('礼品卡码').press('Enter');
  await expect(page.getByText(/确认将这张礼品卡兑换到当前登录账号/)).toBeVisible();
  expect(net.redeemCalls()).toBe(0);
  await page.getByRole('button', { name: '确认兑换' }).click();
  await expect(page.getByRole('alert')).toHaveText('兑换暂未开放，敬请期待。', { timeout: 15000 });
  expect(net.redeemCalls()).toBe(1);
  await page.screenshot({ path: `${SHOT_DIR}/giftcard-split-1440-gateoff.png`, fullPage: true });

  // Zoom equivalents (90% / 80% of 1440) + laptop: no horizontal scroll.
  for (const width of [1600, 1800, 1280, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `width ${width}`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `${SHOT_DIR}/giftcard-split-1280.png`, fullPage: true });

  console.log('API_CALLS', JSON.stringify(net.apiCalls));
});

test('mobile stacks title, input, guide, FAQ, support', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile layout only');
  await mockSession(page, 503);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#portal=redeem', { waitUntil: 'load' });
    // Mall is the default tab now; redemption lives on its own tab.
    await page.getByRole('tab', { name: '礼品卡兑换' }).click();
  await expect(page.getByRole('heading', { name: '礼品卡兑换' })).toBeVisible({ timeout: 15000 });

  const main = await page.locator('.portal-giftcard-main').boundingBox();
  const side = await page.locator('.portal-giftcard-side').boundingBox();
  expect(main && side).toBeTruthy();
  expect(side!.y).toBeGreaterThan(main!.y + main!.height - 1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOT_DIR}/giftcard-split-390.png`, fullPage: true });
});
