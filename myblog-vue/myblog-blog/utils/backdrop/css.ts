// ============================================
// utils/backdrop/css.ts
// Fit → CSS 变量文本（纯函数，SSR 与 CSR 共用）
//
// 输出 4 个块（主题 × 断点），与既有背景图回退链同构：
//   :root       桌面端亮色
//   html.dark   桌面端暗色
//   @media (max-width: 768px) { :root 移动端亮色；html.dark 移动端暗色 }
// 主题切换 / 断点切换完全由 CSS 完成，不需要 JS 重算。
// ============================================

import { clamp01, type Rgb } from "./contrast";
import type { Fit } from "./fit";
import { BACKDROP_TOKENS, type BackdropMode } from "./tokens";

export interface BackdropSlots {
  desktopLight: Fit;
  desktopDark: Fit;
  mobileLight: Fit;
  mobileDark: Fit;
}

const fmt = (value: number): string => {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 1000) / 1000);
};

const alphaText = (value: number): string => clamp01(value).toFixed(2);

const rgba = (rgb: Rgb, alpha: number): string =>
  `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alphaText(alpha)})`;

const pct = (value: number): string =>
  fmt(Math.min(100, Math.max(0, value)));

const declarations = (fit: Fit, mode: BackdropMode): string => {
  const tokens = BACKDROP_TOKENS[mode];
  const veil = clamp01(fit.veil);
  const scrim = clamp01(fit.scrim);
  const header = clamp01(fit.header);
  const vignette = clamp01(fit.vignette);

  const veilLayers: string[] = [];
  if (vignette > 0) {
    veilLayers.push(
      `radial-gradient(ellipse at center, ${rgba(tokens.pageSolid, 0)} 55%, ${rgba(tokens.pageSolid, vignette)} 100%)`,
    );
  }
  veilLayers.push(
    `linear-gradient(180deg, ${rgba(tokens.pageSolid, veil)}, ${rgba(tokens.pageSolid, veil)})`,
  );

  return [
    `--bg-page-overlay: ${veilLayers.join(", ")};`,
    `--scrim-on-bg: radial-gradient(ellipse 62% 56% at 50% 46%, ${rgba(tokens.pageSolid, scrim)}, ${rgba(tokens.pageSolid, scrim / 2)} 58%, ${rgba(tokens.pageSolid, 0)} 80%);`,
    `--bg-header: ${rgba(tokens.header, header)};`,
    `--bg-focal-x: ${pct(fit.focal.x)}%;`,
    `--bg-focal-y: ${pct(fit.focal.y)}%;`,
    `--backdrop-veil: ${fmt(veil)};`,
    `--backdrop-scrim: ${fmt(scrim)};`,
    `--backdrop-header: ${fmt(header)};`,
    `--backdrop-vignette: ${fmt(vignette)};`,
  ].join("\n  ");
};

/**
 * 生成注入到 <head> 的 CSS 文本。
 * 所有数值都做有限性检查与 clamp，绝不产出 `NaN` / `undefined`（否则整条声明作废）。
 */
export const buildBackdropCss = (slots: BackdropSlots): string =>
  [
    `:root {\n  ${declarations(slots.desktopLight, "light")}\n}`,
    `html.dark {\n  ${declarations(slots.desktopDark, "dark")}\n}`,
    [
      `@media (max-width: 768px) {`,
      `  :root {\n  ${declarations(slots.mobileLight, "light")}\n  }`,
      `  html.dark {\n  ${declarations(slots.mobileDark, "dark")}\n  }`,
      `}`,
    ].join("\n"),
  ].join("\n");
