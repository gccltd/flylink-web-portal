import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { parsePortalRechargeTrustedActionOriginsJson } from "./src/features/user-portal/recharge/portal-recharge-client";

const adminDir = path.dirname(fileURLToPath(import.meta.url));

function codePointOrder(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function portalRechargeBuildConfig(): Plugin {
  let identity = {
    schemaVersion: "1",
    sha256: createHash("sha256").update("{}").digest("hex"),
    trustedActionOriginsByAdapter: {} as Record<string, string[]>,
  };
  return {
    name: "portal-recharge-build-config",
    config() {
      // Production-profile builds fail closed: the artifact must run
      // the Cognito/BFF surface, never silently fall back to legacy
      // cookie mode because the flag was missing. The profile is
      // explicit (not VERCEL_ENV) until the production switch is
      // approved and project env is verified; enabling it is part of
      // that switch, so pre-switch merges keep deploying preview/code
      // without breaking the existing production pipeline.
      const productionBuild = process.env.PORTAL_BUILD_PROFILE === "production";
      if (productionBuild
          && process.env.VITE_PORTAL_COGNITO_LOGIN_ENABLED !== "true") {
        throw new Error(
          "production build requires VITE_PORTAL_COGNITO_LOGIN_ENABLED=true");
      }
      const configured = parsePortalRechargeTrustedActionOriginsJson(
        process.env.VITE_PORTAL_RECHARGE_TRUSTED_ACTION_ORIGINS_JSON,
      );
      const normalized = Object.fromEntries(
        Object.entries(configured ?? {})
          .sort(([left], [right]) => codePointOrder(left, right))
          .map(([adapterKey, origins]) => [
            adapterKey,
            [...origins].sort(codePointOrder),
          ]),
      );
      const canonical = JSON.stringify(normalized);
      const sha256 = createHash("sha256").update(canonical).digest("hex");
      identity = {
        schemaVersion: "1",
        sha256,
        trustedActionOriginsByAdapter: normalized,
      };
      const runtimeBinding = [
        "portal-recharge-config-v1",
        sha256,
        Buffer.from(canonical, "utf8").toString("base64"),
      ].join(".");
      return {
        define: {
          // amazon-cognito-identity-js references bare `global`, which is
          // undefined in browsers and blanked the portal at startup.
          global: "globalThis",
          "import.meta.env.VITE_PORTAL_RECHARGE_CONFIG_BINDING":
            JSON.stringify(runtimeBinding),
          "import.meta.env.VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED":
            JSON.stringify(
              process.env.VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED === "true"
                ? "true"
                : "false",
            ),
          // Conversion labels (non-secret, from Ads UI) must be defined
          // explicitly too, or ads-gtag reads undefined and conversion
          // events never carry send_to.
          "import.meta.env.VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL":
            JSON.stringify(
              process.env.VITE_PUBLIC_ADS_PURCHASE_CONVERSION_LABEL ?? "",
            ),
          "import.meta.env.VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL":
            JSON.stringify(
              process.env.VITE_PUBLIC_ADS_SIGNUP_CONVERSION_LABEL ?? "",
            ),
          // envPrefix is [] (no ambient env leaks into the bundle), so the
          // Cognito login flag must be defined explicitly or
          // isPortalCognitoLoginEnabled() is always false in the artifact.
          // Only the exact string "true" enables; default off.
          "import.meta.env.VITE_PORTAL_COGNITO_LOGIN_ENABLED":
            JSON.stringify(
              process.env.VITE_PORTAL_COGNITO_LOGIN_ENABLED === "true"
                ? "true"
                : "false",
            ),
        },
      };
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "portal-recharge-config.json",
        source: `${JSON.stringify(identity, null, 2)}\n`,
      });
      // Non-secret build-mode attestation: which identity mode and
      // commit this artifact was built from, checkable after deploy.
      this.emitFile({
        type: "asset",
        fileName: "portal-build-attestation.json",
        source: `${JSON.stringify({
          schemaVersion: "1",
          mode: process.env.VITE_PORTAL_COGNITO_LOGIN_ENABLED === "true"
            ? "cognito" : "legacy-cookie",
          adsClickBindingEnabled:
            process.env.VITE_PUBLIC_ADS_CLICK_BINDING_ENABLED === "true",
          rechargeConfigSha256: identity.sha256,
          commit: process.env.VERCEL_GIT_COMMIT_SHA ?? "unknown",
        }, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  root: path.resolve(adminDir, "portal"),
  publicDir: path.resolve(adminDir, "public"),
  envPrefix: [],
  plugins: [portalRechargeBuildConfig(), react()],
  build: {
    outDir: path.resolve(adminDir, "dist-portal"),
    emptyOutDir: true
  },
  preview: {
    host: "127.0.0.1",
    port: 4175
  }
});
