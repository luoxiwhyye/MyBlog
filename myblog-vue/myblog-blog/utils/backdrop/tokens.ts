// ============================================
// utils/backdrop/tokens.ts
// 求解器使用的「主题参考色」镜像
//
// ⚠️ 唯一视觉源是 assets/css/themes/_light.scss / _dark.scss。
//    本文件只是把求解器需要的值镜像成数字，改令牌必须同步这里；
//    utils/backdrop/tokens.sync.test.ts 会直接解析 SCSS 源文件对拍，漏改会被测试拦下。
// ============================================

import type { Rgb } from "./contrast";

export type BackdropMode = "light" | "dark";

export interface BackdropThemeTokens {
  /** --bg-page-solid（归一化 veil / 衬底染色用的主题底色） */
  pageSolid: Rgb;
  /** --bg-card 的 RGB 与 alpha */
  card: Rgb;
  cardAlpha: number;
  /** --bg-header 的 RGB（顶栏渐变的最弱端） */
  header: Rgb;
  headerAlpha: number;
  /** --bg-header-solid 的 alpha（仅用于自检/说明，不参与解算） */
  headerSolidAlpha: number;
  text: {
    primary: Rgb;
    secondary: Rgb;
    muted: Rgb;
  };
}

export const BACKDROP_TOKENS: Record<BackdropMode, BackdropThemeTokens> = {
  light: {
    pageSolid: [241, 249, 255], // #f1f9ff
    card: [244, 251, 255], // #f4fbff
    cardAlpha: 0.7,
    header: [238, 249, 255], // rgba(238, 249, 255, 0.54)
    headerAlpha: 0.54,
    headerSolidAlpha: 0.92,
    text: {
      primary: [24, 50, 75], // #18324b
      secondary: [63, 96, 117], // #3f6075
      muted: [102, 130, 150], // #668296
    },
  },
  dark: {
    pageSolid: [15, 15, 35], // #0f0f23
    card: [22, 33, 62], // #16213e
    cardAlpha: 0.65,
    header: [15, 15, 35], // rgba(15, 15, 35, 0.35)
    headerAlpha: 0.35,
    headerSolidAlpha: 0.85,
    text: {
      primary: [232, 232, 237], // #e8e8ed
      secondary: [176, 184, 200], // #b0b8c8
      muted: [139, 149, 171], // #8b95ab
    },
  },
};

/**
 * 欢迎页衬底椭圆几何 —— 与 `--scrim-on-bg` 的 `ellipse 62% 56% at 50% 46%` 对齐。
 * 采样器用同一组参数在「视口归一化坐标」里取中心区域统计。
 */
export const SCRIM_GEOMETRY = {
  cx: 0.5,
  cy: 0.46,
  rx: 0.62,
  ry: 0.56,
} as const;

/** 顶栏带（归一化视口坐标 y ∈ [0, SCRIM_TOP_BAND)） */
export const SCRIM_TOP_BAND = 0.12;

/** 采样器在每个区域取的分位点（按亮度升序） */
export const QUANTILES = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99] as const;
