// AI support drawer (2026-12-12): the floating robot button opens the
// right-side drawer (Cognito build, no route change) or #portal=support (legacy)
// with a mocked API (page.route only; no real account, no real
// backend).
//
// The CI Playwright job builds with Cognito OFF (legacy cookie session,
// legacy support form), while the production build has Cognito ON (new
// Support Center: tabs, create with title/platform/urgency/contact
// email, ticket table with search/filters, detail/reply via
// /api/read|write/v1/me/support-requests). This spec seeds both
// session shapes and asserts whichever surface the build under test
// actually renders, so it is meaningful in both builds.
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
const TICKET_ID = 'supt_abc123_def456';
const TICKET = {
  id: TICKET_ID,
  category: 'client_import',
  clientTarget: 'clash',
  status: 'WAITING_USER',
  assigned: true,
  messageProvided: true,
  messageLength: 12,
  submittedAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T01:00:00.000Z',
  lastMessageAt: '2026-12-12T01:00:00.000Z',
  title: '导入订阅后一直连不上',
  platform: 'windows',
  urgency: 'urgent',
  contactEmail: 'mock@example.com',
  safety: { noRawMessageReturned: true },
};
const OLD_TICKET = {
  ...TICKET,
  id: 'supt_old123_abc999',
  category: 'subscription',
  status: 'RESOLVED',
  title: null,
  platform: null,
  urgency: 'general',
  contactEmail: null,
};

type Captured = Array<{ method: string; url: string; body: string }>;

async function installMocks(page: Page, captured: Captured) {
  await page.addInitScript(() => {
    localStorage.setItem('portal-cognito-email-v1', 'mock@example.com');
    localStorage.setItem('portal-cognito-refresh-v1', 'mock-refresh-token');
  });
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  // Legacy session shape (Cognito-off build).
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/support-requests', (r) => {
    captured.push({ method: r.request().method(), url: r.request().url(), body: r.request().postData() ?? '' });
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ request: {
        id: 'psup_mock_1', portalUserRef: SESSION.userRef, category: 'client_import',
        clientTarget: 'clash', submittedAt: now.toISOString(),
      } }),
    });
  });
  // Cognito session shape (production build): refresh + /me.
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
  // Support BFF surface (production build). List honours the
  // status/category/q filters the panel sends.
  await page.route('**/api/read/v1/me/support-requests**', (r) => {
    const url = r.request().url();
    captured.push({ method: r.request().method(), url, body: '' });
    const isDetail = url.includes(TICKET_ID) || url.includes(OLD_TICKET.id);
    if (isDetail) {
      const ticket = url.includes(OLD_TICKET.id) ? OLD_TICKET : TICKET;
      return r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ request: ticket, messages: [
          { id: 'supm_abc123_aaa111', authorRole: 'user', body: '导入订阅后一直连不上', createdAt: '2026-12-12T00:00:00.000Z' },
          { id: 'supm_abc123_bbb222', authorRole: 'support_agent', body: '请提供客户端版本', createdAt: '2026-12-12T01:00:00.000Z' },
        ], nextCursor: null, hasNext: false }),
      });
    }
    const params = new URL(url).searchParams;
    let items = [TICKET, OLD_TICKET];
    const status = params.get('status');
    const category = params.get('category');
    const q = params.get('q');
    if (status) items = items.filter((item) => item.status === status);
    if (category) items = items.filter((item) => item.category === category);
    if (q) items = items.filter((item) => item.id.includes(q) || (item.title ?? '').includes(q));
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items, nextCursor: null, hasNext: false }),
    });
  });
  await page.route('**/api/write/v1/me/support-requests**', (r) => {
    const url = r.request().url();
    captured.push({ method: r.request().method(), url, body: r.request().postData() ?? '' });
    const isReply = url.includes('/messages');
    return r.fulfill({
      status: 201, contentType: 'application/json',
      body: JSON.stringify(isReply
        ? { message: { id: 'supm_abc123_ccc333', authorRole: 'user', body: '版本是 1.2.3', createdAt: '2026-12-12T02:00:00.000Z' },
            request: { id: TICKET_ID, status: 'IN_PROGRESS', updatedAt: '2026-12-12T02:00:00.000Z' } }
        : { request: { ...TICKET, status: 'OPEN' } }),
    });
  });
}

