// Card-feedback probe (NOT part of the pass/fail suite): does the dashboard
// follow Yi 2026-12-11 — display-only container cards static on hover,
// clickable order rows light hover only, inner buttons hover/press/focus?
// Same synthetic mocked session as mocked-session-probe.mjs (page.route
// only, no real account, no real backend), plus ONE synthetic legacy
// payment order so an order row actually renders. Run against the local
// build served on :4173 (npm run build:portal:web first, then start the
// server with node tests/playwright/serve.mjs or let the Playwright config
// start it).
//
// Usage: node tests/playwright/scripts/card-feedback-probe.mjs [out-dir]
// Writes screenshots + card-feedback-result.json into out-dir and prints a
// PASS/FAIL line per check. Exit 1 if any check fails or a target is
// missing (missing rows are reported, never faked).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const exe = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const BASE = process.env.PW_BASE_URL || 'http://127.0.0.1:4173';
const OUT = path.resolve(process.argv[2] || 'tests/playwright/screenshots');
fs.mkdirSync(OUT, { recursive: true });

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
// One synthetic legacy payment order: paid + delivered, so the dashboard
// renders exactly one recent-order row.
const mockOrder = {
  orderRef: 'pay-mock-0001',
  planId: 'monthly',
  planLabel: '月度套餐',
  amountMinor: 9900,
  currency: 'CNY',
  createdAt: new Date(now.getTime() - 86400_000).toISOString(),
  status: 'paid_access_delivered',
};

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail ?? '' });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function installMocks(page) {
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/portal/browser-session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ session }) }));
  await page.route('**/api/portal/commerce/model', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ commerceModel: 'legacy' }) }));
  await page.route('**/api/portal/access-requests/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], accountEntitlements: [] }) }));
  await page.route('**/api/portal/security/current', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ security: {} }) }));
  await page.route('**/api/portal/payments/current*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ payments: { orders: [mockOrder] } }) }));
}

async function styleOf(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    // Document-relative box: hovering a panel taller than the viewport
    // scrolls the page, which moves viewport-relative rects without the
    // element itself moving.
    return {
      x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height,
      backgroundColor: cs.backgroundColor, borderColor: cs.borderColor,
      borderBottomColor: cs.borderBottomColor, boxShadow: cs.boxShadow,
      transform: cs.transform, cursor: cs.cursor,
      outlineWidth: cs.outlineWidth, outlineStyle: cs.outlineStyle,
      outlineColor: cs.outlineColor, textDecorationLine: cs.textDecorationLine,
    };
  }, selector);
}

async function styleOfLocator(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height,
      backgroundColor: cs.backgroundColor, borderColor: cs.borderColor,
      borderBottomColor: cs.borderBottomColor, boxShadow: cs.boxShadow,
      transform: cs.transform, cursor: cs.cursor,
      outlineWidth: cs.outlineWidth, outlineStyle: cs.outlineStyle,
      outlineColor: cs.outlineColor, textDecorationLine: cs.textDecorationLine,
    };
  });
}

// Size only: the dashboard scrolls inside .portal-v2-main (not the window),
// so viewport-relative x/y move when Playwright scrolls a tall panel into
// view. Any hover displacement on these static-positioned cards must come
// through `transform`, which is compared separately.
const sameSize = (a, b) => a && b
  && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

const browser = await chromium.launch({ headless: true, executablePath: exe, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });

