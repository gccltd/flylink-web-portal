// Opt-in two-checkout smoke test. No live pages, third-party code or ad hits.
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "vite";
import { chromium } from "playwright-core";

const mobileRoot = process.env.PORTAL_MOBILE_SOURCE;
assert.ok(mobileRoot, "Set PORTAL_MOBILE_SOURCE to a local mobile Portal source checkout.");
async function bundle(root, entry, binding = "false") {
  const result = await build({
    root, configFile: false, envFile: false, envPrefix: [], logLevel: "silent",
    define: { "import.meta.env.VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED": JSON.stringify(binding) },
    build: { write: false, lib: { entry: path.resolve(root, entry), formats: ["iife"], name: "measurement" } },
  });
  return (Array.isArray(result) ? result[0] : result).output[0].code;
}
const sources = {
  web: await bundle(process.cwd(), "src/features/ads-gtag.ts"),
  bound: await bundle(process.cwd(), "src/features/ads-gtag.ts", "true"),
  mobile: await bundle(mobileRoot, "src/ads-measurement.mjs"),
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  const context = await browser.newContext({ offline: true, serviceWorkers: "block" });
  const unexpected = [];
  await context.route("**/*", route => {
    const request = route.request();
    if (request.isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: "<!doctype html><head></head>" });
    if (request.resourceType() === "script" && new URL(request.url()).hostname === "www.googletagmanager.com") {
      return route.fulfill({ contentType: "text/javascript", body: "/* offline queue only */" });
    }
    unexpected.push(request.resourceType());
    return route.abort();
  });
  const page = await context.newPage();
  async function visit(surface, hostname, orderRef) {
    await page.goto(`https://${hostname}.flinkvpn.com/${surface}/`);
    await page.addScriptTag({ content: sources[surface] });
    return page.evaluate(({ surface, orderRef }) => {
      const ads = window.measurement;
      const order = {
        orderRef, status: "credited", providerOrderRef: "provider", walletOperationRef: "operation",
        walletLotRef: "lot", expectedPaidCoinUnits: 100, amountMinor: 1234, currencyExponent: 2,
        currency: "CNY", adapterKey: "xsd_v1", paymentMethod: "wechat_pay",
      };
      if (surface === "mobile") {
        ads.saveAdsConsent(localStorage, "accepted");
        const reporter = ads.portalAdsMeasurement();
        reporter.enable();
        reporter.reportConversion(order);
        reporter.reportConversion(order);
      } else {
        document.cookie = "gccwebos-ad-user-data-consent-v1=v1.granted; Path=/";
        ads.trackAdsPurchase(order, "synthetic");
        ads.trackAdsPurchase(order, "synthetic");
      }
      return Array.from(window.dataLayer ?? [], args => Array.from(args))
        .filter(args => args[0] === "event" && args[2].value !== undefined)
        .map(args => args[2]);
    }, {surface, orderRef});
  }
  for (const [first, second] of [["mobile", "web"], ["web", "mobile"]]) {
    const id = "test_" + first;
    const hits = await visit(first, "portal", id);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].value, 12.34);
    assert.equal(hits[0].currency, "CNY");
    assert.equal(hits[0].transaction_id, id);
    assert.equal((await visit(second, "portal", id)).length, 0);
  }
  assert.equal((await visit("bound", "portal", "test_unknown_consent")).length, 0,
    "A click-binding build must wait for a matching account grant");
  const [mobile] = await visit("mobile", "mobile", "test_separate");
  const [web] = await visit("web", "web", "test_separate");
  assert.ok(mobile?.send_to && mobile.send_to === web?.send_to, "Default Ads actions differ");
  assert.ok(mobile.transaction_id && mobile.transaction_id === web.transaction_id, "Order IDs differ");
  assert.deepEqual(unexpected, []);
  console.log("PASS offline Chromium: both same-origin orders deduped, separate origins match action + order.");
} finally {
  await browser.close();
}
