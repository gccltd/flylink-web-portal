// Sidebar nav alignment (Yi, 2026-12-12): the selected item's icon/label
// looked shifted against its neighbours. Root causes were layered CSS:
// the legacy width: 100% plus the shell's side margins overflowed the
// 232px rail (focusing an item scrolled the nav 12px sideways), and older
// hover/focus rules translated the item 2px right and scaled its icon.
// This spec pins the geometry: every nav item's icon and label keep the
// same left coordinate (within 1px) across unselected, hovered and
// selected states, and the nav never scrolls horizontally.
// Synthetic session mocks only (page.route) — no real account or backend.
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
}

type NavRow = {
  view: string;
  active: boolean;
  btnLeft: number;
  btnRight: number;
  iconLeft: number;
  labelLeft: number;
};

async function measureNav(page: import('@playwright/test').Page): Promise<{ rows: NavRow[]; navScrollLeft: number; sidebarRight: number }> {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll('.portal-use-nav-item[data-portal-view]')];
    const rows = items.map((el) => {
      const r = el.getBoundingClientRect();
      const svg = el.querySelector(':scope > svg');
      const strong = el.querySelector('strong');
      return {
        view: el.getAttribute('data-portal-view') || '',
        active: el.classList.contains('active'),
        btnLeft: r.left,
        btnRight: r.right,
        iconLeft: svg ? svg.getBoundingClientRect().left : Number.NaN,
        labelLeft: strong ? strong.getBoundingClientRect().left : Number.NaN,
      };
    });
    const nav = document.querySelector('.portal-use-nav');
    const sidebar = document.querySelector('.portal-v2-sidebar');
    return {
      rows,
      navScrollLeft: nav ? nav.scrollLeft : Number.NaN,
      sidebarRight: sidebar ? sidebar.getBoundingClientRect().right : Number.NaN,
    };
  });
}

function expectAligned(rows: NavRow[], navScrollLeft: number, sidebarRight: number, state: string) {
  expect(rows.length, `${state}: nav items`).toBeGreaterThanOrEqual(6);
  const iconLefts = rows.map((r) => r.iconLeft);
  const labelLefts = rows.map((r) => r.labelLeft);
  expect(Math.max(...iconLefts) - Math.min(...iconLefts), `${state}: icon left spread ${iconLefts}`).toBeLessThanOrEqual(1);
  expect(Math.max(...labelLefts) - Math.min(...labelLefts), `${state}: label left spread ${labelLefts}`).toBeLessThanOrEqual(1);
  expect(navScrollLeft, `${state}: nav must not scroll horizontally`).toBe(0);
  for (const row of rows) {
    expect(row.btnLeft, `${state}: ${row.view} left inside rail`).toBeGreaterThanOrEqual(0);
    expect(row.btnRight, `${state}: ${row.view} right inside rail`).toBeLessThanOrEqual(sidebarRight + 1);
  }
}

test('sidebar nav icon/label left coordinates stay aligned across selection and hover', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop rail only; mobile uses the bottom bar');
  await installSessionMocks(page);
  await page.goto('/web/#portal=wallet', { waitUntil: 'load' });
  await page.waitForSelector('.portal-use-nav-item[data-portal-view="wallet"].active', { timeout: 20000 });
  await page.waitForTimeout(600);

  const baseline = new Map<string, { iconLeft: number; labelLeft: number }>();
  const recordAndCheck = async (state: string) => {
    const { rows, navScrollLeft, sidebarRight } = await measureNav(page);
    expectAligned(rows, navScrollLeft, sidebarRight, state);
    for (const row of rows) {
      const base = baseline.get(row.view);
      if (!base) {
        baseline.set(row.view, { iconLeft: row.iconLeft, labelLeft: row.labelLeft });
      } else {
        expect(Math.abs(row.iconLeft - base.iconLeft), `${state}: ${row.view} icon moved`).toBeLessThanOrEqual(1);
        expect(Math.abs(row.labelLeft - base.labelLeft), `${state}: ${row.view} label moved`).toBeLessThanOrEqual(1);
      }
    }
    return rows;
  };

  // Wallet selected on load, pointer parked away from the rail.
  await page.mouse.move(1200, 750);
  await page.waitForTimeout(400);
  await recordAndCheck('wallet selected, pointer away');

  // Hovering the selected item and an unselected neighbour must not move
  // either one's icon or label.
  await page.locator('.portal-use-nav-item[data-portal-view="wallet"]').hover();
  await page.waitForTimeout(400);
  await recordAndCheck('wallet selected + hovered');
  await page.locator('.portal-use-nav-item[data-portal-view="marketplace"]').hover();
  await page.waitForTimeout(400);
  await recordAndCheck('marketplace hovered, wallet selected');

  // Selecting each neighbour in turn (pointer stays on the clicked item,
  // then moves away) keeps every coordinate where it started.
  for (const view of ['marketplace', 'redeem', 'wallet', 'dashboard']) {
    await page.locator(`.portal-use-nav-item[data-portal-view="${view}"]`).click();
    await page.waitForSelector(`.portal-use-nav-item[data-portal-view="${view}"].active`, { timeout: 20000 });
    await page.waitForTimeout(400);
    await recordAndCheck(`${view} selected + hovered (just clicked)`);
    await page.mouse.move(1200, 750);
    await page.waitForTimeout(400);
    await recordAndCheck(`${view} selected, pointer away`);
  }
});
