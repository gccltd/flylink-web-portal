#!/usr/bin/env node
/**
 * load-baseline.mjs — build a versioned load-performance baseline from
 * Lighthouse (LHCI) and/or Playwright JSON output.
 *
 * FlyLink Web Portal load-test, track C (Lighthouse CI). Installed in the
 * repo as scripts/load-baseline.mjs (see docs/load-audit/REPORT.md).
 *
 * Usage:
 *   node scripts/load-baseline.mjs \
 *     --lhr-dir .lighthouseci \
 *     --out baselines/load-baseline-7e50086.json \
 *     --head 7e50086 \
 *     [--previous baselines/load-baseline-<prev>.json] \
 *     [--playwright tests/load/results.json] \
 *     [--source lhci-local-preview]
 *
 * Inputs:
 *   --lhr-dir    directory of Lighthouse Result JSON files (lhr-*.json,
 *                as written by `lhci collect`; one file per run per URL).
 *                Files are grouped by (finalUrl, preset): the preset is
 *                read from configSettings.formFactor ('desktop' | 'mobile').
 *                Metrics are the MEDIAN across runs of the same page+preset.
 *   --playwright optional Playwright JSON reporter output. Each test whose
 *                title contains a URL (or whose `location.file` is a load
 *                spec) contributes its `measurements` attachment if present;
 *                otherwise only the test duration is recorded. Playwright
 *                results are stored under `pages[].playwright` and never
 *                overwrite Lighthouse numbers.
 *   --previous   previous baseline JSON; when given, a `deltaVsPrevious`
 *                section is computed per page+preset per metric.
 *
 * Output (versioned baseline JSON):
 *   {
 *     "schemaVersion": 1,
 *     "version": "<HEAD short sha, --head>",
 *     "head": "<full sha if known, else --head>",
 *     "date": "<ISO 8601 UTC>",
 *     "source": "<--source, e.g. lhci-local-preview | lhci-ci>",
 *     "environment": { "node": "...", "lhci": "<@lhci/cli version if known>" },
 *     "pages": {
 *       "<finalUrl>": {
 *         "preset": "desktop" | "mobile",
 *         "runs": <n>,
 *         "fcpMs": <median>, "lcpMs": <median>, "cls": <median>,
 *         "tbtMs": <median>, "ttiMs": <median>, "speedIndexMs": <median>,
 *         "requests": <median count>,
 *         "jsBytes": <median transfer>, "cssBytes": <median transfer>,
 *         "imageBytes": <median transfer>, "totalBytes": <median transfer>,
 *         "loadTimeMs": <median interactive/TTI — see note below>
 *       }, ...
 *     },
 *     "deltaVsPrevious": null | { "<url>": { "<metric>": {"from":..,"to":..,"delta":..,"pct":..} } },
 *     "previousBaseline": "<path or null>"
 *   }
 *
 * Notes:
 * - loadTimeMs is Lighthouse `interactive` (Time to Interactive). It is the
 *   closest lab analogue to "page usable", and is labelled as such; it is
 *   NOT a wall-clock navigation timing. Real-user load time comes from RUM
 *   (see MONITORING.md) and is kept in a separate series.
 * - Bytes are `transferSize` (wire bytes, gzip/brotli as served), not
 *   decoded resource size. jsBytes/cssBytes/imageBytes/totalBytes come from
 *   the `resource-summary` audit; totalBytes is the audit's `total`.
 * - A page with zero usable runs is omitted and listed in `warnings`.
 * - Exit code 0 on success (this script never fails the build by itself;
 *   budget enforcement is `lhci assert`'s job, see load-audit.yml).
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";

const NUMERIC_AUDITS = {
  fcpMs: "first-contentful-paint",
  lcpMs: "largest-contentful-paint",
  cls: "cumulative-layout-shift",
  tbtMs: "total-blocking-time",
  ttiMs: "interactive",
  speedIndexMs: "speed-index",
};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const eq = key.indexOf("=");
    if (eq !== -1) out[key.slice(0, eq)] = key.slice(eq + 1);
    else out[key] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return out;
}

function median(values) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function resourceBytes(audit, type) {
  if (!audit || !audit.details || !Array.isArray(audit.details.items)) return null;
  const row = audit.details.items.find((i) => i.resourceType === type);
  return row ? row.transferSize : null;
}

/** Extract the per-run metric row from one Lighthouse Result object. */
function rowFromLhr(lhr) {
  const a = lhr.audits || {};
  const row = { url: lhr.finalUrl || lhr.requestedUrl || "unknown", preset: "unknown" };
  const formFactor = lhr.configSettings && lhr.configSettings.formFactor;
  if (formFactor === "desktop" || formFactor === "mobile") row.preset = formFactor;
  for (const [field, auditId] of Object.entries(NUMERIC_AUDITS)) {
    row[field] = a[auditId] && typeof a[auditId].numericValue === "number" ? a[auditId].numericValue : null;
  }
  row.requests = a["network-requests"] && a["network-requests"].details
    ? a["network-requests"].details.items.length : null;
  row.jsBytes = resourceBytes(a["resource-summary"], "script");
  row.cssBytes = resourceBytes(a["resource-summary"], "stylesheet");
  row.imageBytes = resourceBytes(a["resource-summary"], "image");
  row.totalBytes = resourceBytes(a["resource-summary"], "total");
  row.loadTimeMs = row.ttiMs; // TTI is the lab analogue of "usable"; see header note.
  return row;
}

