// Wallet account overview (2026-12-12): left 68% / right 32% split,
// server recharge tiers in three columns, one capsule recharge button
// with no payment-provider branding, recent-bill type filter, wallet
// rules + FAQ rail. Synthetic session + synthetic payloads only
// (page.route) — no real account, no real backend, no payments.
// Screenshots land in tests/playwright/screenshots/wallet-overview/.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(__dirname, '..', 'screenshots', 'wallet-overview');
const now = new Date();
const SESSION = {
  sessionRef: 'portalctx_' + 'b'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-user-0002',
  displayName: 'Mock User',
  authMethod: 'password',
  status: 'active',
};

const OFFERS = [10, 30, 50, 100, 200, 300].map((units) => ({
  offerRef: `coins_${units}`,
  quoteVersion: 1,
  paidCoinUnits: units,
  amountMinor: units * 100,
  currency: 'CNY',
  currencyExponent: 2,
  paymentMethods: ['alipay'],
}));

const WALLET_SUMMARY = {
  wallet: {
    status: 'active',
    version: 3,
    balances: { paidCoins: 330, bonusCoins: 70, rewardCoins: 30 },
    spendableUnits: 430,
    heldUnits: 20,
    pendingUnits: 12,
  },
};

function ledgerEntry(
  entryRef: string,
  category: string,
  coinType: string,
  delta: number,
  occurredAt: string,
) {
  const credit = category === 'credit';
  return {
    entryRef,
    category,
    coinType,
    amountUnits: Math.abs(delta),
    availableDeltaUnits: credit ? null : category === 'held_to_consumed' ? 0 : delta,
    pendingDeltaUnits: credit ? null : 0,
    heldDeltaUnits: credit ? null : category === 'available_to_held' ? -delta : delta,
    totalDeltaUnits: category === 'available_to_held' ? 0 : delta,
    relatedOrderRef: null,
    occurredAt,
  };
}

const LEDGER_ENTRIES = [
  ledgerEntry('entry_credit_010', 'credit', 'bonus_coins', 10, '2026-12-11T05:54:00.000Z'),
  ledgerEntry('entry_credit_011', 'credit', 'paid_coins', 10, '2026-12-10T05:32:00.000Z'),
  ledgerEntry('entry_credit_300', 'credit', 'paid_coins', 300, '2026-12-10T05:31:00.000Z'),
  ledgerEntry('entry_consumed_020', 'held_to_consumed', 'paid_coins', -20, '2026-12-09T18:50:00.000Z'),
  ledgerEntry('entry_held_020', 'available_to_held', 'paid_coins', -20, '2026-12-09T18:49:00.000Z'),
];

type Counts = { summary: number; ledger: number; offers: number };

async function installWalletMocks(page: import('@playwright/test').Page): Promise<Counts> {
  const counts: Counts = { summary: 0, ledger: 0, offers: 0 };
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  await page.route('**/api/portal/coins/recharge/offers', (r) => {
    counts.offers += 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: OFFERS }) });
  });
  await page.route('**/api/portal/coins/recharge/orders', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ recharges: [] }) }));
  await page.route('**/api/portal/commerce/orders?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ orders: [], nextCursor: null }) }));
  await page.route('**/api/portal/coins/wallet', (r) => {
    counts.summary += 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WALLET_SUMMARY) });
  });
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => {
    counts.ledger += 1;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: LEDGER_ENTRIES, nextCursor: null }) });
  });
  return counts;
}

