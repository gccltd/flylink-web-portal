// Shared helpers: real-browser performance metrics via PerformanceObserver.
// FCP/LCP/CLS/TBT are measured in the page, not estimated from curl.
import type { Page } from '@playwright/test';

export type ViewMetrics = {
  view: string;
  project: string;
  url: string;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number;
  longTasks: number;
  domContentLoadedMs: number | null;
  loadMs: number | null;
  ttfbMs: number | null;
  requests: number;
  failedRequests: number;
  jsBytes: number;
  cssBytes: number;
  imgBytes: number;
  otherBytes: number;
  totalBytes: number;
  jsRequests: number;
  cssRequests: number;
  imgRequests: number;
  pageErrors: string[];
};

export async function installPerfObservers(page: Page) {
  await page.addInitScript(() => {
    (window as any).__pwPerf = { lcp: null as number | null, cls: 0, longTasks: [] as number[] };
    try {
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.entryType === 'largest-contentful-paint') (window as any).__pwPerf.lcp = e.startTime;
        }
      });
      po.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch { /* ignore */ }
    try {
      const po2 = new PerformanceObserver((list) => {
        for (const e of list.getEntries() as any[]) {
          if (!e.hadRecentInput) (window as any).__pwPerf.cls += e.value;
        }
      });
      po2.observe({ type: 'layout-shift', buffered: true });
    } catch { /* ignore */ }
    try {
      const po3 = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) (window as any).__pwPerf.longTasks.push(e.duration);
      });
      po3.observe({ type: 'longtask', buffered: true });
    } catch { /* ignore */ }
  });
}

export async function collectMetrics(page: Page, view: string, project: string): Promise<ViewMetrics> {
  const data = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const perf = (window as any).__pwPerf ?? { lcp: null, cls: 0, longTasks: [] };
    const longTasks: number[] = perf.longTasks ?? [];
    // TBT: sum of blocking time (duration - 50ms) over long tasks.
    const tbt = longTasks.reduce((s, d) => s + Math.max(0, d - 50), 0);
    const byType = { js: 0, css: 0, img: 0, other: 0, jsN: 0, cssN: 0, imgN: 0 };
    let total = 0;
    for (const r of resources) {
      const bytes = r.transferSize || r.encodedBodySize || 0;
      total += bytes;
      const name = r.name;
      if (name.endsWith('.js') || r.initiatorType === 'script') { byType.js += bytes; byType.jsN++; }
      else if (name.endsWith('.css') || r.initiatorType === 'css' || r.initiatorType === 'link') { byType.css += bytes; byType.cssN++; }
      else if (r.initiatorType === 'img' || /\.(png|webp|jpg|jpeg|svg|ico|gif)(\?|$)/.test(name)) { byType.img += bytes; byType.imgN++; }
      else byType.other += bytes;
    }
    return {
      fcpMs: fcp ? Math.round(fcp.startTime) : null,
      lcpMs: perf.lcp !== null ? Math.round(perf.lcp) : null,
      cls: Math.round(perf.cls * 10000) / 10000,
      tbtMs: Math.round(tbt),
      longTasks: longTasks.length,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      ttfbMs: nav ? Math.round(nav.responseStart) : null,
      jsBytes: byType.js, cssBytes: byType.css, imgBytes: byType.img, otherBytes: byType.other,
      totalBytes: total, jsRequests: byType.jsN, cssRequests: byType.cssN, imgRequests: byType.imgN,
    };
  });
  return { view, project, url: page.url(), ...data, requests: 0, failedRequests: 0, pageErrors: [] };
}