function readLhrDir(dir, warnings) {
  if (!dir || !existsSync(dir)) {
    if (dir) warnings.push(`lhr-dir not found, skipped: ${dir}`);
    return [];
  }
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const rows = [];
  for (const f of files) {
    try {
      const lhr = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
      if (!lhr.audits) { warnings.push(`not an LHR, skipped: ${f}`); continue; }
      rows.push(rowFromLhr(lhr));
    } catch (e) {
      warnings.push(`unparseable LHR, skipped: ${f} (${e.message})`);
    }
  }
  return rows;
}

/**
 * Playwright JSON reporter shape: { suites: [...] } with nested suites/specs
 * and `tests[].results[].attachments`. A load spec may attach a
 * `measurements.json` attachment with the same metric fields as a baseline
 * page row. Anything without that attachment contributes only its duration.
 */
function readPlaywright(file, warnings) {
  if (!file) return {};
  if (!existsSync(file)) { warnings.push(`playwright file not found, skipped: ${file}`); return {}; }
  let report;
  try { report = JSON.parse(readFileSync(file, "utf8")); } catch (e) {
    warnings.push(`unparseable Playwright report, skipped: ${file} (${e.message}`); return {};
  }
  const pages = {};
  const walkSuites = (suites) => {
    for (const suite of suites || []) {
      for (const spec of suite.specs || []) {
        const title = [suite.title, spec.title].filter(Boolean).join(" / ");
        for (const test of spec.tests || []) {
          for (const result of test.results || []) {
            const att = (result.attachments || []).find((x) => x.name === "measurements.json");
            let m = null;
            if (att && att.body) {
              try { m = JSON.parse(Buffer.from(att.body, "base64").toString("utf8")); } catch { m = null; }
            }
            const key = (m && m.url) || title;
            pages[key] = pages[key] || { runs: 0, durationsMs: [] };
            pages[key].runs += 1;
            if (typeof result.duration === "number") pages[key].durationsMs.push(result.duration);
            if (m) Object.assign(pages[key], m);
          }
        }
      }
      walkSuites(suite.suites);
    }
  };
  walkSuites(report.suites);
  return pages;
}

function gitHead() {
  try { return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(); } catch { return null; }
}

