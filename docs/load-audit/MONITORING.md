# FlyLink Web Portal — long-term load & reliability monitoring plan

Status: DRAFT for Yi's review. No code, no service, no spending is committed
by this document. It is the assessment + proposal half of load-test track C;
implementation is a separate, separately approved step.

## 1. What exists today (assessed 2026-12-11)

| Capability | State | Evidence |
|---|---|---|
| Client-side performance measurement (FCP/LCP/CLS/INP/TBT) | NONE | Phase-1 audit §1/§3: zero `lighthouse`/`playwright`/`web-vitals`/`performance.mark` references anywhere in repo, scripts, or CI |
| Client-side JS error reporting | NONE | `console.*` hits in src: 0 (phase-1 §3.6); no error-reporting SDK, no `window.onerror`/`unhandledrejection` handler found |
| Client-side API failure visibility | NONE (client) | Failures surface only as UI error states; nothing is counted or shipped anywhere |
| Server-side API observability | EXISTS — Worker logs + tick system | Phase-1 §6.5: "Worker 侧已有日志/tick 体系". Server sees every proxied `/api/portal/*` call, its status, and its latency. This is the only working leg today. |
| CI load regression gate | DRAFT (this track) | `lighthouserc.json` + `lighthouserc.mobile.json` + `.github/workflows/load-audit.yml` (installed in the repo by this PR), budgets DRAFT |
| Synthetic uptime check | NOT CONFIRMED | No uptime monitor was found in the repo; whether Vercel/Cloudflare already alerts on `web.flinkvpn.com` downtime is an open question (see §6, item M-1) |

Consequence: today a slowdown, a JS exception, or a failing API is invisible
until a user reports it. The lab gate (LHCI) catches regressions in PRs; it
cannot see production reality — real devices, real networks, logged-in
sessions, or the Worker side. That gap is what this plan closes.

## 2. What to monitor (coverage matrix)

| # | Signal | Why it matters here | Source | Cadence |
|---|---|---|---|---|
| M-1 | Page load time (navigation → load / → LCP) | The headline number Yi cares about ("seconds to usable") | RUM (§3) + LHCI lab (§4) | continuous (RUM), per-PR (lab) |
| M-2 | FCP / LCP | First paint vs largest paint; LCP is the budget metric (≤ 2.5 s target) | RUM + lab | continuous / per-PR |
| M-3 | CLS | Layout-shift regressions (currently ~0.0006, excellent — watch it stay there) | RUM + lab | continuous / per-PR |
| M-4 | INP (Interaction to Next Paint) | Lab cannot measure it (needs real interaction); the only true responsiveness signal | RUM ONLY | continuous |
| M-5 | TBT / long tasks | Lab proxy for main-thread blocking; RUM longtask entries as the field equivalent | lab + RUM (longtask) | per-PR / continuous |
| M-6 | JS errors (uncaught exceptions, unhandled rejections) | A white screen is usually a JS error, not a slow load | RUM error beacon | continuous |
| M-7 | API failure rate (per endpoint group: session / wallet / orders / marketplace / referrals / security) | Phase-1 P1-02/P1-04: business APIs have no timeout and one (security/current) may 503 — failures must be counted, not guessed | Worker logs (primary) + RUM fetch-failure beacon (secondary) | continuous |
| M-8 | API latency P50 / P95 (per endpoint group) | Distinguishes "portal slow" from "Worker slow"; P95 is the number that matches user complaints | Worker logs (primary — server timing is authoritative) | continuous |
| M-9 | Image failure rate (failed `<img>` / background loads) | Phase-1 P2-02/P2-03: heavy guide PNGs, lazy hero image; a failed image is a visible hole | RUM error beacon (resource errors) | continuous |
| M-10 | Route-switch time (hash view change → new view painted) | The portal is a hash SPA: view switches are the real navigation. Phase-1 P2-07 (no scroll reset — now fixed at HEAD 7e50086) shows switches are a product surface, not free | RUM (performance.mark around view change + longtask) | continuous |
| M-11 | White-screen detection (root empty after N s / JS bundle failed to load) | Phase-1 P0 was "not confirmed, not excluded": the scariest failure has no detector today | RUM heartbeat + synthetic check (§3.4) | continuous |
| M-12 | Browser differences (Chrome / Safari / Edge / in-app WebViews, desktop vs mobile) | LHCI only covers Chromium. Safari/WebView quirks (e.g. iOS `viewport-fit`, 100vh) are invisible to it | RUM dimensions (UA family, form factor) | continuous |
| M-13 | Per-version trends (metric vs HEAD / release) | A regression must be attributable to a release, not to "the internet got slower" | RUM `version` dimension + lab baselines keyed by HEAD | continuous |

