// Light navigation theme (Yi, 2026-12-12): one shared light sidebar +
// topbar on every view. Pins computed colours (nav #F3F7FC, selected
// #E5F0FF / brand #1677FF, white topbar), rail width, brand/topbar
// height alignment, six-view navigation with selected state, the
// account dropdown, bell, help, reload persistence, and the mobile
// bottom bar. Synthetic session mocks only — no real account/backend.
import { test, expect } from '@playwright/test';

const now = new Date();
const SESSION = {
  sessionRef: 'portalctx_' + 'a'.repeat(64),
  transport: 'cookie',
  expiresAt: new Date(now.getTime() + 3600_000).toISOString(),
  issuedAt: now.toISOString(),
  userRef: 'mock-user-0001',
  displayName: 'mock.user@example.com',
  authMethod: 'password',
  status: 'active',
};

async function installSessionMocks(page: import('@playwright/test').Page) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
}

// Support left the nav (2026-12-12): six entries; the floating robot
// button opens the AI support drawer / legacy support view instead.
const VIEWS = ['dashboard', 'marketplace', 'wallet', 'redeem', 'referrals', 'start'] as const;
// #F3F7FC, #E5F0FF, #1677FF, #FFFFFF, #EDF4FC as rgb()
const NAV_BG = 'rgb(243, 247, 252)';
const SELECTED_BG = 'rgb(229, 240, 255)';
const BRAND = 'rgb(22, 119, 255)';
const WHITE = 'rgb(255, 255, 255)';
const HOVER_BG = 'rgb(237, 244, 252)';
const DEEP_NAVY = 'rgb(20, 43, 70)';

async function shellStyles(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const cs = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: s.backgroundColor, bgImage: s.backgroundImage, color: s.color, width: r.width, height: r.height, top: r.top, boxShadow: s.boxShadow };
    };
    return {
      sidebar: cs('.portal-v2-sidebar'),
      brand: cs('.portal-sidebar-brand'),
      topbar: cs('.portal-v2-topbar'),
      active: cs('.portal-use-nav-item.active'),
      activeIcon: cs('.portal-use-nav-item.active svg'),
      inactive: cs('.portal-use-nav-item:not(.active)'),
      groupLabel: cs('.portal-nav-group-label'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

test('desktop: light rail/topbar, six views, dropdown, bell, ask-ai, reload', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop rail; mobile covered below');
  await page.setViewportSize({ width: 1440, height: 900 });
  await installSessionMocks(page);
  await page.goto('/web/#portal=dashboard', { waitUntil: 'load' });
  await page.waitForSelector('.portal-use-nav-item[data-portal-view="dashboard"].active', { timeout: 20000 });
  await page.waitForTimeout(500);

  const s = await shellStyles(page);
  expect(s.sidebar?.bg).toBe(NAV_BG);
  expect(s.sidebar?.bg).not.toBe(DEEP_NAVY);
  expect(s.sidebar?.bgImage).toBe('none');
  expect(s.sidebar?.width).toBeGreaterThanOrEqual(228);
  expect(s.sidebar?.width).toBeLessThanOrEqual(248);
  expect(s.topbar?.bg).toBe(WHITE);
  expect(s.topbar?.height).toBeGreaterThanOrEqual(64);
  expect(s.topbar?.height).toBeLessThanOrEqual(68);
  // Brand row and topbar share the same height and top edge.
  expect(Math.abs((s.brand?.height ?? 0) - (s.topbar?.height ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((s.brand?.top ?? 0) - (s.topbar?.top ?? 0))).toBeLessThanOrEqual(1);
  expect(s.active?.bg).toBe(SELECTED_BG);
  expect(s.active?.bgImage).toBe('none');
  expect(s.active?.color).toBe(BRAND);
  expect(s.activeIcon?.color).toBe(BRAND);
  expect(s.active?.boxShadow).toContain(BRAND);
  expect(s.overflowX).toBeLessThanOrEqual(0);
  // No scene-gradient pseudo layer over the white topbar.
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.portal-v2-topbar')!, '::before').content)).toBe('none');

  // Hover is the light hover token, with no movement.
  const wallet = page.locator('.portal-use-nav-item[data-portal-view="wallet"]');
  const before = await wallet.boundingBox();
  await wallet.hover();
  await page.waitForTimeout(300);
  const hoverBg = await wallet.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(hoverBg).toBe(HOVER_BG);
  const after = await wallet.boundingBox();
  expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);

  // Every menu entry navigates and becomes the selected item.
  for (const view of VIEWS) {
    await page.locator(`.portal-use-nav-item[data-portal-view="${view}"]`).click();
    await page.waitForSelector(`.portal-use-nav-item[data-portal-view="${view}"].active`, { timeout: 10000 });
    await expect(page.locator('.portal-use-nav-item.active')).toHaveCount(1);
    await page.waitForTimeout(300); // let the 120ms colour transition settle
    const st = await shellStyles(page);
    expect(st.sidebar?.bg, `${view} sidebar`).toBe(NAV_BG);
    expect(st.active?.bg, `${view} selected`).toBe(SELECTED_BG);
    expect(st.topbar?.bg, `${view} topbar`).toBe(WHITE);
  }

  // Account dropdown is a white floating layer; email is shown.
  await page.getByRole('button', { name: '账户菜单' }).click();
  const menu = page.locator('.portal-v2-topbar-user-menu');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(WHITE);
  await expect(menu).toContainText('mock.user@example.com');
  await page.mouse.click(500, 34); // backdrop click on the topbar closes the menu
  await expect(menu).toBeHidden();

  // Bell opens the notification panel; 询问 AI goes to support.
  await page.getByRole('button', { name: /消息通知/ }).click();
  await expect(page.locator('.portal-v2-notification-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.portal-v2-notification-panel')).toBeHidden();
  await page.locator('.portal-use-nav-item[data-portal-view="dashboard"]').click();
  await page.getByRole('button', { name: '询问 AI', exact: true }).click();
  // Legacy build: 询问 AI opens the standalone support view; there is no
  // support nav item to mark active any more.
  await expect(page).toHaveURL(/#portal=support/, { timeout: 10000 });
  await expect(page.locator('[data-portal-view="support"]')).toHaveCount(0);
  await expect(page.locator('[data-support-robot="true"]')).toBeVisible();

  // Reload keeps the navigation (route persistence).
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.portal-use-nav-item[data-portal-view="dashboard"]', { timeout: 20000 });
  await expect(page).toHaveURL(/#portal=support/);
  const reloaded = await shellStyles(page);
  expect(reloaded.sidebar?.bg).toBe(NAV_BG);
});

test('mobile: bottom navigation is the same light navigation', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile bottom bar only');
  await installSessionMocks(page);
  await page.goto('/web/#portal=wallet', { waitUntil: 'load' });
  await page.waitForSelector('.portal-use-nav-item[data-portal-view="wallet"].active', { timeout: 20000 });
  await page.waitForTimeout(500);
  const s = await shellStyles(page);
  expect(s.sidebar?.bg).toBe(NAV_BG);
  expect(s.active?.bg).toBe(SELECTED_BG);
  expect(s.active?.color).toBe(BRAND);
  expect(s.overflowX).toBeLessThanOrEqual(0);
  // All six entries are present in the bottom bar; support is the
  // floating robot button above it.
  await expect(page.locator('.portal-use-nav-item[data-portal-view]')).toHaveCount(6);
  await expect(page.locator('[data-portal-view="support"]')).toHaveCount(0);
  await page.locator('[data-support-robot="true"]').click();
  await expect(page).toHaveURL(/#portal=support/, { timeout: 10000 });
});
