// Independent five-step setup wizard page (2026-12-13).
// Mocked API only (page.route; no real account/backend). The mock
// subscription link is synthetic and labelled as such in receipts.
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
const MOCK_SUB_URL = 'https://example.com/sub/mock-token-0123456789abcdef0123456789';
const REQUEST_ITEM = {
  id: 'req-mock-1',
  portalUserRef: 'mock-user-0001',
  plan: 'monthly',
  clientTarget: 'clash',
  durationDays: 30,
  quantity: 1,
  status: 'delivered',
  submittedAt: now.toISOString(),
  updatedAt: now.toISOString(),
  validUntil: new Date(now.getTime() + 30 * 86400_000).toISOString(),
  subscriptionUrl: MOCK_SUB_URL,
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
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [REQUEST_ITEM], accountEntitlements: [] }) }));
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
  await page.route('**/api/read/v1/me/entitlements', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ entitlements: [{
      id: 'ent-mock-1', status: 'active',
      validUntil: new Date(Date.now() + 30 * 86400_000).toISOString(),
      trafficLimitBytes: 100 * 1024 ** 3,
    }] }),
  }));
  await page.route('**/api/read/v1/me/subscription/requests', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [REQUEST_ITEM] }),
  }));
  await page.route('**/api/read/v1/me/usage', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ usage: [] }),
  }));
  await page.route('**/api/write/v1/me/subscription/reveal', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ request: REQUEST_ITEM }),
  }));
}

const SHOTS = process.env.SETUP_WIZARD_SHOTS ?? '';

test('setup wizard: guide entry routes to independent five-step page, full flow', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#portal=start', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '指导中心' }).first()).toBeVisible({ timeout: 20000 });
  // No embedded wizard in the guide center anymore.
  await expect(page.locator('.portal-guide-wizard')).toHaveCount(0);

  // Search state survives the round trip to the wizard and back.
  await page.getByLabel('搜索指导中心').fill('导入');
  await page.getByRole('button', { name: /开始配置/ }).click();
  await expect(page).toHaveURL(/#portal=setup/);
  await expect(page.locator('.portal-setup-head h2')).toBeVisible();
  await expect(page.getByText(/按照以下 5 个步骤/)).toBeVisible();
  for (const name of ['选择平台', '下载与安装', '导入订阅', '连接测试', '完成配置']) {
    await expect(page.locator('.portal-setup-progress', { hasText: name })).toBeVisible();
  }
  const overflow = () => page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-step1-1440.png` });

  const next = page.locator('.portal-setup-footer .portal-setup-primary');
  await expect(next).toBeDisabled();
  await page.getByRole('radio', { name: /Windows/ }).click();
  await expect(next).toBeEnabled();
  await next.click();

  // Step 2: Windows clients with real download hrefs.
  await expect(page.getByText('Clash Verge Rev').first()).toBeVisible();
  await expect(page.locator('.portal-setup-badge')).toHaveText('推荐');
  const download = page.getByRole('link', { name: /查看 Clash Verge Rev 发布版/ });
  await expect(download).toHaveAttribute(
    'href', 'https://github.com/clash-verge-rev/clash-verge-rev/releases');
  await expect(next).toBeDisabled();
  await page.locator('.portal-setup-client__pick', { hasText: 'Clash Verge Rev' }).click();
  await page.getByLabel(/我已完成安装/).check();
  await expect(next).toBeEnabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-step2-1440.png` });
  await next.click();

  // Step 3: subscription + QR from the (mock) real link; token not in DOM text.
  await expect(page.getByAltText('订阅二维码')).toBeVisible({ timeout: 20000 });
  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain(MOCK_SUB_URL);
  await expect(page.getByText(/左侧导航「订阅」/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-step3-1440.png` });
  await page.getByLabel(/我已在客户端完成导入/).check();
  await next.click();

  // Step 4: honest test, then user confirmation.
  await expect(page.getByText(/暂无法检测（浏览器无法读取客户端节点状态/)).toBeVisible();
  await page.getByRole('button', { name: '开始连接测试' }).click();
  await expect(page.getByText(/订阅可用（服务端验证）/)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/本机浏览器可访问本站/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-step4-1440.png` });
  await page.getByLabel(/我已在客户端连接（用户确认/).check();
  await next.click();

  // Step 5: completion summary + exits.
  await expect(page.getByText('恭喜，已完成配置')).toBeVisible();
  await expect(page.getByText('配置摘要')).toBeVisible();
  await expect(page.getByRole('button', { name: '开始使用' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-step5-1440.png` });

  // Back to guide: search query preserved.
  await page.getByRole('button', { name: '返回指导中心' }).first().click();
  await expect(page).toHaveURL(/#portal=start/);
  await expect(page.getByLabel('搜索指导中心')).toHaveValue('导入');

  // Narrow + mid widths: no horizontal overflow. Re-enter via the
  // guide entry (a hash-only goto does not re-route the SPA).
  await page.getByLabel('搜索指导中心').fill('');
  await page.getByRole('button', { name: /开始配置/ }).click();
  await expect(page.locator('.portal-setup-head h2')).toBeVisible({ timeout: 20000 });
  for (const width of [1366, 1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.portal-setup-head h2')).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(300);
    expect(await overflow()).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-${width}.png` });
  }
  expect(errors).toEqual([]);
});
