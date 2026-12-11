// Aggregates tests' per-(project,view) metric JSONs into baseline-2026-12-11.json.
// Run after `npx playwright test tests/perf.baseline.spec.ts`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(DIR, '..');
const METRICS = path.join(WORK, 'metrics');

const files = fs.readdirSync(METRICS).filter((f) => f.endsWith('.json')).sort();
const views = files.map((f) => JSON.parse(fs.readFileSync(path.join(METRICS, f), 'utf8')));
const MOCKED = path.join(WORK, 'metrics-mocked');
const mockedViews = fs.existsSync(MOCKED)
  ? fs.readdirSync(MOCKED).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(MOCKED, f), 'utf8')))
  : [];

const stat = (xs) => {
  const nums = xs.filter((x) => typeof x === 'number');
  if (!nums.length) return { min: null, median: null, max: null };
  const s = [...nums].sort((a, b) => a - b);
  return { min: s[0], median: s[Math.floor(s.length / 2)], max: s[s.length - 1] };
};

const baseline = {
  head: '7e5008635d217ae0f9915abf5ae391ad8fa21009',
  timestamp: new Date().toISOString(),
  environment: {
    target: 'local build served over http://127.0.0.1:4173 (work copy of gccltd/flylink-web-portal @ HEAD 7e50086, built with npm run build:portal:web)',
    server: 'node static server ./serve.mjs (maps /web/* to dist-portal-web, /api/* returns JSON 404 — no backend)',
    browser: 'Chromium 1255 from ~/.cache/ms-playwright/chromium-1255 (full chromium, headless, --no-sandbox --disable-gpu --disable-dev-shm-usage)',
    playwright: 'playwright-core + @playwright/test 1.57.0, executablePath override (registry revision mismatch: 1.57 expects headless_shell-1200)',
    runner: 'VM linux x86_64, node v24.22.1',
    network: 'localhost, no throttling (unthrottled loopback — NOT Slow 4G)',
    auth: 'logged-out only; no real account, no login as Yi',
    measurement: 'real-browser PerformanceObserver (LCP/CLS/longtask) + performance navigation/resource timing; every metric below is real-browser unless noted',
  },
  bundle: {
    jsBytes: 819110, jsGzipBytes: 237170, jsFile: 'assets/index-D_Nek9jc.js',
    cssBytes: 685840, cssGzipBytes: 96120, cssFile: 'assets/index-Cvo5fXwM.css',
    extraChunkBytes: 23460, extraChunkFile: 'assets/browser-hHbDgOpP.js',
    htmlBytes: 2555, note: 'phase-1 head 5becc45 was JS 811,907 B / CSS 677,305 B; HEAD 7e50086 is +7,203 B JS / +8,535 B CSS',
  },
  views,
  mockedViews,
  mockedSessionNote: 'mockedViews use a synthetic session (page.route only, fake sessionRef, empty-state hydration payloads) so the portal views render without a real account. They describe empty-state rendering with synthetic API payloads, NOT production data. marketplace/orders/wallet/referrals show per-panel error/retry states under these payloads because their list endpoints received {} — see retryButtonsVisible per view.',
  summary: {
    desktop: {
      fcpMs: stat(views.filter((v) => v.project === 'desktop').map((v) => v.fcpMs)),
      lcpMs: stat(views.filter((v) => v.project === 'desktop').map((v) => v.lcpMs)),
      cls: stat(views.filter((v) => v.project === 'desktop').map((v) => v.cls)),
      tbtMs: stat(views.filter((v) => v.project === 'desktop').map((v) => v.tbtMs)),
      totalBytes: stat(views.filter((v) => v.project === 'desktop').map((v) => v.totalBytes)),
    },
    mobile: {
      fcpMs: stat(views.filter((v) => v.project === 'mobile').map((v) => v.fcpMs)),
      lcpMs: stat(views.filter((v) => v.project === 'mobile').map((v) => v.lcpMs)),
      cls: stat(views.filter((v) => v.project === 'mobile').map((v) => v.cls)),
      tbtMs: stat(views.filter((v) => v.project === 'mobile').map((v) => v.tbtMs)),
      totalBytes: stat(views.filter((v) => v.project === 'mobile').map((v) => v.totalBytes)),
    },
  },
  caveats: [
    'Logged-out, every #portal=<view> renders the same login shell, so per-view numbers are near-identical by construction; portal views (dashboard/marketplace/orders/wallet/referrals/profile content) are unreachable without a session and are NOT covered by these numbers.',
    'Local server returns JSON 404 for /api/*, so session restore fails fast and the login page shows its error/retry state; on production the session endpoint responds and the restore path differs.',
    'INP is not measurable in the lab (needs real user interaction); TBT is reported instead — do not substitute TBT for INP.',
    'No network throttling was applied; Slow 4G numbers would be worse. No Lighthouse run (not installed); metrics are raw PerformanceObserver values.',
    'Single run per view (n=1); no repeats, so no variance estimate.',
  ],
};

fs.writeFileSync(path.join(WORK, 'baseline-2026-12-11.json'), JSON.stringify(baseline, null, 2));
console.log(`wrote baseline-2026-12-11.json with ${views.length} logged-out view entries + ${mockedViews.length} mocked-session entries`);
for (const v of views) {
  console.log(`${v.project} ${v.view}: FCP=${v.fcpMs} LCP=${v.lcpMs} CLS=${v.cls} TBT=${v.tbtMs}ms load=${v.loadMs}ms req=${v.requests} total=${v.totalBytes}B js=${v.jsBytes}B css=${v.cssBytes}B img=${v.imgBytes}B`);
}
for (const v of mockedViews) {
  console.log(`${v.project} ${v.view}: FCP=${v.fcpMs} LCP=${v.lcpMs} CLS=${v.cls} TBT=${v.tbtMs}ms load=${v.loadMs}ms req=${v.requests} total=${v.totalBytes}B retryBtns=${v.retryButtonsVisible}`);
}
