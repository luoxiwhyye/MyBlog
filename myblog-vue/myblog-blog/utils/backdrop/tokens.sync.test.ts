import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import type { Rgb } from "./contrast";
import { DEFAULT_FITS } from "./fit";
import { BACKDROP_TOKENS, type BackdropMode } from "./tokens";

// ============================================
// 令牌镜像守卫
//
// 求解器需要知道主题的参考色（pageSolid / card / text / header），但唯一视觉源是
// assets/css/themes/_light.scss / _dark.scss。本测试直接解析 SCSS 源文件逐值对拍，
// 漏改 SCSS 或漏改本镜像都会被拦下（与 themePresetSync.test.ts 同一套路）。
// ============================================

const SCSS_URL: Record<BackdropMode, URL> = {
  light: new URL("../../assets/css/themes/_light.scss", import.meta.url),
  dark: new URL("../../assets/css/themes/_dark.scss", import.meta.url),
};

const readCssValue = (source: string, name: string): string => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matched = new RegExp(`${escaped}\\s*:\\s*([^;]+);`).exec(source);
  expect(matched, `SCSS 里找不到 ${name}`).toBeTruthy();
  return matched![1].trim();
};

const parseColor = (raw: string): { rgb: Rgb; alpha: number } => {
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(
    raw,
  );
  if (rgba) {
    return {
      rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])],
      alpha: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(raw);
  if (hex) {
    const value = parseInt(hex[1], 16);
    return {
      rgb: [(value >> 16) & 255, (value >> 8) & 255, value & 255],
      alpha: 1,
    };
  }
  throw new Error(`无法解析颜色：${raw}`);
};

const MODES: BackdropMode[] = ["light", "dark"];

describe("背景中立层：求解器色值镜像与 SCSS 一致", () => {
  for (const mode of MODES) {
    it(`_${mode}.scss 的 pageSolid / card / text / header 与 BACKDROP_TOKENS 一致`, () => {
      const source = readFileSync(SCSS_URL[mode], "utf8");
      const tokens = BACKDROP_TOKENS[mode];

      const pageSolid = parseColor(readCssValue(source, "--bg-page-solid"));
      expect(pageSolid.rgb).toEqual(tokens.pageSolid);

      const card = parseColor(readCssValue(source, "--bg-card"));
      expect(card.rgb).toEqual(tokens.card);
      expect(card.alpha).toBeCloseTo(tokens.cardAlpha, 5);

      const header = parseColor(readCssValue(source, "--bg-header"));
      expect(header.rgb).toEqual(tokens.header);
      expect(header.alpha).toBeCloseTo(tokens.headerAlpha, 5);

      const headerSolid = parseColor(readCssValue(source, "--bg-header-solid"));
      expect(headerSolid.alpha).toBeCloseTo(tokens.headerSolidAlpha, 5);

      const primary = parseColor(readCssValue(source, "--text-primary"));
      const secondary = parseColor(readCssValue(source, "--text-secondary"));
      const muted = parseColor(readCssValue(source, "--text-muted"));
      expect(primary.rgb).toEqual(tokens.text.primary);
      expect(secondary.rgb).toEqual(tokens.text.secondary);
      expect(muted.rgb).toEqual(tokens.text.muted);
    });

    it(`_${mode}.scss 的背景中立层兜底标量存在且与 DEFAULT_FITS 一致`, () => {
      const source = readFileSync(SCSS_URL[mode], "utf8");
      expect(Number(readCssValue(source, "--backdrop-veil"))).toBeCloseTo(
        DEFAULT_FITS[mode].veil,
        5,
      );
      expect(Number(readCssValue(source, "--backdrop-scrim"))).toBeCloseTo(
        DEFAULT_FITS[mode].scrim,
        5,
      );
      expect(Number(readCssValue(source, "--backdrop-header"))).toBeCloseTo(
        DEFAULT_FITS[mode].header,
        5,
      );
      expect(readCssValue(source, "--bg-focal-x")).toBe("50%");
      expect(readCssValue(source, "--bg-focal-y")).toBe("50%");
    });
  }
});