Out of scope for this plan (not load/reliability): business metrics
(signups, purchases), ad attribution, and any user-identifying analytics.

## 3. Proposed approach — no new paid service

Principle: reuse what exists (Worker logs, Vercel hosting, GitHub CI);
add one small, self-owned telemetry path; buy nothing.

### 3.1 RUM: lightweight `web-vitals` sampling to our own endpoint

- **Library**: `web-vitals` (Google, ~2 KB gz, no SDK, no cookies). Add as a
  dependency only when Yi approves the RUM step; it is NOT added by this track.
- **What is collected per page view (sampled, see §3.2)**:
  `FCP, LCP, CLS, INP, TBT-approx (longtask count/duration), JS error count,
  failed-resource count, route-switch durations, page URL path+hash-view
  (e.g. `#portal=orders` — view name only, no query values), form factor
  (desktop/mobile), browser family, portal version (build HEAD), and a
  random sample id. No user ids, no session refs, no tokens, no IP storage
  beyond what the Worker log already keeps, no request/response bodies.`
- **Endpoint**: a new Worker route (e.g. `POST /api/portal/telemetry/v1/rum`)
  that validates shape, drops anything oversized or malformed, and appends
  to the existing Worker log/tick pipeline — no new database, no new vendor.
  If the Worker team prefers, the same payload can go to the existing
  `/api/portal-proxy` path with a dedicated sub-route; the decision is
  implementation detail, not this plan's call.
- **Transport**: `navigator.sendBeacon` with a `fetch(keepalive: true)`
  fallback; fire-and-forget, one small POST per sampled view (~<1 KB).
- **Sampling**: 10% of page views by default (random, client-side), 100% for
  error events (a JS error or white-screen detection always reports, because
  errors are rare and each one matters). Sampling rate is a constant in one
  place so it can be raised to 100% during an incident and lowered if the
  Worker log volume ever becomes a concern. Sampling must be documented in
  every dashboard: "RUM numbers are sampled, n = …".
- **Failure isolation (hard rule)**: the RUM code must never break the page.
  - All collection wrapped in try/catch; any throw is swallowed.
  - Beacon failure (network down, endpoint 5xx) is silent — no retry loop,
    no user-visible effect, no console spam.
  - The collector loads after first paint (dynamic `import()`), never in the
    critical path; if it fails to load, the portal works exactly as today.
  - No `await` on telemetry anywhere in business code; no telemetry call
    inside a render path.
- **Privacy**: no PII by construction (see the field list above). The beacon
  carries no cookie/session header beyond what the browser attaches to a
  same-origin POST by default — and the endpoint must ignore it. Review the
  payload shape in the RUM PR before it ships; that review is the privacy
  gate for this plan.

### 3.2 Lab vs real-user data — kept separate, always

| | Lab (LHCI) | Real-user (RUM) |
|---|---|---|
| What it measures | One device, one network, logged-out shell, synthetic | All devices/networks, logged-in sessions, real usage |
| Where it lives | `baselines/load-baseline-<HEAD>.json` in the repo + CI artifacts | Worker logs / tick aggregates (server side) |
| What it is used for | PR gate: "did this change slow the shell?" | Trend + alerting: "are real users slower this week? is mobile worse?" |
| Never | Never compared numerically to RUM (different populations) | Never used to gate a PR |

A dashboard (or a weekly generated summary — see §5) shows both series side
by side with their provenance labelled. Any report that mixes them without
labelling the source is wrong.

### 3.3 Server side: use the Worker logs for M-7 / M-8 (no new code)

- API failure rate and P50/P95 per endpoint group come from the Worker logs
  that already exist. The work is aggregation, not instrumentation: a
  periodic (e.g. hourly) aggregation over the log/tick stream, grouped by
  endpoint group and status class (2xx / 4xx / 5xx / timeout), emitting P50
  and P95 latency per group.
- The portal's own client-side fetch failures (network-level: DNS, TLS,
  aborted) are invisible to the Worker — those come from the RUM beacon
  (§3.1) as a secondary count, labelled "client-observed, server-unseen".

### 3.4 White-screen detection (M-11)

Two layers, both cheap:
1. **Client heartbeat**: after load, a `setTimeout` (e.g. 8 s) checks
   `document.getElementById('root').children.length === 0`; if the root is
   still empty, send one error beacon (`white_screen`, with the failing
   stage if known: bundle load error vs JS exception vs API hang) and stop.
   Runs once per view; zero cost when the page renders.
2. **Synthetic check**: the existing LHCI CI job already loads the home page
   in a real browser per PR. For production, a lightweight scheduled check
   (GitHub Actions `schedule`, e.g. every 15 min, hitting the public home
   page with curl and asserting HTTP 200 + the expected JS asset hash in the
   HTML) catches "site down / wrong bundle" without a browser. A full
   browser-based synthetic on production is a later decision, not this plan.

### 3.5 Route-switch timing (M-10)

- The portal already centralises view changes in `usePortalNavigation`
  (`setActiveView` / `navigatePortalView`). A `performance.mark` before the
  state change and a `requestAnimationFrame`-after-paint mark after it gives
  switch duration with no new architecture. This is the only RUM item that
  touches product code, and it is two marks + one measure — keep it that small.

## 4. Alerting (proposed thresholds — DRAFT, to be set from the first month of RUM data)

No alert threshold is set from theory. The first 30 days of RUM run in
"observe only" mode; thresholds are then set from the observed P50/P95 and
approved by Yi. The intended alert set, once baselined:

- JS error rate: sudden spike vs trailing 7-day baseline (not an absolute %).
- API 5xx rate per endpoint group: any sustained > 1% over 15 min (to be
  confirmed against real baseline).
- LCP P75 (mobile, real users): worse than the agreed budget (2.5 s target,
  pending lock-in — see REPORT.md §4).
- White-screen beacons: any occurrence pages Yi (it means a user saw nothing).
- Synthetic check: 2 consecutive failures = page.

Alert delivery: reuse whatever channel Yi already uses for production
incidents (do not invent a new one here). If there is no such channel today,
that is a gap to name, not to fill silently inside this plan.

## 5. Reporting rhythm (proposed)

- **Per PR**: LHCI job output + baseline JSON (lab only). No RUM in PRs.
- **Weekly (automated, no meeting)**: one short generated summary — lab
  baseline trend (last 4 HEADs), RUM P50/P75/P95 for LCP/INP/CLS, API
  failure rate + P95 per endpoint group, JS error count, white-screen count.
  Generated from Worker log aggregates + baseline files; a script, not a
  manual report.
- **Monthly**: review the alert thresholds against the new data; adjust only
  with Yi's nod. Budgets (lab) and alert thresholds (RUM) change only here,
  never silently inside a PR.

## 6. Open decisions (need Yi)

- **M-1**: Is there already an uptime/downtime alert for `web.flinkvpn.com`
  (Vercel/Cloudflare/other)? If yes, name it and this plan drops the
  synthetic-check item; if no, approve the 15-min curl check.
- **M-2**: Approve the RUM approach in principle (own endpoint, 10%
  sampling, 100% errors, no PII, failure-isolated) — or reject RUM entirely
  and keep lab-only monitoring (accepted cost: production reality stays
  invisible).
- **M-3**: Where do RUM aggregates live and who reads them — extend the
  existing Worker log/tick pipeline (proposed), or a separate small store?
  No new paid service either way.
- **M-4**: Alert channel: which existing channel should production load
  alerts go to, and who is on call for them?
- **M-5**: Budget lock-in (REPORT.md §4) — the lab budgets and the RUM
  alert thresholds are set from the same baseline conversation; lock them
  together, not separately.

## 7. What this plan deliberately does NOT propose

- No third-party RUM/APM vendor (no Sentry/Datadog/New Relic/etc.) — cost
  and data-sovereignty reasons; the Worker already sees the API side.
- No session replay, no heatmaps, no user-level tracking.
- No performance budget enforced on RUM data in CI (RUM is a trend/alert
  signal, not a PR gate).
- No change to any production code, route, or header in this track.
