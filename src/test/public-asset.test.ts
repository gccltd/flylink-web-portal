import { afterEach, expect, test, vi } from "vitest";
import { publicAssetUrl } from "../shared/public-asset";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("publicAssetUrl prefixes the Vite base (desktop portal mounts at /web/)", () => {
  vi.stubEnv("BASE_URL", "/web/");
  expect(publicAssetUrl("/assets/giftcard-themes/card-tech-mall.webp"))
    .toBe("/web/assets/giftcard-themes/card-tech-mall.webp");
  vi.stubEnv("BASE_URL", "/");
  expect(publicAssetUrl("/assets/giftcard-themes/card-tech-mall.webp"))
    .toBe("/assets/giftcard-themes/card-tech-mall.webp");
});
