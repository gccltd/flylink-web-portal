// Gift Experience P1+P2 (2026-12-13): Nova React component driven by
// the batch theme snapshot. Signed-out claim landing + mocked
// unauthenticated preview (page.route only — no real card/account).
// Per theme: snapshot maps to the Nova presentation theme, engine
// prewarms in idle time, opening completes with bloom stats, sound
// defaults muted and toggles, replay restarts, screenshots captured.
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

async function mockPreview(page: Page, theme: (typeof THEMES)[number]) {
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
        snapshot: { themeId: theme.themeId, themeVersion: 'v1', packagingId: theme.packagingId },
      },
    }),
  }));
}

for (const theme of THEMES) {
  test(`gift experience ${theme.nova}: snapshot theme, prewarm, open, replay, screenshot`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop screenshots only');
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    await mockPreview(page, theme);
    await page.setViewportSize({ width: 880, height: 550 });
    await page.goto(`/#portal=redeem&code=${CODE}`, { waitUntil: 'load' });

    const stage = page.locator('.gift-experience');
    await expect(stage).toBeVisible({ timeout: 15000 });
    // Batch snapshot drives the presentation theme (P2 mapping).
    await expect(stage).toHaveAttribute('data-theme', theme.themeId, { timeout: 15000 });
    await expect(stage).toHaveAttribute('data-packaging', theme.packagingId);
    await expect(stage).toHaveAttribute('data-nova-theme', theme.nova);
    await expect(stage).toHaveAttribute('data-mode', 'preview');
    await expect(stage).toHaveAttribute('data-sound', 'off');
    // No center placeholder icon / face-text overlay (Yi 2026-12-15):
    // the dynamic face value lives on the GL card only, never as DOM
    // text covering the stage, and never baked art.
    await expect(page.locator('.portal-giftcard-unbox__sr-face')).toHaveCount(0);
    await expect(page.locator('.portal-giftcard-unbox__placeholder')).toHaveCount(0);
    expect(await page.locator('body').innerText()).not.toContain('50GB');

    // Engine prewarms in idle time; headless runs software WebGL2
    // (swiftshader), so the real GL path must engage — no fallback.
    await expect(stage).toHaveAttribute('data-engine-ready', 'true', { timeout: 20000 });
    expect(await stage.getAttribute('data-fallback')).toBeNull();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOT_DIR}/gift-experience-${theme.nova}-idle.png` });

    // Sound defaults muted; enabling is a user gesture (headless is
    // launched --mute-audio by the Playwright config).
    const sound = page.getByRole('button', { name: '音效' });
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'true', { timeout: 5000 });
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'false');

    // No capsule/skip buttons: tap the gift box itself (stage center).
    await expect(page.getByText('点击礼盒开启')).toBeVisible();
    await expect(page.getByRole('button', { name: '跳过动画' })).toHaveCount(0);
    const box = await stage.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height * 0.47);
    await expect(stage).toHaveAttribute('data-phase', 'opening');
    // Let it settle naturally — sign-in actions live inside the stage
    // (no occluding dialog, including in native fullscreen).
    await expect(stage).toHaveAttribute('data-phase', 'opened', { timeout: 20000 });
    await expect(stage.getByRole('button', { name: '登录领取' })).toBeVisible({ timeout: 15000 });
    // Bloom pass ran (GL path) — stats are stamped on completion.
    await expect(stage).toHaveAttribute('data-unbox-bloom', 'true');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOT_DIR}/gift-experience-${theme.nova}-opened.png` });

    // No replay/back dock buttons after opening.
    await expect(page.getByRole('button', { name: '重新播放' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '返回' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '继续领取' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
