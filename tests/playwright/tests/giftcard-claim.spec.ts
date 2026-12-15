// Gift card public claim landing: a signed-out visitor opening a claim
// link (or QR) lands straight on the card summary with sign-in/register
// actions — no pre-login unbox animation (Yi 2026-12-15) — and returns
// to the redeem panel with the code kept; redemption itself needs an
// explicit confirm step (zero redeem calls before it), clears the code
// on success, and only then plays the credit celebration.
// All network is page.route mocks — no real card, no real account.
import { test, expect } from '@playwright/test';

const CODE = 'C'.repeat(32);
const CLAIM_HASH = `#portal=redeem&code=${CODE}`;

test('signed-out claim link lands on the summary with sign-in/register paths, no unbox', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto(`/${CLAIM_HASH}`, { waitUntil: 'load' });

  await expect(page.getByText(/礼品卡码已保留/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('点击礼盒开启')).toHaveCount(0);
  await expect(page.locator('.gift-experience')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '登录领取' })).toBeVisible();
  const register = page.getByRole('link', { name: '注册新账号领取' });
  await expect(register).toBeVisible();
  expect(await register.getAttribute('href')).toContain(CLAIM_HASH);
  expect(await register.getAttribute('href')).not.toContain('opened=1');
  // The public face never echoes the code itself outside the href.
  expect(await page.locator('body').innerText()).not.toContain(CODE);
  expect(errors).toEqual([]);
});

test('register round-trip keeps the redeem intent and code', async ({ page }) => {
  await page.goto(`/${CLAIM_HASH}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: '注册新账号领取' }).click();

  await expect(page.getByText(/注册完成后将自动回到领取页，礼品卡码会保留/))
    .toBeVisible({ timeout: 15000 });
  expect(page.url()).toContain(CLAIM_HASH);
  expect(page.url()).not.toContain('opened=1');
  const loginLinks = page.locator(`a[href*="${CLAIM_HASH}"]`);
  expect(await loginLinks.count()).toBeGreaterThan(0);
  await loginLinks.last().click();
  await expect(page.getByText(/礼品卡码已保留/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('点击礼盒开启')).toHaveCount(0);
  await expect(page.locator('.gift-experience')).toHaveCount(0);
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
  // Signed-in claim: straight to confirm, no unbox stage. Nothing
  // redeems before the confirm button.
  await expect(page.locator('.gift-experience')).toHaveCount(0);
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
  // Nova credit celebration (the only claim animation): closing it
  // does not re-redeem.
  await page.getByRole('button', { name: '关闭', exact: true }).click({ timeout: 15000 });
  expect(redeemCalls).toBe(1);
  await expect(input).toHaveValue('');
  expect(page.url()).not.toContain(CODE);

  // Arrival: jump to the overview, which announces the credit.
  await page.getByRole('button', { name: '查看概览' }).click();
  await expect(page.getByText('礼品卡已到账')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/500 Coins 已到账/)).toBeVisible();
});