try {
  // ---- Desktop 1280x800: hover / press / keyboard checks ----
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await installMocks(page);
  await page.goto(`${BASE}/#portal=dashboard`, { waitUntil: 'load', timeout: 30000 });
  await page.getByText('账户概览').first().waitFor({ timeout: 20000 });
  await page.locator('.portal-v2-dashboard-subscription').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2000);
  const rowCount = await page.locator('.portal-v2-dashboard-orders .portal-v2-list button').count();
  check('dashboard renders one synthetic order row', rowCount === 1, `rows=${rowCount}`);
  await page.screenshot({ path: path.join(OUT, 'card-feedback-desktop-dashboard.png') });

  // 1. Display-only containers: no move, no border/shadow/background change.
  // NOTE: the standalone wallet panel (.portal-v2-dashboard-wallet) is not
  // rendered on /web by design (user-portal-page.tsx renders it only when
  // !isPortalWebPath()); the wallet balance lives in the hero card, which
  // is checked below. The marketplace plan cards render only on legacy
  // /portal; their static hover is pinned by the Vitest contract test.
  const walletRendered = await page.locator('.portal-v2-dashboard-wallet').count();
  check('standalone wallet panel is not rendered on /web (by design)', walletRendered === 0, `count=${walletRendered}`);
  for (const [name, sel] of [
    ['hero card (current plan / traffic / wallet)', '.portal-v2-hero-card'],
    ['orders panel container', '.portal-v2-dashboard-orders'],
    ['subscription / connection-management panel', '.portal-v2-dashboard-subscription'],
    ['start panel', '.portal-v2-dashboard-start'],
  ]) {
    const before = await styleOf(page, sel);
    if (!before) { check(`hover ${name}: target present`, false); continue; }
    await page.hover(sel);
    await page.waitForTimeout(300);
    const after = await styleOf(page, sel);
    check(`hover ${name}: static`, sameSize(before, after)
      && after.transform === 'none'
      && before.borderColor === after.borderColor
      && before.boxShadow === after.boxShadow
      && before.backgroundColor === after.backgroundColor,
      `box ${before.width.toFixed(1)}x${before.height.toFixed(1)} -> ${after.width.toFixed(1)}x${after.height.toFixed(1)}, border ${before.borderColor} -> ${after.borderColor}, bg ${before.backgroundColor} -> ${after.backgroundColor}, shadow ${before.boxShadow} -> ${after.boxShadow}`);
    await page.mouse.move(10, 10);
    await page.waitForTimeout(150);
  }
  await page.screenshot({ path: path.join(OUT, 'card-feedback-desktop-hover-subscription.png') });

  // 2. Clickable order row: light hover, no shift, pointer cursor.
  const rowSel = '.portal-v2-dashboard-orders .portal-v2-list button';
  const rowBefore = await styleOf(page, rowSel);
  await page.hover(rowSel);
  await page.waitForTimeout(300);
  const rowAfter = await styleOf(page, rowSel);
  check('hover order row: no shift', sameSize(rowBefore, rowAfter) && rowAfter.transform === 'none',
    `w ${rowBefore.width.toFixed(1)} -> ${rowAfter.width.toFixed(1)}, transform=${rowAfter.transform}`);
  check('hover order row: background brightens', rowBefore.backgroundColor !== rowAfter.backgroundColor,
    `${rowBefore.backgroundColor} -> ${rowAfter.backgroundColor}`);
  check('hover order row: border deepens', rowBefore.borderBottomColor !== rowAfter.borderBottomColor,
    `${rowBefore.borderBottomColor} -> ${rowAfter.borderBottomColor}`);
  check('order row cursor is pointer', rowAfter.cursor === 'pointer', `cursor=${rowAfter.cursor}`);
  await page.screenshot({ path: path.join(OUT, 'card-feedback-desktop-hover-order-row.png') });

  // 3. Inner buttons: light hover, press scale, visible focus.
  const topup = page.getByRole('button', { name: '去充值' });
  const topupBefore = await styleOfLocator(topup);
  await topup.hover();
  await page.waitForTimeout(300);
  const topupAfter = await styleOfLocator(topup);
  check('hover hero button: visible feedback (bg/shadow/border), no lift',
    (topupBefore.backgroundColor !== topupAfter.backgroundColor
      || topupBefore.boxShadow !== topupAfter.boxShadow
      || topupBefore.borderColor !== topupAfter.borderColor)
    && topupAfter.transform === 'none',
    `bg ${topupBefore.backgroundColor} -> ${topupAfter.backgroundColor}, shadow ${topupBefore.boxShadow} -> ${topupAfter.boxShadow}, transform=${topupAfter.transform}`);
  const primarySel = '.portal-v2-hero-action--primary';
  const box = await page.locator(primarySel).first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  const pressed = await styleOf(page, primarySel);
  await page.mouse.up();
  check('press hero primary button: scale ~0.985', pressed && pressed.transform !== 'none' && pressed.transform.includes('0.985'),
    `transform=${pressed?.transform}`);
  // Pressing the primary hero button navigates away (renew/marketplace), so
  // come back to the dashboard before the remaining checks.
  await page.goto(`${BASE}/#portal=dashboard`, { waitUntil: 'load', timeout: 30000 });
  await page.getByText('账户概览').first().waitFor({ timeout: 20000 });
  await page.locator('.portal-v2-dashboard-subscription').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  // The QR action is the enabled non-primary subscription button in the
  // mocked session (copy needs a revealed link, reset needs an active
  // resource, so both are disabled here — their hover is pinned by the
  // Vitest contract test instead).
  const qrButton = page.getByRole('button', { name: '二维码' }).first();
  const qrBefore = await styleOfLocator(qrButton);
  await qrButton.hover();
  await page.waitForTimeout(300);
  const qrAfter = await styleOfLocator(qrButton);
  check('hover subscription QR button: visible feedback, no lift',
    (qrBefore.backgroundColor !== qrAfter.backgroundColor
      || qrBefore.borderColor !== qrAfter.borderColor)
    && qrAfter.transform === 'none',
    `bg ${qrBefore.backgroundColor} -> ${qrAfter.backgroundColor}, border ${qrBefore.borderColor} -> ${qrAfter.borderColor}, transform=${qrAfter.transform}`);
  const linkSel = '.portal-v2-dashboard-orders .portal-link-button';
  await page.hover(linkSel);
  await page.waitForTimeout(200);
  const linkAfter = await styleOf(page, linkSel);
  check('hover orders link button: underline appears', linkAfter && linkAfter.textDecorationLine.includes('underline'),
    `text-decoration=${linkAfter?.textDecorationLine}`);

  // 4. Keyboard: Tab to the order row and a hero button, focus ring visible.
  await page.evaluate(() => document.body.focus());
  let rowFocus = null;
  let buttonFocus = null;
  for (let i = 0; i < 40 && (!rowFocus || !buttonFocus); i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(80);
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        cls: el.className && el.className.baseVal !== undefined ? '' : String(el.className),
        tag: el.tagName, outlineWidth: cs.outlineWidth, outlineStyle: cs.outlineStyle, outlineColor: cs.outlineColor,
        inOrdersList: Boolean(el.closest && el.closest('.portal-v2-dashboard-orders .portal-v2-list')),
        isHeroAction: Boolean(el.classList && el.classList.contains('portal-v2-hero-action')),
      };
    });
    if (focused?.inOrdersList && !rowFocus) rowFocus = { tab: i + 1, ...focused };
    if (focused?.isHeroAction && !buttonFocus) buttonFocus = { tab: i + 1, ...focused };
  }
  check('keyboard Tab reaches an order row with a visible focus ring',
    Boolean(rowFocus) && rowFocus.outlineStyle !== 'none' && rowFocus.outlineWidth !== '0px',
    rowFocus ? `tab#${rowFocus.tab} outline=${rowFocus.outlineWidth} ${rowFocus.outlineStyle} ${rowFocus.outlineColor}` : 'never focused');
  check('keyboard Tab reaches a hero button with a visible focus ring',
    Boolean(buttonFocus) && buttonFocus.outlineStyle !== 'none' && buttonFocus.outlineWidth !== '0px',
    buttonFocus ? `tab#${buttonFocus.tab} outline=${buttonFocus.outlineWidth} ${buttonFocus.outlineStyle} ${buttonFocus.outlineColor}` : 'never focused');
  if (rowFocus) {
    await page.screenshot({ path: path.join(OUT, 'card-feedback-desktop-focus-order-row.png') });
  }
  check('no page errors on dashboard', errors.length === 0, errors.join(' | '));
  await page.close();

  // ---- Mobile 390x844: render-only (touch has no hover) ----
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mobErrors = [];
  mob.on('pageerror', (e) => mobErrors.push(String(e).slice(0, 200)));
  await installMocks(mob);
  await mob.goto(`${BASE}/#portal=dashboard`, { waitUntil: 'load', timeout: 30000 });
  await mob.getByText('账户概览').first().waitFor({ timeout: 20000 });
  await mob.waitForTimeout(2000);
  const mobRows = await mob.locator('.portal-v2-dashboard-orders .portal-v2-list button').count();
  check('mobile dashboard renders with the synthetic order row', mobRows === 1, `rows=${mobRows}`);
  await mob.screenshot({ path: path.join(OUT, 'card-feedback-mobile-dashboard.png') });
  check('no page errors on mobile dashboard', mobErrors.length === 0, mobErrors.join(' | '));
  await mob.close();
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'card-feedback-result.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.log(`FAILED: ${failed.map((r) => r.name).join(' | ')}`);
  process.exit(1);
}
console.log('PROBE DONE');
