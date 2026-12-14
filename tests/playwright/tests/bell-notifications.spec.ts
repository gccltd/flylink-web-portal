// Bell notification center (2026-12-12): the topbar bell used to be an
// order-management shortcut, so clicking it landed on the orders table.
// It now opens a message notification panel aggregated from the support
// ticket list + paid orders + wallet credit entries. Synthetic session
// and payloads only (page.route) — no real account, no real backend.
//
// Like support-entry.spec.ts this seeds both session shapes: the CI
// build is Cognito-off (legacy session, no ticket client, legacy paid
// order + ledger credit), the production build is Cognito-on (ticket
// reply + ledger credit). Either way the badge must equal the unread
// items in the panel, and the bell must not navigate to orders.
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
const LEDGER_ENTRIES = [
  {
    entryRef: 'entry_credit_001',
    category: 'credit',
    coinType: 'paid_coins',
    amountUnits: 40,
    availableDeltaUnits: null,
    pendingDeltaUnits: null,
    heldDeltaUnits: null,
    totalDeltaUnits: 40,
    relatedOrderRef: null,
    occurredAt: '2026-12-10T21:30:00.000Z',
  },
];
const WALLET_SUMMARY = {
  wallet: {
    status: 'active',
    version: 1,
    balances: { paidCoins: 100, bonusCoins: 0, rewardCoins: 0 },
    spendableUnits: 100,
    heldUnits: 0,
    pendingUnits: 0,
  },
};
const LEGACY_PAID_ORDERS = [
  {
    accessRequestRef: 'access_request_001',
    accessRequestStatus: 'subscription_ready',
    amountMinor: 2000,
    channel: 'alipay',
    createdAt: '2026-12-09T13:00:00.000Z',
    currency: 'CNY',
    orderRef: 'pay_001',
    paidAt: '2026-12-09T13:01:00.000Z',
    planId: 'monthly_basic',
    planLabel: '基础月付',
    status: 'paid_access_delivered',
    safety: { noRawMerchantKey: true, noRawProviderPayload: true },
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
  await page.addInitScript(() => {
    localStorage.setItem('portal-cognito-email-v1', 'mock@example.com');
    localStorage.setItem('portal-cognito-refresh-v1', 'mock-refresh-token');
    localStorage.removeItem('portal-notification-seen-v1');
  });
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: LEGACY_PAID_ORDERS } }) }));
  // Wallet summary + ledger, legacy paths and Cognito BFF paths.
  for (const pattern of ['**/api/portal/coins/wallet', '**/api/read/v1/me/wallet']) {
    await page.route(pattern, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WALLET_SUMMARY) }));
  }
  for (const pattern of ['**/api/portal/coins/wallet/ledger?*', '**/api/read/v1/me/wallet/ledger?*', '**/api/read/v1/me/wallet/ledger']) {
    await page.route(pattern, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: LEDGER_ENTRIES, nextCursor: null }) }));
  }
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

test('bell opens the notification panel (not orders), badge matches unread, item deep-links', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);
  await page.goto('/#portal=dashboard', { waitUntil: 'load' });

  const bell = page.getByRole('button', { name: /消息通知/ });
  await expect(bell).toBeVisible({ timeout: 20000 });
  // Wait for the aggregated sources (ticket list / ledger) to land so
  // the badge reflects the mocked data before asserting on it.
  await expect(bell).toHaveAccessibleName(/条未读/, { timeout: 20000 });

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
  // ESC closes and unlocks; reopen for the rest of the flow.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await bell.click();
  await expect(panel).toBeVisible();
  // Not the orders page: still on the dashboard hash, no orders heading.
  await expect(page).toHaveURL(/#portal=dashboard/);
  await expect(page.getByRole('heading', { name: '订单流水' })).toHaveCount(0);

  const unreadItems = panel.locator('.portal-v2-notification-item.unread');
  const unreadCount = await unreadItems.count();
  expect(unreadCount).toBeGreaterThan(0);
  const badge = bell.locator('[data-unread-badge]');
  await expect(badge).toHaveText(String(unreadCount));
  await expect(bell).toHaveAccessibleName(`消息通知，${unreadCount} 条未读`);
  // A real aggregated event is shown (support reply and/or order credit).
  await expect(panel.getByText(/客服已回复你的工单|订单到账/).first()).toBeVisible();

  // Mark-all-read clears the badge and the unread styling.
  await panel.getByRole('button', { name: '全部已读' }).click();
  await expect(badge).toHaveCount(0);
  await expect(unreadItems).toHaveCount(0);

  // Clicking a notification deep-links: support item -> ticket detail,
  // order item -> orders view (its original entry stays reachable).
  const supportItem = panel.getByRole('button', { name: /客服已回复你的工单/ });
  if (await supportItem.count()) {
    await supportItem.first().click();
    await expect(page).toHaveURL(/#portal=support/);
    await expect(page.getByText('请提供客户端版本')).toBeVisible({ timeout: 20000 });
  } else {
    await panel.getByRole('button', { name: /订单到账/ }).first().click();
    await expect(page).toHaveURL(/#portal=orders/);
  }
  expect(errors).toEqual([]);
});
