// Gift card batch themes (2026-12-13): preview snapshot themes the
// confirm step, redeem snapshot drives the card face + unboxing
// animation (skippable, reduced-motion safe). All network is
// page.route mocks — no real card, no real account, no fake success
// presented as production: screenshots are labelled mock evidence.
import { test, expect, type Page } from '@playwright/test';

const CODE = 'T'.repeat(32);
const SHOT_DIR = 'tests/playwright/screenshots';

const THEMES = [
  { themeId: 'tech-future', packagingId: 'tech-hologram' },
  { themeId: 'cute-flink', packagingId: 'cute-robot' },
  { themeId: 'black-gold', packagingId: 'blackgold-box' },
] as const;

async function mockSession(page: Page, theme: (typeof THEMES)[number]) {
  const now = new Date();
  const session = {
    sessionRef: 'portalctx_' + 'c'.repeat(64),
    transport: 'cookie',
    expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
    issuedAt: now.toISOString(),
    userRef: 'mock-user-theme',
    displayName: 'Mock User',
    authMethod: 'password',
    status: 'active',
  };
  const snapshot = { ...theme, themeVersion: 'v1' };
  let redeemCalls = 0;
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
  await page.route('**/api/write/v1/giftcard/preview', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ preview: {
      kind: 'coins', audience: 'all', title: '主题礼包',
      claimEndAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      amountUnits: 500, expiryDays: 7, snapshot,
    } }),
  }));
  await page.route('**/api/portal/giftcard/redeem', (r) => {
    redeemCalls += 1;
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        redemption: {
          redemptionRef: 'gcr_pw_theme',
          status: 'credited',
          kind: 'coins',
          title: '主题礼包',
          creditedAt: now.toISOString(),
          replayed: false,
          amountUnits: 500,
          usage: {
            issuedUnits: 500,
            availableUnits: 500,
            expiresAt: new Date(now.getTime() + 7 * 86400_000).toISOString(),
          },
          snapshot,
        },
      }),
    });
  });
  return { redeemCalls: () => redeemCalls };
}

for (const theme of THEMES) {
  test(`theme ${theme.themeId}: preview + redeem card face, unboxing skip, screenshot`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop screenshots only');
    test.setTimeout(180_000);
    const net = await mockSession(page, theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#portal=redeem', { waitUntil: 'load' });
    // Mall is the default tab now; redemption lives on its own tab.
    await page.getByRole('tab', { name: '礼品卡兑换' }).click();

    const card = page.locator('.portal-giftcard-theme-card');
    await expect(card).toBeVisible({ timeout: 15000 });
    // No snapshot yet: default tech-future face, generic copy, no baked amount.
    await expect(card).toHaveAttribute('data-theme', 'tech-future');
    expect(await page.locator('body').innerText()).not.toContain('50GB');

    await page.getByLabel('礼品卡码').fill(CODE);
    await page.getByRole('button', { name: '立即兑换' }).click();
    await expect(page.getByText(/确认将这张礼品卡兑换到当前登录账号/)).toBeVisible();
    expect(net.redeemCalls()).toBe(0);
    // Preview snapshot themes the confirm step before any spend.
    await expect(card).toHaveAttribute('data-theme', theme.themeId);
    await expect(card).toHaveAttribute('data-packaging', theme.packagingId);
    await expect(card).toHaveAttribute('data-theme-version', 'v1');

    await page.getByRole('button', { name: '确认兑换' }).click();
    // Fresh credit plays the Nova claim-success celebration.
    const stage = page.locator('.gift-experience');
    await expect(stage).toBeVisible({ timeout: 15000 });
    await expect(stage).toHaveAttribute('data-theme', theme.themeId);
    await page.getByRole('button', { name: '跳过动画' }).click({ timeout: 5000 }).catch(() => {});
    await page.getByRole('button', { name: '继续', exact: true }).click({ timeout: 20000 });
    await expect(page.getByText(/500 Coins 已到账/).first()).toBeVisible({ timeout: 15000 });
    expect(net.redeemCalls()).toBe(1);
    await expect(card).toHaveAttribute('data-theme', theme.themeId);
    await expect(card.getByText('500 Coins')).toBeVisible();
    expect(await page.locator('body').innerText()).not.toContain('50GB');

    await page.screenshot({ path: `${SHOT_DIR}/giftcard-theme-${theme.themeId}-1440.png` });
  });
}

test('unknown theme snapshot falls back to tech-future without error', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop only');
  test.setTimeout(180_000);
  await mockSession(page, { themeId: 'neon-2099', packagingId: 'mystery-box' } as never);
  await page.goto('/#portal=redeem', { waitUntil: 'load' });
    // Mall is the default tab now; redemption lives on its own tab.
    await page.getByRole('tab', { name: '礼品卡兑换' }).click();
  const card = page.locator('.portal-giftcard-theme-card');
  await expect(card).toBeVisible({ timeout: 15000 });
  // The panel remounts once when the session hydrates; refill until
  // the submit button enables instead of clicking a disabled button.
  const submit = page.getByRole('button', { name: '立即兑换' });
  await expect.poll(async () => {
    await page.getByLabel('礼品卡码').fill(CODE).catch(() => {});
    return submit.isEnabled().catch(() => false);
  }, { timeout: 30000, intervals: [500, 1000, 2000] }).toBe(true);
  await submit.click();
  await page.getByRole('button', { name: '确认兑换' }).click();
  await page.getByRole('button', { name: '跳过动画' }).click({ timeout: 5000 }).catch(() => {});
  await page.getByRole('button', { name: '继续', exact: true }).click({ timeout: 20000 });
  await expect(page.getByText(/500 Coins 已到账/).first()).toBeVisible({ timeout: 15000 });
  await expect(card).toHaveAttribute('data-theme', 'tech-future');
});