function fakeJwt(): string {
  const b64 = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: 'mock-sub-0001', email: 'mock@example.com', exp, iat: exp - 3600,
    token_use: 'access', client_id: 'mock-client',
  })}.mock-signature`;
}

async function openSupport(page: Page): Promise<boolean> {
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });
  // No sidebar 支持中心 entry any more; the robot button is the entry.
  await expect(page.locator('[data-portal-view="support"]')).toHaveCount(0);
  const entry = page.locator('[data-support-robot="true"]');
  await expect(entry).toBeVisible({ timeout: 20000 });
  await expect(entry).toHaveAccessibleName(/支持中心/);
  await entry.click();
  const drawer = page.getByRole('dialog', { name: 'AI 智能客服' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    drawer.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  const isNew = await drawer.isVisible().catch(() => false);
  // Cognito build: drawer opens without leaving the dashboard route.
  // Legacy build: still navigates to the standalone support page.
  await expect(page).toHaveURL(isNew ? /#portal=dashboard/ : /#portal=support/);
  return isNew;
}

test('robot button opens the support drawer and the mocked API flow works', async ({ page }) => {
  const captured: Captured = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page, captured);
  const isNewPanel = await openSupport(page);

  if (isNewPanel) {
    const drawer = page.getByRole('dialog', { name: 'AI 智能客服' });
    // Progressive chat: chips + capsule collect the ticket fields.
    await expect(drawer.getByText('附件上传即将支持')).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await drawer.getByRole('button', { name: '客户端导入与连接' }).click();
    await drawer.getByRole('button', { name: 'Windows' }).click();
    const capsule = drawer.getByLabel('输入消息');
    await capsule.fill('导入订阅后一直连不上');
    await drawer.getByRole('button', { name: '发送' }).click();
    await capsule.fill('导入订阅后一直连不上，请帮忙看看');
    await drawer.getByRole('button', { name: '发送' }).click();
    await drawer.getByRole('button', { name: '较急' }).click();
    await drawer.getByRole('button', { name: '不关联订单' }).click();
    await drawer.getByRole('button', { name: '使用 mock@example.com' }).click();
    await expect(drawer.getByLabel('工单内容确认')).toBeVisible();
    await drawer.getByRole('button', { name: '提交工单' }).click();
    await expect(drawer.getByText(new RegExp(`工单已提交，编号 ${TICKET_ID}`))).toBeVisible();
    const create = captured.find((c) => c.method === 'POST' && c.url.includes('/api/write/v1/me/support-requests') && !c.url.includes('/messages'));
    expect(JSON.parse(create?.body ?? '{}')).toEqual({
      category: 'client_import',
      message: '导入订阅后一直连不上，请帮忙看看',
      clientTarget: 'clash',
      title: '导入订阅后一直连不上',
      platform: 'windows',
      urgency: 'urgent',
      contactEmail: 'mock@example.com',
    });

    // My tickets secondary panel: list, detail, reply.
    await drawer.getByRole('button', { name: '查看我的工单' }).click();
    await expect(drawer.getByText('请提供客户端版本')).toBeVisible();
    await drawer.getByLabel('补充信息').fill('版本是 1.2.3');
    await drawer.getByRole('button', { name: '发送回复' }).click();
    await expect(drawer.getByText('版本是 1.2.3')).toBeVisible();
    const reply = captured.find((c) => c.url.includes('/api/write/v1/me/support-requests/'));
    expect(reply?.method).toBe('POST');
    expect(JSON.parse(reply?.body ?? '{}')).toEqual({ message: '版本是 1.2.3' });

    await drawer.getByRole('button', { name: '返回工单列表' }).click();
    await expect(drawer.getByText(new RegExp(OLD_TICKET.id))).toBeVisible();
    await drawer.getByLabel('搜索工单').fill('supt_old');
    await drawer.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(drawer.getByText(new RegExp(TICKET_ID))).toHaveCount(0);
    const listUrls = captured.filter((c) => c.url.includes('/api/read/v1/me/support-requests?')).map((c) => c.url);
    expect(listUrls.some((url) => url.includes('q=supt_old'))).toBe(true);

    // FAQ secondary panel shares the guide FAQ data.
    await drawer.getByRole('button', { name: '常见问题', exact: true }).click();
    await expect(drawer.getByText('如何导入订阅链接？')).toBeVisible();
    await expect(drawer.getByText('连接失败怎么办？')).toBeVisible();
    // Back to chat: conversation history intact.
    await drawer.getByRole('button', { name: '返回对话' }).click();
    await expect(drawer.getByText(/工单已提交，编号/)).toBeVisible();
  } else {
    // CI (Cognito-off) build: legacy form submits to the legacy endpoint.
    await page.getByLabel('问题描述').fill('导入订阅后一直连不上，请帮忙看看');
    await page.getByRole('button', { name: '提交问题' }).click();
    await expect(page.getByText(/问题已提交/)).toBeVisible();
    const submit = captured.find((c) => c.url.includes('/api/portal/support-requests'));
    expect(submit?.method).toBe('POST');
    expect(JSON.parse(submit?.body ?? '{}')).toMatchObject({ category: 'client_import' });
  }
  expect(errors).toEqual([]);
});

test('support drawer fits 1920/1600/1440/1366 without horizontal overflow', async ({ page }) => {
  const captured: Captured = [];
  await installMocks(page, captured);
  const isNewPanel = await openSupport(page);
  test.skip(!isNewPanel, 'legacy build has no support drawer');
  const drawer = page.getByRole('dialog', { name: 'AI 智能客服' });
  await drawer.getByRole('button', { name: '我的工单', exact: true }).click();
  await expect(drawer.getByText(new RegExp(TICKET.id))).toBeVisible();
  for (const width of [1920, 1600, 1440, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `width ${width}`).toBeLessThanOrEqual(0);
    const box = await drawer.boundingBox();
    expect(box, `drawer at ${width}`).not.toBeNull();
    expect(box!.width, `drawer width at ${width}`).toBeGreaterThanOrEqual(420);
    expect(box!.width, `drawer width at ${width}`).toBeLessThanOrEqual(480);
    await page.screenshot({ path: `test-results/support-drawer-${width}.png` });
  }
});
