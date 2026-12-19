// ============================================
// utils/backdrop/fit.ts
// 背景归一化解算器（纯函数）
//
// 输入：图片统计（ImageStats | null）+ 主题参考色 + 目标下限
// 输出：Fit（veil / scrim / header / vignette / focal / diagnostic）
//
// 求解策略：线性扫描（步长 0.01，向上取整）。不做单调性假设，确定性、可穷举测试。
// 不变量（详见 design-system.md 的「背景中立层」章节）：
//   卡片内 primary / secondary ≥ 4.5，muted ≥ 3.0；
//   欢迎页中心文字 primary ≥ 4.5；
//   顶栏导航 secondary ≥ 4.5。
// ============================================

import {
  composite,
  contrastRatio,
  relativeLuminance,
  type Rgb,
} from "./contrast";
import type { ImageStats } from "./stats";
import {
  BACKDROP_TOKENS,
  type BackdropMode,
  type BackdropThemeTokens,
} from "./tokens";

export interface FitTargets {
  card: { primary: number; secondary: number; muted: number };
  onImage: number;
  header: number;
}

export const DEFAULT_FIT_TARGETS: FitTargets = {
  card: { primary: 4.5, secondary: 4.5, muted: 3.0 },
  onImage: 4.5,
  header: 4.5,
};

export const MAX_VEIL = 0.9;
export const MAX_SCRIM = 0.95;
export const MIN_HEADER = 0.3;
export const MAX_HEADER = 0.96;
export const MAX_VIGNETTE = 0.25;

export interface FitDiagnostic {
  primary: number;
  secondary: number;
  muted: number;
  onImage: number;
  header: number;
}

export interface Fit {
  /** 全局归一化遮罩不透明度（--bg-page-overlay 的 veil 层） */
  veil: number;
  /** 欢迎页中心衬底（--scrim-on-bg 的椭圆中心 alpha） */
  scrim: number;
  /** 顶栏渐变弱端（--bg-header 的 alpha） */
  header: number;
  /** 边缘收拢强度（0 = 关闭） */
  vignette: number;
  focal: { x: number; y: number };
  /** null = 无统计时的默认值（没有可报的对比度） */
  diagnostic: FitDiagnostic | null;
}

/**
 * 静态兜底值 —— 与 themes/_light.scss / _dark.scss 的默认令牌一致：
 * 没有任何 meta、也没有跑 fallback 时，页面与既有观感一致（零回归）。
 */
export const DEFAULT_FITS: Record<BackdropMode, Fit> = {
  light: {
    veil: 0.12,
    scrim: 0.72,
    header: 0.54,
    vignette: 0,
    focal: { x: 50, y: 50 },
    diagnostic: null,
  },
  dark: {
    veil: 0.23,
    scrim: 0.68,
    header: 0.35,
    vignette: 0,
    focal: { x: 50, y: 50 },
    diagnostic: null,
  },
};

const clampFocal = (value: number): number =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50;

// 向上取整到 0.01：先减一个极小量，避免 0.9 * 100 = 90.00000000000001 被抬成 0.91
const roundUp2 = (value: number): number =>
  Math.ceil(value * 100 - 1e-6) / 100;

const round2 = (value: number): number => Math.round(value * 100) / 100;

const worstContrast = (
  text: Rgb,
  samples: Rgb[],
  background: (pixel: Rgb) => Rgb,
): number => {
  let worst = Number.POSITIVE_INFINITY;
  for (const pixel of samples) {
    worst = Math.min(worst, contrastRatio(text, background(pixel)));
  }
  return worst;
};

const cardBackground =
  (tokens: BackdropThemeTokens, veil: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.card, composite(tokens.pageSolid, pixel, veil), tokens.cardAlpha);

const scrimBackground =
  (tokens: BackdropThemeTokens, veil: number, scrim: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.pageSolid, composite(tokens.pageSolid, pixel, veil), scrim);

