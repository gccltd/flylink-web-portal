# Playwright load audit (Phase 2, track B)

Real-browser load tests for the FlyLink web portal (Playwright + Chromium,
desktop 1280×800 and mobile 390×844). No production code was changed for
these tests; they only ADD files under `tests/playwright/`. No real accounts,
no login as Yi, no payments — logged-out / public flows only, plus
network-mocked scenarios (`page.route`) and a synthetic mocked-session probe.

## Run

Build the portal first (the specs run against the local build), then:

```sh
npm run build:portal:web
npm run test:playwright
```

`npm run test:playwright` runs `npx playwright test --config
tests/playwright/playwright.config.ts`. The config starts the static server
itself (`node serve.mjs`, `http://127.0.0.1:4173`, reuses an already-running
server on :4173 when present), so no separate server step is needed after a
build.

To run against a different base URL (for example the production domain,
logged-out specs only — the production build enables Cognito, so the mocked
session shape differs):

```sh
PW_BASE_URL=https://web.flinkvpn.com/ npx playwright test --config tests/playwright/playwright.config.ts
```

## Files

| File | What it does |
|---|---|
| `playwright.config.ts` | Desktop + mobile projects, 60 s timeout, `executablePath` pinned to the cached Chromium 1255 binary (`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`; `@playwright/test` 1.57.0's registry expects `chromium_headless_shell-1200`, so no `npx playwright install` download is used) |
| `package.json` | `{"type": "commonjs"}` — install-time shim only. The repo root is `"type": "module"`, but two specs use bare `__dirname`; the audit ran them from a CommonJS work dir, so this file keeps them loading as CommonJS. Without it the suite fails at load with `__dirname is not defined in ES module scope`. |
| `serve.mjs` | Node static server: `/web/*` → `dist-portal-web`, `/` and deep `/web/<view>` paths serve `index.html` (local SPA fallback — production has no such fallback, see P1-05), `/api/*` returns JSON 404 (no local backend) |
| `tests/views.logged-out.spec.ts` | 10 real views + 3 illegal hashes + register page + login-restore error state (30/30) |
| `tests/routing.spec.ts` | Deep-link entry, refresh keeps hash, back/forward, hash switch without reload, `/web/orders`, orders filter param (12/12) |
| `tests/network-mocks.spec.ts` | Session-restore API 500 / 30 s black hole / empty 200 / illegal JSON / `{session:null}` / form renders before restore / all images aborted / register-page API 500 (16/16) |
| `tests/perf.baseline.spec.ts` | Per-view FCP / LCP / CLS / TBT / request count / bytes / load time + screenshots (18/18) |
| `tests/mocked-session.spec.ts` | 6 portal views under a mocked session + performance + retry-button counts (12/12) |
| `tests/helpers/perf.ts` | PerformanceObserver (LCP/CLS/longtask) + navigation/resource timing helpers |
| `scripts/mocked-session-probe.mjs` | Standalone probe sharing the mocked-session `page.route` set |
| `scripts/aggregate-baseline.mjs` | Aggregates per-view metric JSONs into `baseline-2026-12-11.json` |
| `baseline-2026-12-11.json` | Baseline metrics (18 logged-out + 12 mocked-session entries), 2026-12-11 |
| `metrics/` | Per-view metric JSONs, final run (run 3) |
| `metrics-mocked/` | Per-view metric JSONs, mocked session |
| `metrics-run1/` | Per-view metric JSONs, first run |
| `screenshots/` | 36 screenshots: every view × desktop/mobile, logged-out + mocked session |
| `REPORT.md` | Full audit report for this track (results, baseline tables, fluctuation warning, honest gaps) |

Total: **88/88 passed, 0 failed** (final full run, 2026-12-11).

## Behaviour pins (read before "fixing" a failure)

Several specs deliberately assert the CURRENT behaviour, including
shortcomings — they are evidence, not approval:

- **Logged-out, every `#portal=<view>` renders the same login shell.**
  All 10 views (`start, dashboard, usage, marketplace, orders, wallet,
  referrals, profile, settings, support`) plus illegal hashes render the
  login page, keep the hash, and produce 0 `pageerror` and 0 failed JS/CSS
  requests. "Per-view baselines" in logged-out state are near-identical by
  design, not a measurement error.
- **Session restore has a 15 s timeout; business reads do not.**
  A 30 s black hole on the restore endpoint reaches the retryable error
  state in ~16 s. Wallet / orders / marketplace / referral business reads
  have no timeout (P1-02) — the mocked-session panels fail fast on `{}` but
  the hang scenario for business reads is not covered here.
- **Baseline numbers fluctuate a lot.** The same view's FCP varied 4×
  across three runs on this VM (shared 1.5-core CPU contention), e.g.
  desktop dashboard FCP 244 / 1080 / 284 ms. CI performance budgets must
  use the median of multiple runs with a wide tolerance, never a single
  run's best value. See `REPORT.md` §4.
- **INP is not measured.** INP needs real user interaction; TBT is
  reported, not presented as INP.

## Notes

- Playwright routing matches in **reverse registration order**: the
  catch-all `**/api/**` route must be registered FIRST, otherwise it wins
  over the specific `browser-session` mock and the mocked session never
  restores. See the probe script comments.
- The local build is Cognito-off (`VITE_PORTAL_COGNITO_LOGIN_ENABLED`
  defaults to `false`); the mocked session exercises the `browser-session`
  restore path. Conclusions do not transfer directly to the production
  (Cognito-on) login flow.
- `test-results/` (Playwright run output) is git-ignored; the committed
  `metrics/` / `screenshots/` / `baseline-2026-12-11.json` are the frozen
  2026-12-11 baseline — re-running the suite regenerates them, so restore
  them before committing unless a baseline refresh is the point of the
  change.
