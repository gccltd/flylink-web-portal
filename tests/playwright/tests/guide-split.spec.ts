// Guide center split layout (2026-12-12): left 60 / right 40, no cards.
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
const TICKET = {
  id: 'supt_abc123_def456',
  category: 'subscription',
  clientTarget: 'clash',
  status: 'OPEN',
  assigned: false,
  messageProvided: true,
  messageLength: 12,
  submittedAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
  lastMessageAt: null,
  title: '订单付款后未到账',
  platform: null,
  urgency: 'general',
  contactEmail: 'mock@example.com',
  relatedOrderId: 'ord-rel-1',
  relatedOrderKind: 'commerce',
  relatedOrder: {
    id: 'ord-rel-1', kind: 'commerce', status: 'captured',
    amountUnits: 300, createdAt: '2026-12-12T00:00:00.000Z',
  },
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

async function installMocks(page: Page, counts: { supportList: number }) {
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
    counts.supportList += 1;
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [TICKET], nextCursor: null, hasNext: false }),
    });
  });
}

const SHOTS = process.env.GUIDE_SPLIT_SHOTS ?? '';

test('guide split: no cards, divider, welcome/contact, responsive shots', async ({ page }) => {
  const counts = { supportList: 0 };
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page, counts);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#portal=start', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '指导中心' }).first()).toBeVisible({ timeout: 20000 });

  // No card containers; split columns present with a hairline divider.
  await expect(page.locator('.portal-guide-card')).toHaveCount(0);
  const main = page.locator('.portal-guide-main');
  const side = page.locator('.portal-guide-side');
  await expect(main).toBeVisible();
  await expect(side).toBeVisible();
  const [mainBox, sideBox] = [await main.boundingBox(), await side.boundingBox()];
  expect(mainBox && sideBox && sideBox.x > mainBox.x).toBeTruthy();
  const ratio = (mainBox!.width) / (mainBox!.width + sideBox!.width);
  expect(ratio).toBeGreaterThan(0.55);
  expect(ratio).toBeLessThan(0.65);
  const borderLeft = await side.evaluate((el) => getComputedStyle(el).borderLeftWidth);
  expect(borderLeft).toBe('1px');
  // Nav has no 支持中心 (removed earlier; old concept screenshot aside).
  await expect(page.locator('nav').getByText('支持中心', { exact: true })).toHaveCount(0);

  await expect(page.getByText('欢迎使用')).toBeVisible();
  await expect(page.getByRole('button', { name: /开始配置/ })).toBeVisible();
  await expect(page.getByText('没有找到答案？')).toBeVisible();
  for (const name of ['Windows', 'macOS', 'Android', 'iOS']) {
    await expect(page.locator('.portal-guide-platform', { hasText: name })).toBeVisible();
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-split-1440.png` });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-split-1280.png` });

  // Contact entry opens the AI drawer (Cognito build) without route change.
  await page.setViewportSize({ width: 1440, height: 1000 });
  const contact = page.locator('.portal-guide-contact-link');
  await contact.scrollIntoViewIfNeeded();
  await contact.click();
  const dialog = page.getByRole('dialog', { name: 'AI 智能客服' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    dialog.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  if (await dialog.isVisible().catch(() => false)) {
    await expect(page).toHaveURL(/#portal=start/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-split-drawer-1440.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }

  // Narrow: single column, no horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/guide-split-390.png` });
  expect(errors).toEqual([]);
});