const headerBackground =
  (tokens: BackdropThemeTokens, veil: number, header: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.header, composite(tokens.pageSolid, pixel, veil), header);

/** 用已解出的 Fit 重新计算最坏对比度（测试 / 诊断 / 日志用） */
export const evaluateFitDiagnostic = (
  stats: ImageStats,
  fit: Pick<Fit, "veil" | "scrim" | "header">,
  mode: BackdropMode,
  tokens: BackdropThemeTokens = BACKDROP_TOKENS[mode],
): FitDiagnostic => {
  const full = stats.full.samples;
  const center = stats.regions.center.samples;
  const top = stats.regions.top.samples;
  return {
    primary: worstContrast(
      tokens.text.primary,
      full,
      cardBackground(tokens, fit.veil),
    ),
    secondary: worstContrast(
      tokens.text.secondary,
      full,
      cardBackground(tokens, fit.veil),
    ),
    muted: worstContrast(
      tokens.text.muted,
      full,
      cardBackground(tokens, fit.veil),
    ),
    onImage: worstContrast(
      tokens.text.primary,
      center,
      scrimBackground(tokens, fit.veil, fit.scrim),
    ),
    header: worstContrast(
      tokens.text.secondary,
      top,
      headerBackground(tokens, fit.veil, fit.header),
    ),
  };
};

const findMinAlpha = (
  maxAlpha: number,
  minAlpha: number,
  passes: (alpha: number) => boolean,
): number => {
  const start = Math.round(minAlpha * 100);
  const end = Math.round(maxAlpha * 100);
  for (let i = start; i <= end; i += 1) {
    const candidate = i / 100;
    if (passes(candidate)) return candidate;
  }
  return maxAlpha;
};

export const solveFit = (
  stats: ImageStats | null,
  mode: BackdropMode,
  tokens: BackdropThemeTokens = BACKDROP_TOKENS[mode],
  targets: FitTargets = DEFAULT_FIT_TARGETS,
): Fit => {
  if (!stats) return DEFAULT_FITS[mode];

  const fullSamples = stats.full.samples;
  const centerSamples = stats.regions.center.samples;
  const topSamples = stats.regions.top.samples;

  // 1) 全局 veil：卡片内三档文字
  const veil = findMinAlpha(MAX_VEIL, 0, (candidate) => {
    const background = cardBackground(tokens, candidate);
    return (
      worstContrast(tokens.text.primary, fullSamples, background) >=
        targets.card.primary &&
      worstContrast(tokens.text.secondary, fullSamples, background) >=
        targets.card.secondary &&
      worstContrast(tokens.text.muted, fullSamples, background) >=
        targets.card.muted
    );
  });

  // 2) 欢迎页中心衬底：plate 叠在 veil 之上
  const scrim = findMinAlpha(MAX_SCRIM, 0, (candidate) =>
    worstContrast(
      tokens.text.primary,
      centerSamples,
      scrimBackground(tokens, veil, candidate),
    ) >= targets.onImage,
  );

  // 3) 顶栏：渐变最弱端
  const header = findMinAlpha(MAX_HEADER, MIN_HEADER, (candidate) =>
    worstContrast(
      tokens.text.secondary,
      topSamples,
      headerBackground(tokens, veil, candidate),
    ) >= targets.header,
  );

  // 4) 边缘收拢：全图亮度跨度越大越需要
  const lumas = fullSamples.map((pixel) => relativeLuminance(pixel));
  const spread = Math.max(...lumas) - Math.min(...lumas);
  const vignette = Math.min(
    MAX_VIGNETTE,
    Math.max(0, (spread - 0.55) * 0.4),
  );

  const rounded = {
    veil: roundUp2(veil),
    scrim: roundUp2(scrim),
    header: roundUp2(header),
    vignette: round2(vignette),
  };

  return {
    ...rounded,
    focal: { x: clampFocal(stats.focal.x), y: clampFocal(stats.focal.y) },
    diagnostic: evaluateFitDiagnostic(stats, rounded, mode, tokens),
  };
};