async function openWallet(page: import('@playwright/test').Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  const counts = await installWalletMocks(page);
  await page.goto('/#portal=wallet', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '钱包余额' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: '立即充值' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('430', { exact: true }).first()).toBeVisible();
  return { counts, errors };
}

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, `document horizontal overflow at ${overflow.innerWidth}px`)
    .toBeLessThanOrEqual(overflow.innerWidth + 1);
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.describe('wallet account overview: desktop', () => {
  test('68/32 split, four buckets, three-column tiers, capsule, filter, FAQ, request dedup', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    await page.setViewportSize({ width: 1440, height: 900 });
    const { counts, errors } = await openWallet(page);

    // Parallel first load, each read exactly once.
    expect(counts, 'first-load request counts').toEqual({ summary: 1, ledger: 1, offers: 1 });

    const wallet = page.getByRole('region', { name: 'Coins 钱包' });
    await expect(wallet.getByText('账户正常')).toBeVisible();
    await expect(wallet).not.toContainText('支付宝');
    await expect(wallet.locator('img[src*="alipay"]')).toHaveCount(0);

    // 68/32 split with a thin divider, no large cards.
    const split = await page.evaluate(() => {
      const main = document.querySelector('.portal-wallet-overview__main') as HTMLElement;
      const rail = document.querySelector('.portal-wallet-overview__rail') as HTMLElement;
      const balance = document.querySelector('.portal-wallet-balance-card') as HTMLElement;
      return {
        mainWidth: main.getBoundingClientRect().width,
        railWidth: rail.getBoundingClientRect().width,
        railBorderLeft: getComputedStyle(rail).borderLeftWidth,
        balanceBorder: getComputedStyle(balance).borderTopWidth,
        balanceRadius: getComputedStyle(balance).borderTopLeftRadius,
      };
    });
    const ratio = split.mainWidth / (split.mainWidth + split.railWidth);
    expect(ratio, `left column ratio ${ratio}`).toBeGreaterThan(0.67);
    expect(ratio, `left column ratio ${ratio}`).toBeLessThan(0.69);
    expect(split.railBorderLeft).toBe('1px');
    expect(split.balanceBorder).toBe('0px');
    expect(split.balanceRadius).toBe('0px');

    // Four buckets in one row.
    const buckets = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.portal-wallet-balance-grid > div')];
      return cells.map((cell) => ({
        text: cell.textContent,
        x: Math.round(cell.getBoundingClientRect().x),
        y: Math.round(cell.getBoundingClientRect().y),
      }));
    });
    expect(buckets).toHaveLength(4);
    expect(new Set(buckets.map((b) => b.y)).size).toBe(1);
    expect(buckets.map((b) => b.text)).toEqual([
      '330已购可用', '70赠送可用', '30奖励可用', '20订单预留',
    ]);

    // Composition bar shares: 330/70/30 of the 430 spendable balance.
    const segments = await page.evaluate(() =>
      [...document.querySelectorAll('.portal-wallet-composition__segment')].map((el) =>
        Math.round(parseFloat((el as HTMLElement).style.width) * 10) / 10));
    expect(segments).toEqual([76.7, 16.3, 7]);

    // Server tiers: three columns, two rows, selected blue frame + check.
    const tiers = page.getByRole('radio');
    await expect(tiers).toHaveCount(6);
    const tierBoxes = await page.evaluate(() =>
      [...document.querySelectorAll('.portal-recharge-offer-option')].map((el) => ({
        x: Math.round(el.getBoundingClientRect().x),
        y: Math.round(el.getBoundingClientRect().y),
      })),
    );
    expect(new Set(tierBoxes.map((b) => b.x)).size).toBe(3);
    expect(new Set(tierBoxes.map((b) => b.y)).size).toBe(2);
    await tiers.nth(2).click();
    await expect(tiers.nth(2)).toHaveAttribute('aria-checked', 'true');
    await page.waitForTimeout(250); // border-colour transition settles
    const selectedStyle = await tiers.nth(2).evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        borderColor: cs.borderTopColor,
        check: Boolean(el.querySelector('.portal-recharge-offer-option__check')),
      };
    });
    expect(selectedStyle.check).toBe(true);
    expect(selectedStyle.borderColor).toBe('rgb(21, 92, 255)');

    // Settlement row follows the selected tier (50 Coins / ¥50.00).
    const checkout = page.locator('.portal-wallet-recharge__checkout');
    await expect(checkout).toContainText('应付金额');
    await expect(checkout).toContainText('¥50.00');
    await expect(checkout).toContainText('预计到账');
    await expect(checkout).toContainText('50 Coins');

    // One capsule button, no provider icon or text inside.
    const submit = page.getByRole('button', { name: '立即充值' });
    const capsule = await submit.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { radius: cs.borderTopLeftRadius, height: el.getBoundingClientRect().height, imgs: el.querySelectorAll('img').length };
    });
    expect(capsule.radius).toBe('999px');
    expect(capsule.height).toBeGreaterThanOrEqual(44);
    expect(capsule.imgs).toBe(0);

    // Recent bills: signed deltas green/red, type filter is local.
    const table = page.getByRole('table', { name: '近期 Coins 钱包流水' });
    await expect(table.locator('tbody tr')).toHaveCount(5);
    const deltaColors = await table.evaluate((el) => {
      const pos = el.querySelector('.portal-wallet-ledger-delta--positive') as HTMLElement;
      const neg = el.querySelector('.portal-wallet-ledger-delta--negative') as HTMLElement;
      return { pos: getComputedStyle(pos).color, neg: getComputedStyle(neg).color };
    });
    expect(deltaColors.pos).toBe('rgb(22, 163, 74)');
    expect(deltaColors.neg).toBe('rgb(239, 68, 68)');
    // Custom dropdown (no native select): open, pick by option role.
    await expect(page.locator('.portal-wallet-overview select')).toHaveCount(0);
    const pickFilter = async (label: string) => {
      await page.getByRole('button', { name: /账单类型/ }).click();
      await page.getByRole('option', { name: label }).click();
    };
    await pickFilter('Coins 入账');
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await expect(table.getByText('消费完成')).toHaveCount(0);
    await pickFilter('订单预留');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(table.getByText('订单预留')).toBeVisible();
    await pickFilter('全部类型');
    await expect(table.locator('tbody tr')).toHaveCount(5);

    // FAQ folds locally; support summon is present.
    const faq = page.getByRole('button', { name: /充值后多久到账？/ });
    await faq.click();
    await expect(faq).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/实际支付结果及 Coins 到账状态以系统为准/)).toBeVisible();
    // Support summon delegates to navigatePortalView('support'): the
    // Cognito build opens the AI support drawer beside the wallet,
    // the legacy build navigates to the standalone support view.
    await page.getByRole('button', { name: '联系支持中心' }).click();
    const supportDialog = page.getByRole('dialog', { name: 'AI 智能客服' });
    const legacySupport = page.getByRole('heading', { name: '支持中心' });
    await Promise.race([
      supportDialog.waitFor({ state: 'visible', timeout: 20000 }),
      legacySupport.waitFor({ state: 'visible', timeout: 20000 }),
    ]);
    if (await supportDialog.isVisible().catch(() => false)) {
      await expect(page.getByRole('heading', { name: '钱包余额' })).toBeVisible();
      await page.getByRole('button', { name: '关闭智能客服' }).first().click();
      await expect(supportDialog).toBeHidden();
    }

    // Tier switch + filter + FAQ issued no further wallet requests.
    expect(counts, 'request counts after local interactions')
      .toEqual({ summary: 1, ledger: 1, offers: 1 });
    expect(errors).toEqual([]);
  });

  test('screenshots across desktop widths and zoom', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(testInfo.project.name !== 'desktop', 'desktop sizes only');
    const { errors } = await openWallet(page);
    for (const c of [
      { w: 1920, h: 1080, name: '1920' },
      { w: 1600, h: 900, name: '1600' },
      { w: 1440, h: 900, name: '1440' },
      { w: 1366, h: 768, name: '1366' },
      { w: 1280, h: 800, name: '1280' },
      // Browser zoom 80% at 1440x900 = 1800x1125 CSS px.
      { w: 1800, h: 1125, name: '1440-zoom80' },
      { w: 1024, h: 768, name: '1024' },
    ]) {
      await page.setViewportSize({ width: c.w, height: c.h });
      await page.waitForTimeout(350);
      await assertNoHorizontalOverflow(page);
      if (c.w >= 1280) {
        const ratio = await page.evaluate(() => {
          const main = document.querySelector('.portal-wallet-overview__main') as HTMLElement;
          const rail = document.querySelector('.portal-wallet-overview__rail') as HTMLElement;
          const m = main.getBoundingClientRect().width;
          return m / (m + rail.getBoundingClientRect().width);
        });
        expect(ratio, `left ratio at ${c.w}`).toBeGreaterThan(0.67);
        expect(ratio, `left ratio at ${c.w}`).toBeLessThan(0.69);
      }
      await page.screenshot({ path: path.join(SHOTS, `wallet-overview-${c.name}.png`) });
    }
    expect(errors).toEqual([]);
  });
});

test.describe('wallet account overview: mobile', () => {
  test('390px stacks the rail without horizontal overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile size only');
    const { errors } = await openWallet(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(350);
    await assertNoHorizontalOverflow(page);
    const stacked = await page.evaluate(() => {
      const main = document.querySelector('.portal-wallet-overview__main') as HTMLElement;
      const rail = document.querySelector('.portal-wallet-overview__rail') as HTMLElement;
      return rail.getBoundingClientRect().y > main.getBoundingClientRect().y;
    });
    expect(stacked).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, 'wallet-overview-390.png'), fullPage: true });
    expect(errors).toEqual([]);
  });
});
