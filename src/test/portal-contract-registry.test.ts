import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PORTAL_WRITE_PATHS } from "../features/user-portal/portal-cognito-auth";

const root = path.resolve(__dirname, "../..");
const registry = JSON.parse(
  readFileSync(path.join(root, "docs/portal-contract-registry.json"), "utf8"),
) as { reads: string[]; writes: string[] };
const proxy = readFileSync(path.join(root, "api/portal-proxy.js"), "utf8");

function proxyReadPatterns(): RegExp[] {
  const block = proxy.slice(
    proxy.indexOf("const BFF_READABLE_PATHS"),
    proxy.indexOf("const BFF_WRITE_PATHS"),
  );
  return block.split("\n")
    .map((line) => line.trim().replace(/,$/, ""))
    .filter((line) => line.startsWith("/^") && line.endsWith("/u"))
    .map((literal) => new RegExp(literal.slice(1, -2), "u"));
}

function proxyWritePaths(): string[] {
  const block = proxy.slice(
    proxy.indexOf("const BFF_WRITE_PATHS"),
    proxy.indexOf("const BFF_READ_QUERY_PARAMS"),
  );
  return [...block.matchAll(/"(\/api\/write\/v1\/[^"]+)"/g)].map((m) => m[1]);
}

describe("portal contract registry (W-001)", () => {
  it("every registered read is allowed by the proxy, incl. deferred/offer detail", () => {
    const patterns = proxyReadPatterns();
    for (const template of registry.reads) {
      const sample = template.replace("{ref}", "ref-1");
      expect(patterns.some((p) => p.test(sample)), sample).toBe(true);
    }
  });

  it("proxy reads do not widen beyond single-ref segments or admin routes", () => {
    const patterns = proxyReadPatterns();
    const denied = [
      "/api/read/v1/me/deferred/transitions/ref-1/extra",
      "/api/read/v1/catalog/offers/ref-1/extra",
      "/api/read/v1/admin/users",
      "/api/read/v1/me/plan-switch/state/extra",
      "/api/read/v1/me/subscription/requests/ref-1",
    ];
    for (const sample of denied) {
      expect(patterns.some((p) => p.test(sample)), sample).toBe(false);
    }
  });

  it("registered writes == proxy writes == client write paths; no admin writes", () => {
    expect([...registry.writes].sort()).toEqual([...proxyWritePaths()].sort());
    expect([...registry.writes].sort()).toEqual([...PORTAL_WRITE_PATHS].sort());
    expect(registry.writes.some((p) => p.includes("/admin/"))).toBe(false);
  });
});
