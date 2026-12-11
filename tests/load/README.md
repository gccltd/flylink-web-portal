# Load-state tests (Phase 2, track A)

Vitest load-state + network-mock tests for the FlyLink web portal. No
production code was changed for these tests; they only ADD files under
`tests/load/`. All network is mocked (`vi.fn` fetch / mocked clients) —
no real network, no real payments.

## Run

```sh
npx vitest run tests/load
```

Full suite (as in `npm test`, minus the node --test proxy script):

```sh
npx vitest run
```

## Files

| File | What it pins |
|---|---|
| `load-views-navigation.test.ts` | Real view inventory from `portal-browser-session.ts` (`VIEWS`): `start, dashboard, usage, marketplace, orders, wallet, referrals, profile, settings, support` — hash `#portal=<view>`, orders filters, legacy `profile=` param. |
| `load-wallet-client.test.ts` | Wallet read client: success / empty (`not_created`, zero ledger) / malformed (balance mismatch, extra field, out-of-order + duplicate ledger) / error codes / **15 s timeout** / no in-flight merge. |
| `load-referral-client.test.ts` | Referral client: success / empty (ineligible, zero activity) / malformed / error codes (incl. retryable vs not) / **15 s timeout** / caller abort / no in-flight merge. |
| `load-commerce-client.test.ts` | Commerce client (marketplace + coin orders): success / empty / malformed / error codes / **NO TIMEOUT — hung reads stay pending past 60 s** (P1-02 evidence) / no in-flight merge. |
| `load-http-business-timeout.test.ts` | Generic portal HTTP business reads (`fetchSecurityState`, `fetchCurrentResource`, `fetchPaymentOrders`, `fetchCurrentState`): mapping + **NO TIMEOUT past 60 s**; the serial security call failing hydration on 503 (P1-04 path). |
| `load-wallet-read-model.test.tsx` | Wallet read-model hook: loading / ready / empty / unavailable / error / retry / recovery-with-preserved-value / session-invalid / single-flight dedup / load-more guard / hidden-tab pause / inactive state. |
| `load-wallet-panel.test.tsx` | Wallet panel rendering per read-model phase, incl. retry wiring and load-more states. |
| `load-orders-panel.test.tsx` | Orders panel: loading (skeleton/`data-loading`) / ready / empty / error + retry / non-retryable (no retry) / session-invalid / duplicate-orderRef + non-array malformed guards / load-more + cursor guard / recharge-source failure + retry. |
| `load-referral-panel.test.tsx` | Referral panel: loading / ready / unavailable (`not_found`, no client) / error + retry / non-retryable (no retry) / session-expired text / ineligible / focus duplicate guard / **real-client 15 s timeout surfacing as panel error**. |
| `load-profile-security.test.tsx` | Profile / account & security panel per security state (bound / unbound / pending / error / password set or not). |

## Behaviour pins (read before "fixing" a failure)

Several tests deliberately assert the CURRENT behaviour, including
shortcomings — they are evidence, not approval:

- Commerce client and the generic portal HTTP business reads have **no
  timeout**: hung requests stay pending past 60 s. If a timeout is ever
  added, update those tests deliberately (they will fail loudly).
- Wallet / referral clients have **no in-flight merge**; dedup lives in
  the read-model hook (wallet) and the panel (referrals). The client
  tests assert the double-fetch honestly.
- `fetchCurrentState` (legacy path) awaits the security read serially:
  a 503 there rejects the whole hydration instead of degrading.

## What is NOT covered here (needs a browser — Playwright track)

- Full-page load states of `UserPortalPage` (5,804 lines): the mount
  hydration chain (session → state/resource → orders) is only covered
  at the HTTP-client level, not as a rendered page.
- `start` (guide), `usage`, `settings`, `support`, `dashboard` views:
  no per-view load-state unit surface exists (dashboard cards render
  from already-hydrated state; guide/settings/support are largely
  static); their loading behaviour needs browser timing.
- Real timings: FCP / LCP / CLS / TBT, Slow 4G, view-switch cancellation
  of in-flight requests, focus-refresh storms — none observable in jsdom.
- The registration page (`UserRegistrationPage`) load states.