function deltaFor(prev, next) {
  const out = {};
  const fields = ["fcpMs", "lcpMs", "cls", "tbtMs", "ttiMs", "speedIndexMs", "requests", "jsBytes", "cssBytes", "imageBytes", "totalBytes", "loadTimeMs"];
  for (const [url, nextPage] of Object.entries(next)) {
    const prevPage = prev && prev[url];
    if (!prevPage) { out[url] = { note: "new page (no previous baseline)" }; continue; }
    out[url] = {};
    for (const f of fields) {
      const from = prevPage[f], to = nextPage[f];
      if (typeof from !== "number" || typeof to !== "number") continue;
      const d = to - from;
      out[url][f] = { from, to, delta: Math.round(d * 1000) / 1000, pct: from === 0 ? null : Math.round((d / from) * 10000) / 100 };
    }
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const warnings = [];
  const head = args.head || gitHead() || "unknown";
  const version = head === "unknown" ? "unknown" : head.slice(0, 7);

  const rows = readLhrDir(args["lhr-dir"], warnings);
  const byPage = new Map();
  for (const r of rows) {
    const key = `${r.preset}::${r.url}`;
    if (!byPage.has(key)) byPage.set(key, []);
    byPage.get(key).push(r);
  }

  const pages = {};
  for (const [key, group] of byPage) {
    const [, url] = key.split(/::(.*)/s);
    const preset = group[0].preset;
    const page = { preset, runs: group.length };
    for (const field of [...Object.keys(NUMERIC_AUDITS), "requests", "jsBytes", "cssBytes", "imageBytes", "totalBytes", "loadTimeMs"]) {
      page[field] = median(group.map((g) => g[field]));
    }
    if (page.lcpMs === null && page.fcpMs === null) {
      warnings.push(`page produced no timing values, omitted: ${url} (${preset})`);
      continue;
    }
    pages[url] = page;
  }

  // Playwright results attach alongside, keyed by URL when the spec provides
  // one, else by suite/spec title. They never overwrite Lighthouse numbers.
  const pw = readPlaywright(args.playwright, warnings);
  for (const [key, p] of Object.entries(pw)) {
    const target = pages[key] || (pages[key] = { preset: "playwright", runs: 0 });
    target.playwright = {
      runs: p.runs,
      medianDurationMs: median(p.durationsMs),
      ...(p.fcpMs !== undefined ? { fcpMs: p.fcpMs, lcpMs: p.lcpMs, cls: p.cls, tbtMs: p.tbtMs } : {}),
    };
    if (target.runs === 0) target.runs = p.runs;
  }

  let previous = null;
  let delta = null;
  if (args.previous) {
    if (!existsSync(args.previous)) {
      warnings.push(`previous baseline not found, delta skipped: ${args.previous}`);
    } else {
      try {
        previous = JSON.parse(readFileSync(args.previous, "utf8"));
        delta = deltaFor(previous.pages || {}, pages);
      } catch (e) {
        warnings.push(`previous baseline unparseable, delta skipped: ${e.message}`);
      }
    }
  }

  let lhciVersion = null;
  try {
    const pkg = JSON.parse(readFileSync(new URL("../node_modules/@lhci/cli/package.json", import.meta.url), "utf8"));
    lhciVersion = pkg.version;
  } catch { /* lhci not installed next to this script; version stays null */ }

  const baseline = {
    schemaVersion: 1,
    version,
    head,
    date: new Date().toISOString(),
    source: args.source || "lhci-local-preview",
    environment: { node: process.version, lhci: lhciVersion },
    pages,
    deltaVsPrevious: delta,
    previousBaseline: args.previous || null,
    warnings,
  };

  if (!args.out) {
    process.stdout.write(JSON.stringify(baseline, null, 2) + "\n");
    return;
  }
  writeFileSync(args.out, JSON.stringify(baseline, null, 2) + "\n", "utf8");
  console.log(`baseline written: ${args.out} (${Object.keys(pages).length} page(s), ${rows.length} LHR run(s))`);
  if (warnings.length) for (const w of warnings) console.log(`warning: ${w}`);
}

main();
