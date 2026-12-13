// Floating robot button (2026-12-12): the sidebar 支持中心 nav entry is
// gone; a robot button at the bottom-right of every signed-in view
// summons the existing global support popup (Cognito build, no route
// change, draft kept) or the standalone support view (legacy build).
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
  await page.route('**/api/read/v1/me/support-requests**', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [TICKET], nextCursor: null, hasNext: false }),
  }));
}

const robot = (page: Page) => page.locator('[data-support-robot="true"]');

test('robot button on every view, no support nav entry, summons popup in place', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop flow; mobile covered below');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);

  for (const view of ['dashboard', 'marketplace', 'wallet', 'redeem', 'orders', 'start', 'referrals']) {
    await page.goto(`/#portal=${view}`, { waitUntil: 'load' });
    await expect(robot(page), `robot on ${view}`).toBeVisible({ timeout: 20000 });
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

  // Summon from the wallet view: popup over the page, route untouched
  // (Cognito) or standalone support view (legacy).
  await page.goto('/#portal=wallet', { waitUntil: 'load' });
  await expect(robot(page)).toBeVisible({ timeout: 20000 });
  await robot(page).click();
  const dialog = page.getByRole('dialog', { name: '支持中心' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    dialog.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  const isPopup = await dialog.isVisible().catch(() => false);
  if (!isPopup) {
    await expect(page).toHaveURL(/#portal=support/);
    expect(errors).toEqual([]);
    return;
  }
  await expect(page).toHaveURL(/#portal=wallet/);
  await page.waitForTimeout(400); // drop/fade animation settles
  await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/popup-open-1280.png' });

  // Draft survives ESC close + robot reopen; focus returns to the robot.
  await page.getByLabel('问题标题').fill('机器人按钮草稿标题');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(robot(page)).toBeFocused();
  await robot(page).click();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#portal=wallet/);
  await expect(page.getByLabel('问题标题')).toHaveValue('机器人按钮草稿标题');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Unread support reply lights the dot (bell aggregation, no new API).
  await expect(page.locator('[data-support-robot-unread]')).toBeVisible({ timeout: 20000 });
  await expect(robot(page)).toHaveAccessibleName(/支持中心，1 条未读回复/);

  // Gift-card page entry summons the same popup instead of navigating.
  await page.goto('/#portal=redeem', { waitUntil: 'load' });
  const giftEntry = page.getByRole('button', { name: /前往支持中心/ });
  await expect(giftEntry).toBeVisible({ timeout: 20000 });
  await giftEntry.scrollIntoViewIfNeeded();
  await giftEntry.click();
  await expect(dialog).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/#portal=redeem/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // #portal=support deep link still opens the popup (on the dashboard).
  await page.goto('/#portal=support', { waitUntil: 'load' });
  await expect(dialog).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(/#portal=dashboard/);
  expect(errors).toEqual([]);
});

test('mobile: robot button visible above the bottom navigation', async ({ page }, testInfo) => {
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
  // Bottom-right, clear of the bottom bar, inside the viewport.
  expect(robotBox!.x + robotBox!.width).toBeGreaterThan(390 - 80);
  expect(robotBox!.y + robotBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
  expect(robotBox!.y).toBeGreaterThan(0);
  const overflowX = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflowX).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/dashboard-390.png' });

  await robot(page).click();
  const dialog = page.getByRole('dialog', { name: '支持中心' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    dialog.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  if (await dialog.isVisible().catch(() => false)) {
    await expect(page).toHaveURL(/#portal=dashboard/);
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'tests/playwright/screenshots/support-robot/popup-open-390.png' });
  } else {
    await expect(page).toHaveURL(/#portal=support/);
  }
});
