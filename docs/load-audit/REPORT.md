# FlyLink Web Portal — load-test Phase 2, track C: Lighthouse CI + budgets + monitoring

- Track: C (Lighthouse CI config + CI job + performance-budget draft + long-term monitoring plan)
- Repo: `gccltd/flylink-web-portal`, HEAD `7e50086` (`fix(web): unify mobile scroll system (#47)`)
- Date: 2026-12-11 (CST)
- Status: **installed in the repo by this PR** — budgets remain DRAFT (§4);
  no production code changed, no deploy, no new paid service.
- Reads: phase-1 audit `../web-load-audit-phase1-2026-12-11.md` (§2 baseline, §6 plan).
- Installed locations in this repo: `lighthouserc.json`, `lighthouserc.mobile.json`
  (repo root), `.github/workflows/load-audit.yml`, `scripts/load-baseline.mjs`,
  `baselines/load-baseline-7e50086.json`, `docs/load-audit/REPORT.md` (this file),
  `docs/load-audit/MONITORING.md`. Staging paths under `work-lhci/` in the
  historical sections below (§1, §5, §6) refer to the pre-PR work dir.
- No STOP-* / stop-receipt files were read.

## 1. Files installed in the repo (staged under `work-lhci/` before this PR)

| File | Size | What it is |
|---|---|---|
| `lighthouserc.json` | ~2.6 KB | LHCI config, desktop preset, 7 URLs, 3 runs each, DRAFT assertions |
| `lighthouserc.mobile.json` | ~1.6 KB | LHCI config, mobile emulation (explicit settings — see §3.3), 7 URLs, 3 runs each, DRAFT assertions |
| `.github/workflows/load-audit.yml` | ~6.4 KB | GitHub Actions workflow (from `load-audit.yml` in work-lhci/) |
| `scripts/load-baseline.mjs` | ~11.8 KB | Reads LHR JSON (+ optional Playwright JSON), writes versioned baseline JSON with per-page medians and delta vs previous |
| `docs/load-audit/MONITORING.md` | ~13 KB | Long-term monitoring plan (coverage M-1…M-13, RUM proposal, alerting, open decisions) |
| `docs/load-audit/REPORT.md` | this file | Installed-file index, how to run, budgets with provenance, results, open decisions |
| `baselines/load-baseline-7e50086.json` | ~1.5 KB | First baseline, generated from the real runs in §3 (HEAD `7e50086`, local preview, VM) |
| `lhci-runs/desktop/lhr-desktop-home*.json/.html` | — | File-backed desktop LHRs (runs 2–3; run 1's file was lost, values in §3.2) |
| `lhci-runs/mobile/lhr-mobile-home-run*.json/.html` | — | File-backed true-mobile LHRs (runs 2–3; run 1's file was lost, values in §3.2) |
| `lhr-input/` | — | The 4 LHR files the baseline was built from (copies, for reproducibility) |
| `repo-build/` | — | Scratch copy of the repo source at HEAD `7e50086` + fresh `dist-portal-web` built here (node_modules is a symlink to the shared checkout — the shared checkout was NOT modified) |
| `package.json`, `package-lock.json`, `node_modules/` | — | Scratch install of `@lhci/cli@0.14.0` for this track only (341 packages). NOT part of the deliverable; see §5 for the install command |

## 2. View / URL verification (from source, not invented)

View names from `src/features/user-portal/portal-browser-session.ts`
(`VIEWS`): `start, dashboard, usage, marketplace, orders, wallet, referrals,
profile, settings, support`. Default view is `start`.

- Deep links are **hash URLs only**: `https://web.flinkvpn.com/#portal=<view>`
  (hash format `portal=<view>`, `writePortalLocation` / `readPortalLocation`).
  `/web/<view>` returns 404 (phase-1 LOAD-P1-05; `vercel.json` rewrites
  `/web/:path*` → `/:path*` with no fallback) — so the configs contain no
  path deep links.
- `/register` is path-based (`vercel.json` rewrite → `index.html`,
  `isPortalRegistrationPath` in `portal-entry.ts` picks
  `UserRegistrationPage`). It is a real URL in both configs.
- Correction to phase-1 §6.3: that section's shorthand names (`commerce`,
  etc.) are NOT the source view names. The configs use the real names above
  (`dashboard, marketplace, orders, wallet, profile` + home + register).
- Logged-out runs measure the public shell only: hash views without a session
  land on the start/login view. Authenticated-view measurement belongs to the
  Playwright track, not LHCI.
- `portal-web/index.html` is served with Vite `base: "/web/"`
  (`vite.portal-web.config.ts:13`): asset URLs are `/web/assets/...`. A plain
  static server at root 404s the JS (first attempt failed with `NO_FCP` for
  exactly this reason). Local runs must serve through `vite preview` (or any
  server that mounts the build at `/web/`).

## 3. Lighthouse feasibility on this VM — verdict: PARTLY

### 3.1 What works

- `@lhci/cli@0.14.0` installs and runs on this VM (Node v24.22.1).
- Playwright-cached Chromium works:
  `~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`
  (via `CHROME_PATH`). `/opt/meta-chromium/chrome` was NOT used (phase-1:
  Hatch WebGL domain policy blocks its startup).
- A fresh build of HEAD `7e50086` was made in the scratch copy
  (`PORTAL_BUILD_PROFILE=production VITE_PORTAL_COGNITO_LOGIN_ENABLED=true
  npm run build:portal:web`, exit 0, 2.5 s):
  JS `index-U4SqDjP-.js` **819,116 B** (gzip 237,173 B per Vite),
  CSS `index-Cvo5fXwM.css` **685,840 B** (gzip 96,120 B).
  For comparison, phase-1's production build (#44) was JS 811,907 B /
  gzip 234,483 B, CSS 677,305 B / gzip 99,591 B — HEAD is slightly larger
  (+7 KB JS, +8.5 KB CSS raw).
- Real desktop + mobile Lighthouse runs were completed against the **local
  preview build** (see §3.2). The full pipeline — build → preview → collect
  → assert → baseline — was exercised end to end on this VM.

### 3.2 What does NOT work here — production runs are BLOCKED

**LHCI against `https://web.flinkvpn.com/` could not run on this VM.**
Chrome cannot reach the public internet from here: every navigation fails
with `net::ERR_TUNNEL_CONNECTION_FAILED` (egress proxy CONNECT fails for
Chrome), while `curl https://web.flinkvpn.com/` returns 200 in 0.55 s
through the same proxy. Both `--proxy-server` (with credentials) and
`--no-proxy-server` fail; `--ignore-certificate-errors` does not help
(it is not a certificate problem). Chrome itself is healthy — it renders
`http://127.0.0.1:<port>/` pages correctly (verified with a local test page).
Consequence: **no production Lighthouse scores exist from this VM.**
A production run needs an environment with direct internet for Chrome
(lucky / pc interactive Chrome, or a GitHub runner). This is the track's
main blocker; it does not block the lab-on-preview CI design, which is
exactly what `load-audit.yml` uses.

### 3.3 Three LHCI 0.14 gotchas found by doing it (all verified, all in the configs)

1. **There is no `mobile` preset.** `--settings.preset` accepts only
   `perf | experimental | desktop`, and the default is **desktop**. My first
   "mobile" run was silently a desktop run (1350×940, desktop UA, desktop
   throttling — caught by reading `configSettings` in the LHR). True mobile
   emulation needs explicit settings: `formFactor: "mobile"`,
   `screenEmulation` 412×823 / Moto G Power UA, `throttlingMethod:
   "devtools"` with Slow-4G values (150 ms RTT, 1638.4 Kbps, CPU 4×).
   `lighthouserc.mobile.json` spells all of this out, and a config-file run
   was verified to produce `formFactor: mobile` with the mobile UA.
2. **`--output-dir` is silently ignored by `lhci collect`, and
   `lhci assert --lhr <folder>` is broken in 0.14.** Every collect writes
   to `.lighthouseci/` — and **wipes it first**. Two run files were lost
   to this before the cause was identified (desktop run 1, mobile run 1).
   Their observed values are recorded in §3.4 below from the run output;
   they are NOT in the baseline JSON, which is strictly file-backed.
   Separately, `assert --lhr <folder>` finds 0 URLs (verified twice):
   `loadSavedLHRs` in `@lhci/utils/src/saved-reports.js` only matches
   files named `lhr-<digits>.json` and then reads them from
   `.lighthouseci/` regardless of the folder argument. Consequence for the
   CI job: assert must run immediately after its own collect, from
   `.lighthouseci`, before the next collect wipes it; the copy-aside step
   exists only for the baseline and artifacts, never for assert.
   `load-audit.yml` is written that way.
3. **Mobile runs need `?display=desktop` on the local preview.** On a mobile
   UA, `portalDeviceRedirectTarget` (`portal-entry.ts`) redirects `/web/` →
   `/` (mobile entry), which the local preview server does not serve, so the
   run fails with `NO_FCP`. Appending `?display=desktop` suppresses the
   redirect (verified: final URL stays on `/web/`). All mobile config URLs
   carry it. Note the production implication: a mobile LHCI run against
   `web.flinkvpn.com` would be redirected off the web origin entirely — lab
   mobile measurement belongs on the preview build, not production.

### 3.4 Real measured scores (local preview build, HEAD `7e50086`, logged-out home)

All runs: home page only (`/web/`, mobile with `?display=desktop`), 7 requests,
total transfer **375,355 B** every run (script 235,916 B; stylesheet 96,919 B;
other 41,321 B; document 1,199 B; image 0 B). Accessibility 0.95,
best-practices 1.0, SEO 1.0 in every run.

Desktop preset (1350×940, no throttling):

| run | perf | FCP ms | LCP ms | CLS | TBT ms | TTI ms | SI ms | LHR file |
|---|---|---|---|---|---|---|---|---|
| 1 | 1.00 | 509 | 589 | 0.0007 | 43 | 721 | 711 | LOST (see §3.3.2) |
| 2 | 0.74 | 771 | 811 | 0.0007 | 517 | 1603 | 1801 | `lhci-runs/desktop/lhr-desktop-home.json` |
| 3 | 1.00 | 515 | 595 | 0.0007 | 2 | 636 | 575 | `lhci-runs/desktop/lhr-desktop-home-run3.json` |
| **median (file-backed, n=2)** | — | **643** | **703** | **0.0007** | **259** | **1119** | **1188** | `baselines/load-baseline-7e50086.json` |

Mobile preset (Moto G Power, 412×823, Slow-4G devtools throttling, CPU 4×):

| run | perf | FCP ms | LCP ms | CLS | TBT ms | TTI ms | SI ms | LHR file |
|---|---|---|---|---|---|---|---|---|
| 1 | 0.96 | 2096 | 2096 | 0.0006 | 98 | 2476 | 2219 | LOST (see §3.3.2) |
| 2 | 0.83 | 3533 | 3533 | 0.0006 | 0 | 3533 | 3565 | `lhci-runs/mobile/lhr-mobile-home-run2.json` |
| 3 | 0.73 | 4510 | 4510 | 0.0006 | 61 | 5368 | 4535 | `lhci-runs/mobile/lhr-mobile-home-run3.json` |
| **median (file-backed, n=2)** | — | **4021** | **4021** | **0.0006** | **30** | **4450** | **4050** | `baselines/load-baseline-7e50086.json` |
| median (all 3 observed LCPs) | — | — | **3533** | — | — | — | — | — |

Read these numbers with their caveats (do not quote them as production performance):
- Localhost serving removes real network latency; the mobile numbers are
  dominated by the simulated throttling + the 1.5-shared-CPU VM, not by the network.
- **Run-to-run variance is large on this VM**: desktop TBT swung 2 → 517 ms
  and perf 0.74 → 1.00 across three identical runs; mobile LCP ranged
  2.10 → 4.51 s. That is why both configs use `numberOfRuns: 3` and
  `aggregationMethod: "median"` on the timing assertions (LHCI's default
  aggregation is `optimistic`, verified in `@lhci/utils/src/assertions.js`).
  Single-run LHCI on a small runner is not a gate; median-of-3 is.
- Unused-JS potential saving on the logged-out shell: **173,137 B**
  (mobile run 1 audit) — consistent with phase-1 P1-01 (no code splitting;
  the whole app ships for the start view).
- The mobile LCP median (3.5–4.0 s) already exceeds the 2.5 s draft budget
  (see §4): the budget is aspirational for mobile on current HEAD, not a
  description of it. The desktop LCP median (0.70 s) passes comfortably.

## 4. Draft budgets — value, provenance, level

Levels: `error` = fails the PR; `warn` = reported, does not fail. Every
number below is either from phase-1 or derived from a measured value in
§2/§3. Nothing was invented. All are DRAFT until the first real baseline
lands (Playwright track) and Yi locks them in.

| Assertion | Value | Level (desktop / mobile) | Provenance |
|---|---|---|---|
| `largest-contentful-paint` | ≤ 2,500 ms | error / **warn** | Phase-1 §6.4: "LCP ≤ 2.5 s" (good-experience target). Mobile is warn because the measured mobile median (3.53 s over 3 runs) already breaches it on current HEAD — error-level would make the job red on day one with no regression. Promote to error when P1-01 lands or Yi re-decides the threshold. |
| `cumulative-layout-shift` | ≤ 0.1 | error / error | Phase-1 §6.4. Measured 0.0006–0.0007 — ~150× headroom. |
| `total-blocking-time` | ≤ 200 ms | warn / warn | Phase-1 §6.4. Downgraded from error: desktop TBT swung 2–517 ms across identical runs on this VM; error-level would be flaky, not a signal. |
| `first-contentful-paint` | ≤ 1,800 ms | warn / warn | Lighthouse "good" scoring threshold (not a phase-1 number — phase-1 set no FCP target). Desktop median 643 ms passes; mobile median 4,021 ms does not — recorded, not hidden. |
| `interactive` (TTI) | ≤ 5,000 ms | warn / warn | Provisional, no phase-1 source: 5 s usability line, to be confirmed or removed at lock-in. Desktop median 1,119 ms passes; mobile median 4,450 ms passes (narrowly). |
| `categories:performance` | ≥ 0.9 | warn / warn | LHCI convention, not phase-1. Measured desktop 0.74–1.00, mobile 0.73–0.96 — too noisy on this runner for error level. |
| `categories:accessibility` / `best-practices` / `seo` | ≥ 0.9 | warn / warn | LHCI convention. Measured a11y 0.95, BP 1.0, SEO 1.0. |
| `resource-summary:script:size` | ≤ 250,000 B | warn / warn | Derived: phase-1 measured JS gzip 234,483 B; HEAD local transfer 235,916 B. 250 KB = current + ~6% headroom: a tripwire against growth. The phase-1 transitional TARGET remains 150 KB gzip (§6.4) — current HEAD misses it (237 KB); the 150 KB target is the goal, the 250 KB budget is the alarm. Do not confuse the two. |
| `resource-summary:stylesheet:size` | ≤ 150,000 B | warn / warn | Derived: current CSS transfer 96,919 B (phase-1 gzip 99,591 B); 150 KB = current + ~55% headroom, catches CSS growth. Not a phase-1 target. |
| `resource-summary:total:size` | ≤ 400,000 B | warn / warn | Derived: phase-1 first-screen gzip ≈ 337 KB; 400 KB = measured + ~19% headroom. |

What the draft does NOT assert (deliberately): INP (lab cannot measure it —
real users only, see MONITORING.md M-4); per-view budgets beyond the home
page (hash views are in the URL list but logged-out, so their numbers are
shell numbers until the Playwright track adds authenticated runs).

## 5. How to run it (exact commands)

All commands run from `work-lhci/` unless noted. No repo checkout is touched.

```bash
# 0. Prerequisites: Node 22, and a Chrome binary. This VM:
export CHROME_PATH=$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome

# 1. Install the audit CLI (scratch only; never into the repo):
npm install @lhci/cli@0.14.0 --no-audit --no-fund
# (Already done in this work dir: node_modules/.bin/lhci --version => 0.14.0)

# 2. Build the portal from a scratch copy (NOT in the shared checkout):
#    repo-build/ already holds a HEAD 7e50086 copy + fresh dist-portal-web.
#    To rebuild: cd repo-build && PORTAL_BUILD_PROFILE=production \
#      VITE_PORTAL_COGNITO_LOGIN_ENABLED=true npm run build:portal:web

# 3. Serve the build at /web/ (vite preview honours base "/web/"):
cd repo-build
./node_modules/.bin/vite preview --config vite.portal-web.config.ts \
  --host 127.0.0.1 --port 4173 &
#    wait until curl -sf http://127.0.0.1:4173/web/ succeeds.

# 4. Collect + assert, desktop then mobile (from work-lhci/):
#    Assert MUST run right after its own collect, from .lighthouseci —
#    assert --lhr <other-folder> is broken in 0.14 (see §3.3.2).
./node_modules/.bin/lhci collect --config=lighthouserc.json
./node_modules/.bin/lhci assert --config=lighthouserc.json
mkdir -p .lhci-keep/desktop && cp .lighthouseci/lhr-*.json .lhci-keep/desktop/
./node_modules/.bin/lhci collect --config=lighthouserc.mobile.json
./node_modules/.bin/lhci assert --config=lighthouserc.mobile.json
mkdir -p .lhci-keep/mobile && cp .lighthouseci/lhr-*.json .lhci-keep/mobile/

# 5. Build the versioned baseline (medians per page+preset; delta if --previous):
mkdir -p .lhci-all baselines
cp .lhci-keep/desktop/lhr-*.json .lhci-keep/mobile/lhr-*.json .lhci-all/
node scripts/load-baseline.mjs --lhr-dir .lhci-all \
  --out baselines/load-baseline-<HEAD7>.json --head <HEAD> --source lhci-ci
#    With a previous baseline: add --previous baselines/load-baseline-<prev>.json
#    to get the deltaVsPrevious section. Without --out it prints to stdout.

# 6. Stop the preview server:
kill $(cat /tmp/vite-preview.pid)   # (pid file only if started as in load-audit.yml)
```

Notes:
- `lhci collect` always writes to `.lighthouseci/` and wipes it first — copy
  LHRs out after every collect (step 4 does this). `--output-dir` is ignored.
  `lhci assert` without `--lhr` reads `.lighthouseci/`; the `--lhr <folder>`
  form is broken in 0.14 (verified: 0 URLs) — assert immediately after its
  own collect, never from a copied folder.
- The `upload.target: temporary-public-storage` in both configs is inert
  unless `lhci upload` is run; the CI job never runs it (reports stay in
  GitHub artifacts).
- The vite preview server used for §3 (port 8933) is still running at the
  time of writing; stop it when done: `kill $(cat /tmp/vite-preview.pid)`.

## 6. CI wiring steps (done by this PR, except where noted)

1. Done by this PR (one PR, no production code): `lighthouserc.json`,
   `lighthouserc.mobile.json`, `scripts/load-baseline.mjs`,
   `.github/workflows/load-audit.yml` (from `load-audit.yml` in work-lhci/),
   `baselines/load-baseline-7e50086.json`, `docs/load-audit/REPORT.md`,
   `docs/load-audit/MONITORING.md`.
2. Decide the `@lhci/cli` install route: ad-hoc `npm install --no-save
   @lhci/cli@0.14.0` inside the job (current draft — zero `package.json`
   change) vs a pinned `devDependency` (more hermetic, touches
   `package.json` + lockfile). Recommend ad-hoc for the first landing.
3. Do NOT run `lhci upload` in CI (see §5). Artifacts via
   `actions/upload-artifact@v4`, 30-day retention (already in the draft).
4. First run will be against the PR branch's own build (preview), not
   production — that is the design. The job needs no secrets.
5. Expected runtime: 7 URLs × 3 runs × 2 presets = 42 Lighthouse runs;
   ~15–25 min on `ubuntu-latest` (measured 30–45 s per desktop run,
   30–35 s per mobile run here). If that is too slow for every PR, the
   fallback is `numberOfRuns: 1` on PRs + `numberOfRuns: 3` on a nightly
   `schedule` run — an open decision (§7, D-4).
6. First baseline JSON landed in this PR from the VM runs in §3
   (`baselines/load-baseline-7e50086.json`); a CI-generated baseline on main
   supersedes it when available. Pass `--previous` from the second run
   onward so deltas appear.

## 7. Open decisions needing Yi

- **D-1 — Deep-link fix (phase-1 LOAD-P1-05)**: `/web/<view>` is 404. The
  LHCI configs work around it with hash URLs, but users who bookmark or
  share `/web/orders` still hit 404. Options: (a) `vercel.json` fallback
  `/web/:path*` → `/web/` (or `/index.html`); (b) move from hash routing
  to path routing. Pick one — the monitoring plan assumes (a) or nothing
  changes; LHCI URLs do not depend on the choice.
- **D-2 — Budget lock-in**: the §4 table is DRAFT. In particular: mobile
  LCP error vs warn (measured median 3.5 s vs 2.5 s target), TBT error vs
  warn (run variance), and the TTI 5 s line (confirm or drop). Lock after
  the first real baseline lands (Playwright track) — do not lock on this
  VM's numbers alone.
- **D-3 — RUM go / no-go** (MONITORING.md §6, M-2): approve the lightweight
  `web-vitals` sampling proposal (own endpoint, 10% sampling, 100% errors,
  no PII, failure-isolated) or keep lab-only monitoring and accept that
  production reality stays invisible.
- **D-4 — CI runtime**: 42 Lighthouse runs per PR (~15–25 min) vs
  `numberOfRuns: 1` on PRs + full 3-run nightly baseline.
- **D-5 — `@lhci/cli` install route**: ad-hoc `--no-save` (draft) vs pinned
  `devDependency`.
- **D-6 — Production Lighthouse**: this VM cannot run Chrome against
  production (§3.2). If production lab scores are wanted, decide the
  environment (lucky/pc interactive Chrome, or a GitHub runner with
  internet). No action needed if preview-only lab coverage is accepted.

## 8. Blockers / caveats (plain)

- **Production LHCI on this VM: BLOCKED** — `ERR_TUNNEL_CONNECTION_FAILED`
  for Chrome through the egress proxy (§3.2). No production scores, no
  fabrication. The local-preview results above are the substitute, labelled
  as such.
- **No execution risk check was triggered** by this track (no repo edits, no
  PR, no deploy, no secrets touched). Nothing to report on that front.
- **Shared checkout untouched**: all reads were read-only; the only build
  happened in the scratch `repo-build/` copy. The `dist-portal-web` inside
  the shared checkout was not rebuilt or modified.
- **Baseline is thin**: home page only, logged-out shell, n=2 file-backed
  runs per preset (plus 2 observed-but-unfiled runs). It seeds the format;
  it is not a releasable performance claim. The Playwright track owns the
  authenticated views, the scenario matrix, and the first full baseline.
- **Numbers will move on real hardware**: the VM's 1.5 shared CPUs make TBT
  and mobile LCP noisy (§3.4). CI on `ubuntu-latest` (2–4 vCPU) should be
  steadier, but the first CI baseline — not this VM's — is the reference.
