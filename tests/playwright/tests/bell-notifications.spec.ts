// Bell notification center (2026-12-28): server-backed feed. The
// topbar bell opens the message drawer; list/unread/read state come
// from the backend notification endpoints (platform=web, incl. the
// windows/macos version entries with the download pill). Synthetic
// session and payloads only (page.route) — no real account, no real
// backend.
//
// Two build shapes, like support-entry.spec.ts: the CI build is
// Cognito-off (no notification client -> the drawer states
// unavailable, no badge, no fake empty feed); the production build
// is Cognito-on (mocked /api/read|write/v1/me/notifications* feed:
// support reply + version entry, badge = server unread count,
// mark-all clears via the write endpoint). Either way the bell must
// not navigate to orders.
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
// Backend-real notification shapes.
const NOTIFICATIONS = [
  {
    id: 'ntf_support_1', kind: 'support',
    titleZh: '客服已回复你的工单', titleEn: 'Support replied to your ticket',
    bodyZh: '客户端导入', bodyEn: 'Client import',
    actionType: 'support', actionRef: TICKET_ID, actionUrl: null,
    appVersion: null, versionCode: null, downloadUrl: null,
    createdAtMs: Date.parse('2026-12-28T01:00:00.000Z'), read: false,
  },
  {
    id: 'ntf_ver_win', kind: 'version',
    titleZh: '新版本 v0.2.12 已发布', titleEn: 'Version v0.2.12 is available',
    bodyZh: 'Windows 版更新', bodyEn: 'Windows update',
    actionType: 'download_update', actionRef: 'windows:0.2.12', actionUrl: null,
    appVersion: '0.2.12', versionCode: 212,
    downloadUrl: 'https://github.com/gccltd/flylink-desktop/releases/download/v0.2.12/FlyLink_0.2.12_x64_en-US.msi',
    createdAtMs: Date.parse('2026-12-28T00:00:00.000Z'), read: false,
  },
  {
    id: 'ntf_ver_mac', kind: 'version',
    titleZh: '新版本 v0.2.12 已发布', titleEn: 'Version v0.2.12 is available',
    bodyZh: 'macOS 版更新', bodyEn: 'macOS update',
    actionType: 'download_update', actionRef: 'macos:0.2.12', actionUrl: null,
    appVersion: '0.2.12', versionCode: 212,
    downloadUrl: 'https://github.com/gccltd/flylink-desktop/releases/download/v0.2.12/FlyLink_0.2.12_universal.dmg',
    createdAtMs: Date.parse('2026-12-28T00:00:00.000Z'), read: false,
  },
];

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
  // Stateful server feed: mark-read/mark-all mutate read flags and
  // the unread count exactly like the backend view (platform=web).
  const feed = NOTIFICATIONS.map((item) => ({ ...item }));
  const unread = () => feed.filter((item) => !item.read).length;
  await page.addInitScript(() => {
    localStorage.setItem('portal-cognito-email-v1', 'mock@example.com');
    localStorage.setItem('portal-cognito-refresh-v1', 'mock-refresh-token');
  });
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  // Cognito session shape (production build).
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
  // Server notification feed (read + write surfaces).
  await page.route('**/api/read/v1/me/notifications/unread-count**', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ unreadCount: unread() }),
  }));
  await page.route('**/api/read/v1/me/notifications**', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ notifications: feed, nextCursor: null, unreadCount: unread() }),
  }));
  await page.route('**/api/write/v1/me/notifications/read-all', (r) => {
    for (const item of feed) item.read = true;
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, unreadCount: unread() }),
    });
  });
  await page.route('**/api/write/v1/me/notifications/*/read', (r) => {
    const id = r.request().url().split('/').at(-2);
    const item = feed.find((entry) => entry.id === id);
    if (item) item.read = true;
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, unreadCount: unread() }),
    });
  });
  await page.route('**/api/read/v1/me/support-requests**', (r) => {
    const isDetail = r.request().url().includes(TICKET_ID);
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
}

test('bell opens the notification panel (not orders), badge matches server unread', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });

  const bell = page.getByRole('button', { name: /消息通知/ });
  await expect(bell).toBeVisible({ timeout: 20000 });

  // Global white surface: main page pure white, rail light blue-grey,
  // topbar white (2026-12-14).
  const surfaces = await page.evaluate(() => {
    const bg = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    return { main: bg('.portal-v2-main'), sidebar: bg('.portal-v2-sidebar'), topbar: bg('.portal-v2-topbar') };
  });
  expect(surfaces.main).toBe('rgb(255, 255, 255)');
  expect(surfaces.topbar).toBe('rgb(255, 255, 255)');
  expect(surfaces.sidebar).toBe('rgb(243, 247, 253)');

  await bell.click();
  const panel = page.getByRole('dialog', { name: '消息通知' });
  await expect(panel).toBeVisible();
  // Drawer + translucent backdrop: drawer white/full-height/right edge,
  // backdrop rgba(25,40,65,0.10), underlying main scroll locked.
  await expect(page.locator('.portal-v2-notification-backdrop')).toBeVisible();
  const viewport = page.viewportSize();
  // Wait out the 200ms slide-in before measuring the settled drawer.
  await expect.poll(async () => {
    const box = await panel.boundingBox();
    return box ? Math.abs((box.x + box.width) - viewport!.width) : 999;
  }).toBeLessThan(2);
  const drawerBox = await panel.boundingBox();
  expect(drawerBox!.height).toBe(viewport!.height);
  const drawerStyles = await page.evaluate(() => ({
    drawerBg: getComputedStyle(document.querySelector('.portal-v2-notification-drawer')!).backgroundColor,
    backdropBg: getComputedStyle(document.querySelector('.portal-v2-notification-backdrop')!).backgroundColor,
    mainOverflow: getComputedStyle(document.querySelector('.portal-v2-main')!).overflowY,
  }));
  expect(drawerStyles.drawerBg).toBe('rgb(255, 255, 255)');
  expect(drawerStyles.backdropBg).toBe('rgba(25, 40, 65, 0.1)');
  expect(drawerStyles.mainOverflow).toBe('hidden');
  await page.screenshot({ path: test.info().outputPath('notification-drawer.png') });
  // Not the orders page: still on the dashboard hash, no orders heading.
  await expect(page).toHaveURL(/#portal=dashboard/);
  await expect(page.getByRole('heading', { name: '订单流水' })).toHaveCount(0);

  // Cognito-off build: no notification client. The drawer states
  // unavailable (never a fake empty feed), there is no badge, and
  // ESC closes and unlocks.
  const unavailable = panel.getByText('消息通知暂不可用。');
  if (await unavailable.count()) {
    await expect(unavailable).toBeVisible();
    await expect(bell.locator('[data-unread-badge]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(errors).toEqual([]);
    return;
  }

  // Cognito-on build: server feed. ESC closes and unlocks; reopen
  // for the rest of the flow.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await bell.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByText('客服已回复你的工单')).toBeVisible();
  await expect(panel.getByText('新版本 v0.2.12 已发布').first()).toBeVisible();
  // Version entries carry the blue pill download button; the visiting
  // device here is neither Windows nor Mac, so it falls back to the
  // official download area instead of guessing an installer.
  const pills = panel.getByRole('link', { name: /下载更新/ });
  await expect(pills).toHaveCount(2);
  await expect(pills.first()).toHaveAttribute('href', 'https://flinkvpn.com/install');

  const unreadItems = panel.locator('.portal-v2-notification-item.unread');
  const unreadCount = await unreadItems.count();
  expect(unreadCount).toBe(NOTIFICATIONS.length);
  const badge = bell.locator('[data-unread-badge]');
  await expect(badge).toHaveText(String(unreadCount));
  await expect(bell).toHaveAccessibleName(`消息通知，${unreadCount} 条未读`);

  // Mark-all-read (server write) clears the badge and unread styling.
  await panel.getByRole('button', { name: '全部已读' }).click();
  await expect(badge).toHaveCount(0);
  await expect(unreadItems).toHaveCount(0);

  // Clicking the support notification deep-links to the ticket detail.
  await panel.getByRole('button', { name: /客服已回复你的工单/ }).first().click();
  await expect(page.getByText('请提供客户端版本')).toBeVisible({ timeout: 20000 });
  expect(errors).toEqual([]);
});
