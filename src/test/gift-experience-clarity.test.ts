import { expect, test } from "vitest";
import { resolveGiftExperienceBaseDpr } from "../features/gift-experience/gift-experience-config";

// Clarity upgrade (2026-12-14): the stage must render at native
// device pixels on real screens instead of upscaling the old
// ~3M-pixel / DPR-2 cap. Numbers below are the old cap's outputs
// for comparison: phone DPR3 -> 2, Retina 1080p -> 1.2,
// 2560x1440 -> 0.9 (below CSS resolution).

test("DPR-3 phone renders at native 3, not capped at 2", () => {
  expect(resolveGiftExperienceBaseDpr({
    width: 390, height: 844, devicePixelRatio: 3, hardwareConcurrency: 8,
  })).toBe(3);
});

test("Retina 1920x1080 CSS stage renders at native 2", () => {
  expect(resolveGiftExperienceBaseDpr({
    width: 1920, height: 1080, devicePixelRatio: 2, hardwareConcurrency: 8,
  })).toBe(2);
});

test("2560x1440 stage stays above CSS resolution within the 4K budget", () => {
  const dpr = resolveGiftExperienceBaseDpr({
    width: 2560, height: 1440, devicePixelRatio: 2, hardwareConcurrency: 8,
  });
  expect(dpr).toBeGreaterThan(1.49);
  expect(dpr).toBeLessThan(1.51);
  expect(2560 * dpr * 1440 * dpr).toBeLessThanOrEqual(8_300_000 + 1);
});

test("low-DPR desktop gets up to 1.25x supersampling", () => {
  expect(resolveGiftExperienceBaseDpr({
    width: 1920, height: 1080, devicePixelRatio: 1, hardwareConcurrency: 8,
  })).toBe(1.25);
});

test("low-end device gets the smaller budget", () => {
  const dpr = resolveGiftExperienceBaseDpr({
    width: 1920, height: 1080, devicePixelRatio: 2, hardwareConcurrency: 4,
  });
  expect(dpr).toBeGreaterThan(1.42);
  expect(dpr).toBeLessThan(1.43);
  const byMemory = resolveGiftExperienceBaseDpr({
    width: 1920, height: 1080, devicePixelRatio: 2, deviceMemory: 2,
  });
  expect(byMemory).toBeCloseTo(dpr, 10);
});

test("oversized stage scales down but never below the floor", () => {
  const dpr = resolveGiftExperienceBaseDpr({
    width: 5120, height: 2880, devicePixelRatio: 1, hardwareConcurrency: 16,
  });
  expect(dpr).toBeGreaterThan(0.74);
  expect(dpr).toBeLessThan(0.76);
  expect(resolveGiftExperienceBaseDpr({
    width: 20000, height: 20000, devicePixelRatio: 2,
  })).toBe(0.58);
});

test("degenerate inputs fall back safely", () => {
  expect(resolveGiftExperienceBaseDpr({
    width: 0, height: 0, devicePixelRatio: 2,
  })).toBe(1);
  expect(resolveGiftExperienceBaseDpr({
    width: 390, height: 844, devicePixelRatio: 0,
  })).toBe(1.25);
});
