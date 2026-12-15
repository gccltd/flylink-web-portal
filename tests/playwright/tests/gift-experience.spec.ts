// Gift Experience Nova engine, driven through the post-credit
// celebration — the only animation left in the claim flow since Yi
// removed the pre-login unbox (2026-12-15). Signed-in claim with
// mocked preview/redeem (page.route only — no real card/account).
// Per theme: snapshot maps to the Nova presentation theme, the
// celebration auto-plays to settle with bloom stats, sound defaults
// muted and toggles, screenshots captured, close dismisses.
import { test, expect, type Page } from '@playwright/test';

// Headless Chromium has no WebGL2 without software GL; enable
// swiftshader for this spec only so the real bloom/starfield engine
// is under test (other gift specs keep the fast fallback path).
// --mute-audio stays on, per the headless-Chrome rule.
test.use({
  launchOptions: {
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--mute-audio', '--enable-unsafe-swiftshader'],
  },
});

const CODE = 'G'.repeat(32);
const SHOT_DIR = 'tests/playwright/screenshots';

const THEMES = [
  { themeId: 'tech-future', packagingId: 'tech-hologram', nova: 'tech' },
  { themeId: 'cute-flink', packagingId: 'cute-robot', nova: 'pink' },
  { themeId: 'black-gold', packagingId: 'blackgold-box', nova: 'gold' },
] as const;

async function mockClaim(page: Page, theme: (typeof THEMES)[number]) {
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
  const snapshot = { themeId: theme.themeId, themeVersion: 'v1', packagingId: theme.packagingId };
  await page.route('**/api/write/v1/giftcard/preview', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      preview: {
        kind: 'coins',
        audience: 'all',
        title: '主题礼包',
        claimEndAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
        amountUnits: 500,
        expiryDays: 7,
        snapshot,
      },
    }),
  }));
  await page.route('**/api/portal/giftcard/redeem', (r) => r.fulfill({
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
        snapshot,
        usage: {
          issuedUnits: 500,
          availableUnits: 500,
          expiresAt: new Date(now.getTime() + 7 * 86400_000).toISOString(),
        },
      },
    }),
  }));
}

for (const theme of THEMES) {
  test(`gift celebration ${theme.nova}: snapshot theme, auto-play, screenshot`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop screenshots only');
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    await mockClaim(page, theme);
    await page.setViewportSize({ width: 880, height: 550 });
    await page.goto(`/#portal=redeem&code=${CODE}`, { waitUntil: 'load' });

    // No pre-redemption unbox: straight to confirm.
    await expect(page.getByText(/确认将这张礼品卡兑换到当前登录账号/)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.gift-experience')).toHaveCount(0);
    await expect(page.getByText('点击礼盒开启')).toHaveCount(0);
    await page.getByRole('button', { name: '确认兑换' }).click();

    const stage = page.locator('.gift-experience');
    await expect(stage).toBeVisible({ timeout: 15000 });
    await expect(stage).toHaveAttribute('data-theme', theme.themeId, { timeout: 15000 });
    await expect(stage).toHaveAttribute('data-packaging', theme.packagingId);
    await expect(stage).toHaveAttribute('data-nova-theme', theme.nova);
    await expect(stage).toHaveAttribute('data-mode', 'claim-success');
    await expect(stage).toHaveAttribute('data-sound', 'off');
    await expect(page.locator('.portal-giftcard-unbox__sr-face')).toHaveCount(0);
    await expect(page.locator('.portal-giftcard-unbox__placeholder')).toHaveCount(0);

    await expect(stage).toHaveAttribute('data-engine-ready', 'true', { timeout: 20000 });
    expect(await stage.getAttribute('data-fallback')).toBeNull();

    const sound = page.getByRole('button', { name: '音效' });
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'true', { timeout: 5000 });
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'false');

    await expect(page.getByRole('button', { name: '跳过动画' })).toHaveCount(0);
    await expect(stage).toHaveAttribute('data-phase', 'opened', { timeout: 20000 });
    await expect(stage).toHaveAttribute('data-unbox-bloom', 'true');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOT_DIR}/gift-experience-${theme.nova}-opened.png` });
    await expect(page.getByRole('button', { name: '重新播放' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '返回' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '继续领取' })).toHaveCount(0);

    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.locator('.gift-experience')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
