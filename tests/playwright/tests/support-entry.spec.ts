// Support entry (2026-12-12): sidebar 联系客服 -> #portal=support with a
// mocked API (page.route only; no real account, no real backend).
//
// The CI Playwright job builds with Cognito OFF (legacy cookie session,
// legacy support form), while the production build has Cognito ON (new
// ticket panel: create/list/detail/reply via /api/read|write/v1/me/
// support-requests). This spec seeds both session shapes and asserts
// whichever surface the build under test actually renders, so it is
// meaningful in both builds instead of only one.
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

async function installMocks(page: Page, captured: Array<{ method: string; url: string; body: string }>) {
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
  // Support BFF surface (production build).
  await page.route('**/api/read/v1/me/support-requests**', (r) => {
    const url = r.request().url();
    captured.push({ method: r.request().method(), url, body: '' });
    const isDetail = url.includes(TICKET_ID);
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(isDetail
        ? { request: TICKET, messages: [
            { id: 'supm_abc123_aaa111', authorRole: 'user', body: '导入订阅后一直连不上', createdAt: '2026-12-12T00:00:00.000Z' },
            { id: 'supm_abc123_bbb222', authorRole: 'support_agent', body: '请提供客户端版本', createdAt: '2026-12-12T01:00:00.000Z' },
          ], nextCursor: null, hasNext: false }
        : { items: [TICKET], nextCursor: null, hasNext: false }),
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

test('sidebar 联系客服 opens the support view and the mocked API flow works', async ({ page }) => {
  const captured: Array<{ method: string; url: string; body: string }> = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page, captured);
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });

  const entry = page.locator('[data-portal-view="support"]');
  await expect(entry).toBeVisible({ timeout: 20000 });
  await expect(entry).toContainText('联系客服');
  await entry.click();
  await expect(page).toHaveURL(/#portal=support/);
  await expect(page.getByRole('heading', { name: /联系客服|提交问题/ }).first()).toBeVisible();

  // Wait for whichever surface this build renders (lazy chunk + list
  // load on the new panel) before branching.
  const newPanel = page.getByText('我的工单');
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    newPanel.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  if (await newPanel.isVisible().catch(() => false)) {
    // Production (Cognito-on) build: list -> detail -> reply, all mocked.
    await expect(page.getByText('待你回复')).toBeVisible();
    await page.getByRole('button', { name: /客户端导入/ }).click();
    await expect(page.getByText('请提供客户端版本')).toBeVisible();
    await page.getByLabel('回复客服').fill('版本是 1.2.3');
    await page.getByRole('button', { name: '发送回复' }).click();
    await expect(page.getByText('版本是 1.2.3')).toBeVisible();
    const reply = captured.find((c) => c.url.includes('/api/write/v1/me/support-requests/'));
    expect(reply?.method).toBe('POST');
    expect(JSON.parse(reply?.body ?? '{}')).toEqual({ message: '版本是 1.2.3' });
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
