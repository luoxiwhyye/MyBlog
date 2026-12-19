import { describe, it, expect } from "vitest";
import { buildBackdropCss } from "./css";
import { DEFAULT_FITS, type Fit } from "./fit";

const fit = (overrides: Partial<Fit> = {}): Fit => ({
  veil: 0.62,
  scrim: 0.82,
  header: 0.86,
  vignette: 0,
  focal: { x: 50, y: 50 },
  diagnostic: null,
  ...overrides,
});

const slots = {
  desktopLight: fit(),
  desktopDark: fit({ veil: 0.4, scrim: 0.7, header: 0.8 }),
  mobileLight: fit({ focal: { x: 20, y: 80 } }),
  mobileDark: fit({ veil: 0.9, vignette: 0.2 }),
};

describe("backdrop/css", () => {
  it("输出 4 个块：:root / html.dark / 媒体查询内两套", () => {
    const css = buildBackdropCss(slots);
    expect(css).toContain(":root {");
    expect(css).toContain("html.dark {");
    expect(css).toContain("@media (max-width: 768px) {");
    expect(css).toContain("--bg-page-overlay:");
    expect(css).toContain("--scrim-on-bg:");
    expect(css).toContain("--bg-header:");
    expect(css).toContain("--bg-focal-x: 20%;");
    expect(css).toContain("--bg-focal-y: 80%;");
    expect(css).toContain("--backdrop-veil: 0.62;");
    expect(css).toContain("--backdrop-scrim: 0.82;");
    expect(css).toContain("--backdrop-header: 0.86;");
  });

  it("vignette > 0 时在 veil 前叠加径向渐变", () => {
    const plain = {
      desktopLight: fit(),
      desktopDark: fit(),
      mobileLight: fit(),
      mobileDark: fit(),
    };
    const withVignette = buildBackdropCss({
      ...plain,
      desktopLight: fit({ vignette: 0.2 }),
    });
    expect(withVignette).toContain("radial-gradient(ellipse at center");
    const withoutVignette = buildBackdropCss(plain);
    expect(withoutVignette).not.toContain("radial-gradient(ellipse at center");
  });

  it("绝不输出 NaN / undefined / Infinity（非法值按 0 兜底）", () => {
    const broken = buildBackdropCss({
      desktopLight: fit({ veil: Number.NaN, scrim: Number.POSITIVE_INFINITY }),
      desktopDark: fit({ header: Number.NaN, focal: { x: Number.NaN, y: 120 } }),
      mobileLight: fit({ vignette: Number.NaN }),
      mobileDark: fit({ veil: 99, header: -3 }),
    });
    expect(broken).not.toMatch(/NaN|undefined|Infinity/);
    expect(broken).toContain("--backdrop-veil: 1;"); // clamp01(99)
    expect(broken).toContain("--bg-focal-x: 50%;"); // NaN → 50
    expect(broken).toContain("--bg-focal-y: 100%;"); // 120 → 100
  });

  it("默认 Fit 生成的 CSS 与既有观感同量级（veil 0.12 / 0.23）", () => {
    const css = buildBackdropCss({
      desktopLight: DEFAULT_FITS.light,
      desktopDark: DEFAULT_FITS.dark,
      mobileLight: DEFAULT_FITS.light,
      mobileDark: DEFAULT_FITS.dark,
    });
    expect(css).toContain("--backdrop-veil: 0.12;");
    expect(css).toContain("--backdrop-veil: 0.23;");
    expect(css).toContain("rgba(241, 249, 255, 0.12)");
    expect(css).toContain("rgba(15, 15, 35, 0.23)");
  });

  it("输出是确定性的（SSR 与 CSR 逐字节一致）", () => {
    expect(buildBackdropCss(slots)).toBe(buildBackdropCss(slots));
  });
});
