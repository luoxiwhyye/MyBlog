import { describe, it, expect } from "vitest";
import type { Rgb } from "./contrast";
import {
  DEFAULT_FITS,
  DEFAULT_FIT_TARGETS,
  MAX_VEIL,
  evaluateFitDiagnostic,
  solveFit,
} from "./fit";
import type { ImageStats } from "./stats";
import { BACKDROP_TOKENS } from "./tokens";

const region = (samples: Rgb[]) => ({ samples, meanLuma: 0.5 });

const makeStats = (pixels: Rgb[]): ImageStats => ({
  v: 1,
  w: 1920,
  h: 1080,
  refAspect: 16 / 9,
  full: region(pixels),
  regions: { top: region(pixels), center: region(pixels) },
  sat: 0,
  hue: 0,
  focal: { x: 50, y: 50 },
});

const EXTREMES: Rgb[] = [
  [0, 0, 0],
  [255, 255, 255],
];

const MODES = ["light", "dark"] as const;

describe("backdrop/fit solveFit", () => {
  it("无统计时返回静态默认值（与现有观感一致）", () => {
    expect(solveFit(null, "light")).toBe(DEFAULT_FITS.light);
    expect(solveFit(null, "dark")).toBe(DEFAULT_FITS.dark);
  });

  it.each(MODES)("纯黑+纯白极端图在 %s 主题下全部达标", (mode) => {
    const fit = solveFit(makeStats(EXTREMES), mode);
    const diagnostic = fit.diagnostic;
    expect(diagnostic).not.toBeNull();
    expect(diagnostic!.primary).toBeGreaterThanOrEqual(
      DEFAULT_FIT_TARGETS.card.primary,
    );
    expect(diagnostic!.secondary).toBeGreaterThanOrEqual(
      DEFAULT_FIT_TARGETS.card.secondary,
    );
    expect(diagnostic!.muted).toBeGreaterThanOrEqual(
      DEFAULT_FIT_TARGETS.card.muted,
    );
    expect(diagnostic!.onImage).toBeGreaterThanOrEqual(
      DEFAULT_FIT_TARGETS.onImage,
    );
    expect(diagnostic!.header).toBeGreaterThanOrEqual(
      DEFAULT_FIT_TARGETS.header,
    );
    expect(fit.veil).toBeLessThanOrEqual(MAX_VEIL);
  });

  it.each(MODES)("%s：单色纯黑 / 纯白各自都能求解且不越界", (mode) => {
    for (const pixel of EXTREMES) {
      const fit = solveFit(makeStats([pixel]), mode);
      expect(fit.veil).toBeGreaterThanOrEqual(0);
      expect(fit.veil).toBeLessThanOrEqual(MAX_VEIL);
      expect(fit.scrim).toBeGreaterThanOrEqual(0);
      expect(fit.scrim).toBeLessThanOrEqual(0.95);
      expect(fit.header).toBeGreaterThanOrEqual(0.3);
      expect(fit.header).toBeLessThanOrEqual(0.96);
    }
  });

  it("安全图（接近主题底色的浅色）不需要很厚的 veil", () => {
    const safe = makeStats([
      [200, 220, 235],
      [220, 235, 245],
    ]);
    const light = solveFit(safe, "light");
    expect(light.veil).toBeLessThanOrEqual(0.25);
    const darkSafe = makeStats([
      [40, 50, 70],
      [60, 70, 90],
    ]);
    const dark = solveFit(darkSafe, "dark");
    expect(dark.veil).toBeLessThanOrEqual(0.25);
  });

  it("极端图比安全图需要更强的 veil（自适应方向正确）", () => {
    const extreme = solveFit(makeStats(EXTREMES), "light");
    const safe = solveFit(
      makeStats([
        [200, 220, 235],
        [220, 235, 245],
      ]),
      "light",
    );
    expect(extreme.veil).toBeGreaterThan(safe.veil);
  });

  it("结果是确定性的且 alpha 按 0.01 取整", () => {
    const a = solveFit(makeStats(EXTREMES), "dark");
    const b = solveFit(makeStats(EXTREMES), "dark");
    expect(a).toEqual(b);
    for (const value of [a.veil, a.scrim, a.header]) {
      expect(Math.round(value * 100)).toBeCloseTo(value * 100, 8);
    }
  });

  it("diagnostic 与 evaluateFitDiagnostic 一致", () => {
    const stats = makeStats(EXTREMES);
    const fit = solveFit(stats, "light");
    expect(fit.diagnostic).toEqual(
      evaluateFitDiagnostic(stats, fit, "light", BACKDROP_TOKENS.light),
    );
  });

  it("focal 原样传递并被限制在 0..100", () => {
    const stats = { ...makeStats(EXTREMES), focal: { x: 120, y: -5 } };
    const fit = solveFit(stats, "light");
    expect(fit.focal).toEqual({ x: 100, y: 0 });
  });

  it("收窄目标（muted 提到 3.5）会让 veil 变厚并达标", () => {
    const stats = makeStats(EXTREMES);
    const base = solveFit(stats, "light");
    const strict = solveFit(stats, "light", BACKDROP_TOKENS.light, {
      ...DEFAULT_FIT_TARGETS,
      card: { ...DEFAULT_FIT_TARGETS.card, muted: 3.5 },
    });
    expect(strict.veil).toBeGreaterThanOrEqual(base.veil);
    expect(strict.diagnostic!.muted).toBeGreaterThanOrEqual(3.5);
  });

  it("muted 对纯卡底本身只有 3.86:1 —— 4.5 目标数学上不可达，求解器应落到上限 0.9", () => {
    // 记录这一事实：若想把 muted 下限提到 4.5，必须先改 --text-muted（改色），
    // 不是加厚背景遮罩能解决的。
    const stats = makeStats(EXTREMES);
    const impossible = solveFit(stats, "light", BACKDROP_TOKENS.light, {
      ...DEFAULT_FIT_TARGETS,
      card: { ...DEFAULT_FIT_TARGETS.card, muted: 4.5 },
    });
    expect(impossible.veil).toBe(MAX_VEIL);
    expect(impossible.diagnostic!.muted).toBeLessThan(4.5);
  });
});
