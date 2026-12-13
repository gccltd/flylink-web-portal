// Guide center + AI support drawer (2026-12-12). Mocked API only
// (page.route; no real account/backend). The Cognito build renders the
// guide center + drawer; the legacy CI build keeps the standalone
// support page, so drawer assertions skip there.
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

test('guide center search/fold/summon + drawer history/request counts', async ({ page }) => {
  const counts = { supportList: 0 };
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page, counts);
  await page.goto('/#portal=start', { waitUntil: 'load' });

  const guideHeading = page.getByRole('heading', { name: '指导中心' }).first();
  await expect(guideHeading).toBeVisible({ timeout: 20000 });

  // Search: local filter + highlight + clear + empty state.
  const search = page.getByLabel('搜索指导中心');
  await search.fill('导入');
  await expect(page.locator('.portal-guide-center mark').first()).toBeVisible();
  await expect(page.getByText('如何购买或续费套餐？')).toHaveCount(0);
  await page.getByLabel('清空搜索').click();
  await expect(page.getByText('如何购买或续费套餐？')).toBeVisible();
  await search.fill('不存在的问题xyz');
  await expect(page.getByText(/没有找到与/)).toBeVisible();
  await page.getByLabel('清空搜索').click();

  // FAQ fold expands in place.
  await page.getByText('连接失败怎么办？').click();
  await expect(page.getByText(/先更新订阅，或换一条线路再试/)).toBeVisible();

  // Baseline: the bell notification center also reads the support list
  // once at page load; drawer assertions use the delta from here.
  await page.waitForTimeout(500);
  const baselineList = counts.supportList;

  // Bottom human entry opens the drawer without a route change
  // (Cognito build); legacy build navigates to the support page.
  const human = page.getByRole('button', { name: '联系人工客服' }).last();
  await human.scrollIntoViewIfNeeded();
  await human.click();
  const dialog = page.getByRole('dialog', { name: 'AI 智能客服' });
  const legacySubmit = page.getByRole('button', { name: '提交问题' });
  await Promise.race([
    dialog.waitFor({ state: 'visible', timeout: 20000 }),
    legacySubmit.waitFor({ state: 'visible', timeout: 20000 }),
  ]);
  test.skip(!(await dialog.isVisible().catch(() => false)), 'legacy build: no drawer');
  await expect(page).toHaveURL(/#portal=start/);
  // No backdrop: the drawer pushes in beside the main column.
  await expect(page.locator('.portal-support-popup__backdrop')).toHaveCount(0);
  await expect(dialog.getByText('附件上传即将支持')).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  // Opening the drawer alone issues no ticket-list request.
  await page.waitForTimeout(400);
  expect(counts.supportList).toBe(baselineList);

  // Category was prefilled by the guide entry: platform question first.
  await dialog.getByRole('button', { name: '跳过' }).click();
  const capsule = dialog.getByLabel('输入消息');
  await capsule.fill('草稿标题六个字');
  await dialog.getByRole('button', { name: '发送' }).click();
  await expect(dialog.getByText('草稿标题六个字')).toBeVisible();

  // Tickets secondary panel: first open loads the list exactly once.
  await dialog.getByRole('button', { name: '我的工单', exact: true }).click();
  await expect(dialog.getByText(new RegExp(TICKET.id))).toBeVisible();
  await expect.poll(() => counts.supportList).toBe(baselineList + 1);
  await dialog.getByRole('button', { name: '常见问题', exact: true }).click();
  await expect(dialog.getByText('如何导入订阅链接？')).toBeVisible();
  await dialog.getByRole('button', { name: '返回对话' }).click();
  await expect(dialog.getByText('草稿标题六个字')).toBeVisible();
  expect(counts.supportList).toBe(baselineList + 1);

  // ESC closes; reopening via the robot restores history, no refetch.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.locator('[data-support-robot="true"]').click();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#portal=start/);
  await expect(dialog.getByText('草稿标题六个字')).toBeVisible();
  expect(counts.supportList).toBe(baselineList + 1);

  await dialog.getByRole('button', { name: '关闭智能客服' }).click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});
