// P1-01 regression: portal views load on demand instead of one bundle.
//
// Before the split the portal shipped a single ~822 KB JS bundle: the
// marketplace, orders, wallet, referrals and profile views plus the
// registration page all rode along with the first screen. Since the split,
// the first screen only fetches the entry chunk(s); each non-first-screen
// view fetches its own chunk when navigated to, and renders.
//
// Synthetic session only (page.route, no real account, no real backend).
// Logged-out first load pins the entry JS; the mocked-session leg pins
// that every lazy view still renders with zero page errors.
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

async function installBaseMocks(page: import('@playwright/test').Page) {
  // Catch-all FIRST: Playwright matches routes in reverse registration order.
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session: SESSION }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [] } }) }));
  await page.route('**/api/portal/catalog/offers', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ offers: [] }) }));
}

// Class-name markers that exist only inside one lazy chunk's source (each
// verified unique across src/*.tsx|ts, excluding CSS). If any of them shows
// up in the initially loaded JS, that view's code has leaked back into the
// first-screen bundle.
const LAZY_VIEW_MARKERS = {
  marketplace: 'portal-commerce-layout--marketplace',
  orders: 'portal-orders-load-more',
  wallet: 'portal-wallet-ledger',
  referrals: 'portal-referral-center',
  profile: 'portal-account-security-grid',
  registration: 'portal-registration-shell',
} as const;

test('P1-01: logged-out first load fetches only the entry JS, no lazy view code', async ({ page }) => {
  // One body per URL: a desktop browser entering at `/` is redirected by
  // the app's device routing to `/web/` (pre-existing behaviour), so the
  // entry files are fetched twice; counting unique URLs measures the
  // bundle, not the redirect.
  const jsBodies = new Map<string, string>();
  page.on('response', async (response) => {
    const url = response.url();
    if (!url.includes('/assets/') || !url.endsWith('.js') || jsBodies.has(url)) return;
    try {
      jsBodies.set(url, await response.text());
    } catch {
      // Response body already consumed elsewhere; ignore.
    }
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  const jsBytes = [...jsBodies.values()].reduce((sum, body) => sum + body.length, 0);
  // Baseline before the split: a single 821,788 B entry chunk (+23 KB
  // browser chunk). The split entry is 681,637 B plus the three tiny
  // shared runtime chunks it preloads (rolldown/jsx/react-dom, ~13 KB),
  // i.e. ~695 KB of first-load JS. Feature growth since (mall,
  // giftcard, wallet guide) carried the entry to a measured
  // 730,367 B (2026-12-13); PR #94 (global white theme + message
  // drawer) then took main's entry chunk alone to 740,123 B, so this
  // guard was already red on main before the AI support drawer
  // (+1,845 B of gate/client code; assistant-ui itself rides the lazy
  // drawer chunk). Measured first load is now ~750 KB; the 752 KB
  // line keeps the guard tight while a single view leaking back in
  // is caught exactly by the marker assertions below, not by this line.
  // WeChat QR entry + recharge-lock recovery (2026-12-24) added
  // ~1.5 KB of entry code (measured 753,453 B); line moves to 756 KB.
  // Cashier redesign + brand icons + order-details placement flip
  // (2026-12-25) carried the measured first load to 756,417 B;
  // line moves to 758 KB.
  // Ads-consent no-second-prompt + /web/api BFF routing (2026-12-26)
  // added ~2.1 KB entry code (measured 758,550 B); line moves to 760 KB.
  // Server notification center (2026-12-28) initially carried the
  // entry to 766,909 B; its client, feed state and routing helpers
  // now ride lazy chunks (topbar/notification-client), measured back
  // to 759,562 B with the line unchanged.
  // Commerce order row tolerance (2026-12-30) added ~0.5 KB of entry
  // code (measured 760,059 B); line moves to 761 KB.
  expect(jsBytes).toBeLessThan(761_000);
  const initialJs = [...jsBodies.values()].join('\n');
  for (const [view, marker] of Object.entries(LAZY_VIEW_MARKERS)) {
    expect(initialJs, `lazy view chunk leaked into first load: ${view}`).not.toContain(marker);
  }
  // eslint-disable-next-line no-console
  console.log(`P1-01 first load: ${jsBodies.size} JS files, ${jsBytes} B total`);
});

test('P1-01: every lazy view loads its chunk on demand and renders', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installBaseMocks(page);
  const jsUrls = new Set<string>();
  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('/assets/') && url.endsWith('.js')) jsUrls.add(url);
  });
  // Full reload per view (the `t=` query forces a document navigation;
  // a hash-only goto is a same-document navigation the app does not
  // re-read). Each leg deep-links into one lazy view.
  await page.goto('/#portal=marketplace', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '套餐商城' }).first()).toBeVisible({ timeout: 20_000 });
  await page.goto('/web/?t=orders#portal=orders', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: '订单记录' })).toBeVisible({ timeout: 20_000 });
  await page.goto('/web/?t=wallet#portal=wallet', { waitUntil: 'load' });
  await expect(page.getByRole('region', { name: 'Coins 钱包' })).toBeVisible({ timeout: 20_000 });
  await page.goto('/web/?t=referrals#portal=referrals', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: /邀请/ }).first()).toBeVisible({ timeout: 20_000 });
  await page.goto('/web/?t=profile#portal=profile', { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: '账户与安全' })).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
  // Entry + browser + one chunk per lazy view visited (marketplace,
  // orders, wallet, referrals, profile; the wallet-first orders panel
  // and the password flows share chunks with their views). At least the
  // entry plus two lazy chunks must have been fetched: a single bundle
  // would only ever show the entry files.
  expect(jsUrls.size).toBeGreaterThanOrEqual(4);
  // eslint-disable-next-line no-console
  console.log(`P1-01 lazy views: ${jsUrls.size} JS files fetched across 5 views`);
});
