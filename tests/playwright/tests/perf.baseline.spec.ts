// Track B spec 4: real-browser performance baseline.
// Per view (desktop + mobile projects): FCP, LCP, CLS, TBT (PerformanceObserver
// + longtask entries), request counts, JS/CSS/image bytes, total transfer,
// load time. Writes one JSON per (project, view) under metrics/ and a
// screenshot under screenshots/; baseline-2026-12-11.json is aggregated
// afterwards by scripts/aggregate-baseline.mjs.
// NOTE: logged-out, every hash view renders the same login shell, so the
// per-view numbers are expected to be near-identical — that itself is a
// finding (portal views are unreachable without a session).
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { installPerfObservers, collectMetrics } from './helpers/perf';

const VIEWS = ['start', 'dashboard', 'marketplace', 'orders', 'wallet', 'referrals', 'profile'];
const OUT = path.join(__dirname, '..', 'metrics');
const SHOTS = path.join(__dirname, '..', 'screenshots');

test.beforeAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
});

for (const view of VIEWS) {
  test(`perf #portal=${view}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    const failed: string[] = [];
    let requests = 0;
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    page.on('request', () => requests++);
    page.on('requestfailed', (r) => failed.push(r.url()));
    await installPerfObservers(page);
    await page.goto(`/#portal=${view}`, { waitUntil: 'load' });
    await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(2500); // let LCP/CLS settle
    const m = await collectMetrics(page, view, testInfo.project.name);
    m.requests = requests;
    m.failedRequests = failed.length;
    m.pageErrors = errors;
    fs.writeFileSync(path.join(OUT, `${testInfo.project.name}-${view}.json`), JSON.stringify(m, null, 2));
    await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-${view}.png`) });
    expect(errors).toEqual([]);
    expect(m.fcpMs).not.toBeNull();
  });
}

test('perf register page', async ({ page }, testInfo) => {
  const errors: string[] = [];
  let requests = 0;
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('request', () => requests++);
  await installPerfObservers(page);
  await page.goto('/register', { waitUntil: 'load' });
  await expect(page.getByText('创建你的账户', { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(2500);
  const m = await collectMetrics(page, 'register', testInfo.project.name);
  m.requests = requests;
  m.pageErrors = errors;
  fs.writeFileSync(path.join(OUT, `${testInfo.project.name}-register.json`), JSON.stringify(m, null, 2));
  await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-register.png`) });
  expect(errors).toEqual([]);
  expect(m.fcpMs).not.toBeNull();
});

test('perf cold entry / (no hash)', async ({ page }, testInfo) => {
  const errors: string[] = [];
  let requests = 0;
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('request', () => requests++);
  await installPerfObservers(page);
  await page.goto('/', { waitUntil: 'load' });
  await expect(page.getByText('账号登录', { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(2500);
  const m = await collectMetrics(page, 'root', testInfo.project.name);
  m.requests = requests;
  m.pageErrors = errors;
  fs.writeFileSync(path.join(OUT, `${testInfo.project.name}-root.json`), JSON.stringify(m, null, 2));
  await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-root.png`) });
  expect(m.fcpMs).not.toBeNull();
});
