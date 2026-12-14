// Gift card public claim landing: a signed-out visitor opening a claim
// link (or QR) unboxes the gift first, then gets the dedicated
// sign-in/register dialog, and returns to the redeem panel with the
// code kept; redemption itself needs an explicit confirm step (zero
// redeem calls before it) and clears the code on success.
// All network is page.route mocks — no real card, no real account.
import { test, expect, type Page } from '@playwright/test';

// Open the gift box and skip the animation when it is still playing;
// on a slow runner it may already have settled (dialog/confirm up),
// in which case there is nothing to skip.
async function openGiftBox(page: Page) {
  // The panel can remount once when the session hydrates, resetting
  // the stage to idle; retry until the opened actions/confirm appear.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole('button', { name: '开启礼盒' }).click({ timeout: 15000 }).catch(() => {});
    await page.getByRole('button', { name: '跳过动画' })
      .click({ timeout: 4000 })
      .catch(() => {});
    const settled = await page.getByRole('button', { name: /登录领取|确认兑换/ })
      .first().isVisible().catch(() => false);
    if (settled) return;
    await page.waitForTimeout(1000);
  }
}

const CODE = 'C'.repeat(32);
const CLAIM_HASH = `#portal=redeem&code=${CODE}`;

test('signed-out claim link lands on the card face with sign-in/register paths', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto(`/${CLAIM_HASH}`, { waitUntil: 'load' });

  await expect(page.getByRole('button', { name: '开启礼盒' })).toBeVisible({ timeout: 15000 });
  // Unboxing first; sign-in/register actions live inside the stage.
  await openGiftBox(page);
  const stage = page.locator('.gift-experience');
  await expect(stage.getByRole('button', { name: '登录领取' })).toBeVisible({ timeout: 15000 });
  const register = stage.getByRole('link', { name: '注册新账号领取' });
  await expect(register).toBeVisible();
  expect(await register.getAttribute('href')).toContain(CLAIM_HASH);
  // The public face never echoes the code itself.
  expect(await page.locator('body').innerText()).not.toContain(CODE);
  expect(errors).toEqual([]);
});

test('register round-trip keeps the redeem intent and code', async ({ page }) => {
  await page.goto(`/${CLAIM_HASH}`, { waitUntil: 'load' });
  await openGiftBox(page);
  await page.locator('.gift-experience')
    .getByRole('link', { name: '注册新账号领取' }).click();

  await expect(page.getByText(/注册完成后将自动回到领取页，礼品卡码会保留/))
    .toBeVisible({ timeout: 15000 });
  expect(page.url()).toContain(CLAIM_HASH + '&opened=1');
  // The existing-account login link carries the same return hash, so
  // finishing registration (or switching to login) returns to claim.
  const loginLinks = page.locator(`a[href*="${CLAIM_HASH}"]`);
  expect(await loginLinks.count()).toBeGreaterThan(0);
  await loginLinks.last().click();
  // Already opened before registration: no repeat unbox, summary kept.
  await expect(page.getByText(/礼品卡码已保留/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: '开启礼盒' })).toHaveCount(0);
  expect(page.url()).toContain(CLAIM_HASH);
});

test('signed-in claim needs confirm, then success clears the code', async ({ page }) => {
  const now = new Date();
  const session = {
    sessionRef: 'portalctx_' + 'a'.repeat(64),
    transport: 'cookie',
    expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
    issuedAt: now.toISOString(),
    userRef: 'mock-user-0001',
    displayName: 'Mock User',
    authMethod: 'password',
    status: 'active',
  };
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
  await page.route('**/api/portal/giftcard/redeem', (r) => {
    redeemCalls += 1;
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        redemption: {
          redemptionRef: 'gcr_pw1',
          status: 'credited',
          kind: 'coins',
          title: '测试礼包',
          creditedAt: now.toISOString(),
          replayed: false,
          amountUnits: 500,
          usage: {
            issuedUnits: 500,
            availableUnits: 500,
            expiresAt: new Date(now.getTime() + 7 * 86400_000).toISOString(),
          },
        },
      }),
    });
  });

  await page.goto(`/${CLAIM_HASH}`, { waitUntil: 'load' });
  // Signed-in claim: unboxing first, then confirm. Nothing redeems
  // before the confirm button.
  await openGiftBox(page);
  expect(redeemCalls).toBe(0);
  await expect(page.getByText(/确认将这张礼品卡兑换到当前登录账号/)).toBeVisible({ timeout: 15000 });
  const input = page.getByLabel('礼品卡码');
  await expect(input).toHaveValue(CODE);
  // The code is stripped from the URL once the session exists.
  expect(page.url()).not.toContain(CODE);
  expect(redeemCalls).toBe(0);

  await page.getByRole('button', { name: '确认兑换' }).click();
  await expect(page.getByText(/500 Coins 已到账/).first()).toBeVisible({ timeout: 15000 });
  expect(redeemCalls).toBe(1);
  // Nova credit celebration: skip/continue dismisses without re-redeem.
  await page.getByRole('button', { name: '跳过动画' }).click({ timeout: 5000 }).catch(() => {});
  await page.getByRole('button', { name: '继续', exact: true }).click({ timeout: 15000 });
  expect(redeemCalls).toBe(1);
  await expect(input).toHaveValue('');
  expect(page.url()).not.toContain(CODE);

  // Arrival: jump to the overview, which announces the credit.
  await page.getByRole('button', { name: '查看概览' }).click();
  await expect(page.getByText('礼品卡已到账')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/500 Coins 已到账/)).toBeVisible();
});
