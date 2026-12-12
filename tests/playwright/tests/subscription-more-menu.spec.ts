// Regression spec: the dashboard "更多" subscription menu must never be
// clipped. The menu used to be right-aligned to the "更多" button
// (position:absolute; right:0; width:190px); when the actions row wrapped
// and the button landed near the link box's left edge, the menu overhung the
// card and .portal-v2-main's overflow-x:hidden cut off the first character
// of every item (seen at 390px and 1600px; only 6px spare at 1440/1366).
// The menu is now left-aligned to the actions row, so it always opens
// inside the card. Mocked session only: synthetic payloads, no real account.
// Widths cover the reported case plus the full desktop range.
import { test, expect } from '@playwright/test';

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

async function installSessionMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  // Unified home: wallet is a core read; without it the home stays in
  // LOADING/ERROR and the subscription section never mounts.
  await page.route('**/api/portal/coins/wallet', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ wallet: { status: 'active', version: 1, balances: { paidCoins: 10, bonusCoins: 0, rewardCoins: 0 }, spendableUnits: 10, heldUnits: 0, pendingUnits: 0 } }) }));
  await page.route('**/api/portal/coins/wallet/ledger?*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [], nextCursor: null }) }));
}

for (const width of [1920, 1600, 1440, 1366, 1280, 1024, 768, 390]) {
  test(`subscription "更多" menu is fully visible at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    await page.setViewportSize({ width, height: 900 });
    await installSessionMocks(page);
    // The subscription card only renders on the web entry
    // (user-portal-page.tsx gates DashboardSubscriptionCard on
    // isPortalWebPath()). A mobile UA would otherwise stay on the mobile
    // entry, where the card — and its menu — do not exist at all, so force
    // the desktop display; the layout then follows the viewport width.
    await page.goto('/?display=desktop#portal=dashboard', { waitUntil: 'load' });
    const more = page.getByRole('button', { name: '更多订阅操作' });
    await expect(more).toBeVisible({ timeout: 20000 });
    await more.scrollIntoViewIfNeeded();
    await more.click();
    const menu = page.locator('.portal-subscription-menu');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await page.evaluate(() => document.querySelector('.portal-subscription-menu')?.scrollIntoView({ block: 'nearest' }));
    const box = await menu.boundingBox();
    const card = await page.locator('.portal-home-connect').boundingBox();
    const main = await page.locator('.portal-v2-main').boundingBox();
    expect(box, 'menu has a box').not.toBeNull();
    expect(card, 'subscription section has a box').not.toBeNull();
    if (box && card) {
      expect(box.x, 'menu left edge stays inside the section').toBeGreaterThanOrEqual(card.x - 1);
      expect(box.x + box.width, 'menu right edge stays inside the section').toBeLessThanOrEqual(card.x + card.width + 1);
      expect(box.x, 'menu left edge stays inside the viewport').toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, 'menu right edge stays inside the viewport').toBeLessThanOrEqual(width);
    }
    if (box && main) {
      expect(box.x, 'menu left edge stays inside the main column').toBeGreaterThanOrEqual(main.x - 1);
    }
    // The first item's text must be fully painted, not cut at the menu edge:
    // the element at a point just inside the menu's left border, at the
    // first item's middle, must be inside the menu.
    const painted = await page.evaluate(() => {
      const menuEl = document.querySelector('.portal-subscription-menu');
      const item = document.querySelector('.portal-subscription-menu button');
      if (!menuEl || !item) return false;
      const mr = menuEl.getBoundingClientRect();
      const ir = item.getBoundingClientRect();
      const el = document.elementFromPoint(mr.left + 4, ir.top + ir.height / 2);
      return !!el && menuEl.contains(el);
    });
    expect(painted, 'menu left edge is painted (not clipped by an ancestor)').toBe(true);
    // Scoped to the menu: the page also has a "查看订阅使用指南" button outside it.
    await expect(menu.getByRole('button', { name: '查看订阅' })).toBeVisible();
    await expect(menu.getByRole('button', { name: '重置订阅链接' })).toBeVisible();
    await expect(menu.getByRole('button', { name: '订阅使用指南' })).toBeVisible();
    expect(errors).toEqual([]);
    // Toggle closes the menu again.
    await more.click();
    await expect(menu).toHaveCount(0);
  });
}
