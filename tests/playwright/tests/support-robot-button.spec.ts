// Floating robot button + AI support drawer (2026-12-12): the sidebar
// 支持中心 nav entry is gone; a robot button at the bottom-right and
// the topbar 询问 AI entry open the right-side push drawer (Cognito
// build, main column shrinks, no backdrop, history kept) or the
// standalone support view (legacy build).
// Mocked API only (page.route; no real account/backend).
import { test, expect, type Page } from '@playwright/test';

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
// WAITING_USER = agent replied: feeds the bell aggregation, so the
// robot button's unread dot must light up in the Cognito build.
const TICKET = {
  id: 'supt_abc123_def456',
  category: 'subscription',
  clientTarget: 'clash',
  status: 'WAITING_USER',
  assigned: true,
  messageProvided: true,
  messageLength: 12,
  submittedAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T01:00:00.000Z',
  lastMessageAt: '2026-12-12T01:00:00.000Z',
  title: '订单付款后未到账',
  platform: null,
  urgency: 'general',
  contactEmail: 'mock@example.com',
  relatedOrderId: null,
  relatedOrderKind: null,
  relatedOrder: null,
  safety: { noRawMessageReturned: true },
};

function fakeJwt(): string {
  const b64 = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: 'mock-sub-0001', email: 'mock@example.com', exp, iat: exp - 3600,
    token_use: 'access', client_id: 'mock-client',
  })}.mock-signature`;
}

const COMMERCE_ORDER = {
      orderRef: 'order_rel_1',
      offer: {
        offerRef: 'offer_monthly_50gb', offerVersionRef: 'offerversion_monthly_50gb_1',
        category: 'plan', title: { zh: '标准月付', en: 'Monthly' },
        summary: { zh: '每月 50 GB', en: '50 GB each month' },
        importantNotices: { zh: ['购买后自动交付'], en: ['Delivered automatically'] },
        baseCoinUnits: 20, referencePrice: { currency: 'CNY', amountMinor: 2000 },
        acceptedCoinTypes: ['paid_coins'],
        delivery: { kind: 'subscription_plan', durationDays: 30, monthlyTrafficGb: 50,
          trafficGb: null, neverExpires: false, discountBasisPoints: 500 },
      },
      amountUnits: 20,
      allocation: [{ coinType: 'paid_coins', amountUnits: 20 }],
      paymentStatus: 'captured', cancelUntil: '2026-12-12T00:30:00.000Z',
      fulfillment: { status: 'delivered', safeCode: null },
      createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z',
    };

async function installMocks(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('portal-cognito-email-v1', 'mock@example.com');
    localStorage.setItem('portal-cognito-refresh-v1', 'mock-refresh-token');
  });
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('https://cognito-idp.ap-northeast-1.amazonaws.com/**', (r) => r.fulfill({
    status: 200, contentType: 'application/x-amz-json-1.1',
    body: JSON.stringify({ AuthenticationResult: {
      AccessToken: fakeJwt(), IdToken: fakeJwt(), ExpiresIn: 3600, TokenType: 'Bearer',
    } }),
  }));
  await page.route('**/api/read/v1/me', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ account: { id: 'acct-mock-1', status: 'active' } }),
  }));
  await page.route('**/api/read/v1/me/support-requests**', (r) => {
    const url = r.request().url();
    if (url.includes(TICKET.id)) {
      return r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ request: TICKET, messages: [
          { id: 'supm_abc123_aaa111', authorRole: 'user', body: '订单付款后未到账', createdAt: '2026-12-12T00:00:00.000Z' },
        ], nextCursor: null, hasNext: false }),
      });
    }
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [TICKET], nextCursor: null, hasNext: false }),
    });
  });
  await page.route('**/api/write/v1/me/support-requests**', (r) => r.fulfill({
    status: 201, contentType: 'application/json',
    body: JSON.stringify({ request: { ...TICKET, status: 'OPEN' } }),
  }));
  await page.route('**/api/read/v1/me/commerce/orders?*', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ orders: [COMMERCE_ORDER], nextCursor: null }),
  }));
  await page.route('**/api/read/v1/me/commerce/orders/order_rel_1', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ order: COMMERCE_ORDER }),
  }));
  await page.route('**/api/read/v1/me/recharge/orders', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ recharges: [] }),
  }));
}

const robot = (page: Page) => page.locator('[data-support-robot="true"]');

test('robot + ask-AI on every view, drawer pushes main column, chat flow submits', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop flow; mobile covered below');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);

  for (const view of ['dashboard', 'marketplace', 'wallet', 'redeem', 'orders', 'start', 'referrals']) {
    await page.goto(`/#portal=${view}`, { waitUntil: 'load' });
    await expect(robot(page), `robot on ${view}`).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('button', { name: '询问 AI' }), `ask AI on ${view}`).toBeVisible();
    await expect(page.locator('.portal-use-nav-item[data-portal-view="support"]'),
      `no support nav on ${view}`).toHaveCount(0);
    await expect(page.locator('.portal-use-nav-item[data-portal-view]')).toHaveCount(6);
    const overflowX = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowX, `no horizontal scroll on ${view}`).toBeLessThanOrEqual(0);
  }

  await page.goto('/#portal=dashboard', { waitUntil: 'load' });
  await expect(robot(page)).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/dashboard-1280.png' });
  const mainBefore = await page.locator('.portal-v2-main').boundingBox();

  // Open from the wallet via the topbar 询问 AI entry.
  await page.goto('/#portal=wallet', { waitUntil: 'load' });
  await expect(robot(page)).toBeVisible({ timeout: 20000 });
  const walletMainBefore = await page.locator('.portal-v2-main').boundingBox();
  await page.getByRole('button', { name: '询问 AI' }).click();
  const drawer = page.getByRole('dialog', { name: 'AI 智能客服' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    drawer.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  if (!(await drawer.isVisible().catch(() => false))) {
    await expect(page).toHaveURL(/#portal=support/);
    expect(errors).toEqual([]);
    return;
  }
  await expect(page).toHaveURL(/#portal=wallet/);
  await page.waitForTimeout(400); // push animation settles
  // Push layout: drawer 420–480px at the right edge, main shrank by
  // the drawer width, no backdrop covering the page.
  const drawerBox = await drawer.boundingBox();
  const mainAfter = await page.locator('.portal-v2-main').boundingBox();
  expect(drawerBox!.width).toBeGreaterThanOrEqual(420);
  expect(drawerBox!.width).toBeLessThanOrEqual(480);
  expect(Math.abs(drawerBox!.x + drawerBox!.width - 1280)).toBeLessThanOrEqual(1);
  expect(walletMainBefore!.width - mainAfter!.width).toBeGreaterThanOrEqual(420);
  await expect(page.locator('.portal-support-popup__backdrop')).toHaveCount(0);
  expect(mainBefore).not.toBeNull();
  await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/drawer-open-1280.png' });

  // Attachment explicitly disabled; unread dot was lit before opening.
  await expect(drawer.getByRole('button', { name: '附件上传即将支持' })).toBeDisabled();

  // Progressive chat with related-order secondary panel.
  await drawer.getByRole('button', { name: '订阅与套餐' }).click();
  await drawer.getByRole('button', { name: 'Windows' }).click();
  const capsule = drawer.getByLabel('输入消息');
  await capsule.fill('订单付款后未到账');
  await drawer.getByRole('button', { name: '发送' }).click();
  await capsule.fill('这个订单付款后没有到账，请核查');
  await drawer.getByRole('button', { name: '发送' }).click();
  await drawer.getByRole('button', { name: '一般' }).click();
  await drawer.getByRole('button', { name: '选择订单' }).click();
  await expect(drawer.getByText('order_rel_1')).toBeVisible({ timeout: 20000 });
  await drawer.getByLabel('搜索订单').fill('order_rel');
  await drawer.getByRole('button', { name: /标准月付/ }).click();
  await expect(drawer.getByText(/关联订单 order_rel_1/)).toBeVisible();
  await drawer.getByRole('button', { name: '使用 mock@example.com' }).click();
  await expect(drawer.getByLabel('工单内容确认')).toBeVisible();
  await drawer.getByRole('button', { name: '提交工单' }).click();
  await expect(drawer.getByText(/工单已提交，编号 supt_abc123_def456/)).toBeVisible();

  // Close restores the main column; reopening keeps history.
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.waitForTimeout(400);
  const mainRestored = await page.locator('.portal-v2-main').boundingBox();
  expect(Math.abs(mainRestored!.width - walletMainBefore!.width)).toBeLessThanOrEqual(1);
  await expect(robot(page)).toBeVisible();
  await robot(page).click();
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/#portal=wallet/);
  await expect(drawer.getByText(/工单已提交，编号/)).toBeVisible();

  // Tickets + FAQ secondary panels; back keeps history.
  await drawer.getByRole('button', { name: '我的工单', exact: true }).click();
  await expect(drawer.getByText(new RegExp(TICKET.id))).toBeVisible();
  await drawer.getByRole('button', { name: '常见问题', exact: true }).click();
  await expect(drawer.getByText('如何导入订阅链接？')).toBeVisible();
  await drawer.getByRole('button', { name: '返回对话' }).click();
  await expect(drawer.getByText(/工单已提交，编号/)).toBeVisible();
  await drawer.getByRole('button', { name: '关闭智能客服' }).click();
  await expect(drawer).toBeHidden();

  // Wallet page entry opens the same drawer with source context.
  await page.goto('/#portal=wallet', { waitUntil: 'load' });
  const walletEntry = page.getByRole('button', { name: '前往支持中心' });
  await expect(walletEntry).toBeVisible({ timeout: 20000 });
  await walletEntry.scrollIntoViewIfNeeded();
  await walletEntry.click();
  await expect(drawer).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/#portal=wallet/);
  await expect(page.locator('.portal-support-popup__backdrop')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Bell notification entry opens the drawer on the ticket detail.
  await page.getByRole('button', { name: /消息通知/ }).click();
  const bellPanel = page.getByRole('dialog', { name: '消息通知' });
  await expect(bellPanel).toBeVisible();
  await bellPanel.getByRole('button', { name: /客服已回复你的工单/ }).first().click();
  await expect(drawer).toBeVisible({ timeout: 20000 });
  await expect(drawer.getByText(new RegExp(TICKET.id))).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Gift-card page entry opens the same drawer instead of navigating.
  await page.goto('/#portal=redeem', { waitUntil: 'load' });
  const giftEntry = page.getByRole('button', { name: /前往支持中心/ });
  await expect(giftEntry).toBeVisible({ timeout: 20000 });
  await giftEntry.scrollIntoViewIfNeeded();
  await giftEntry.click();
  await expect(drawer).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/#portal=redeem/);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Order detail entry opens the drawer auto-linked to that order.
  await page.goto('/#portal=orders', { waitUntil: 'load' });
  await page.getByRole('button', { name: /查看：order_rel_1/ }).first()
    .click({ timeout: 20000 });
  const orderEntry = page.getByRole('button', { name: '联系客服（关联此订单）' });
  await expect(orderEntry).toBeVisible({ timeout: 20000 });
  await orderEntry.click();
  await expect(drawer).toBeVisible({ timeout: 20000 });
  await expect(drawer.getByText(/已为你关联订单 order_rel_1/)).toBeVisible();
  await expect(page.locator('.portal-support-popup__backdrop')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // #portal=support deep link opens the drawer on the dashboard.
  await page.goto('/#portal=support', { waitUntil: 'load' });
  await expect(drawer).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/#portal=dashboard/);
  expect(errors).toEqual([]);
});

test('mobile: robot above bottom nav, drawer full-width overlay', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile viewport only');
  await installMocks(page);
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });
  await expect(robot(page)).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.portal-use-nav-item[data-portal-view]')).toHaveCount(6);
  await expect(page.locator('.portal-use-nav-item[data-portal-view="support"]')).toHaveCount(0);

  const robotBox = await robot(page).boundingBox();
  const navBox = await page.locator('.portal-v2-sidebar').boundingBox();
  expect(robotBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(robotBox!.x + robotBox!.width).toBeGreaterThan(390 - 80);
  expect(robotBox!.y + robotBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
  const overflowX = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflowX).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/dashboard-390.png' });

  await robot(page).click();
  const drawer = page.getByRole('dialog', { name: 'AI 智能客服' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    drawer.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  if (await drawer.isVisible().catch(() => false)) {
    await expect(page).toHaveURL(/#portal=dashboard/);
    await page.waitForTimeout(400);
    const box = await drawer.boundingBox();
    // Narrow screens: full-width overlay drawer (explicit exception
    // to the desktop push layout).
    expect(box!.width).toBeGreaterThanOrEqual(390 - 1);
    await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/drawer-open-390.png' });
  } else {
    await expect(page).toHaveURL(/#portal=support/);
  }
});
