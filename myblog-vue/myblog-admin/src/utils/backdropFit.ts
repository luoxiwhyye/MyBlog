// ============================================
// 后台侧：前景解算器（与前台 myblog-blog/utils/backdrop/fit.ts 同算法）
// 仅用于后台「主题色」Tab 的对比度估算；真正的 CSS 变量注入在前台完成。
// 一致性由前台 utils/backdrop/algorithm.sync.test.ts 守卫。
// ============================================

import { composite, contrastRatio, relativeLuminance, type Rgb } from './backdropContrast'
import type { ImageStats } from './backdropMeta'

export type BackdropMode = 'light' | 'dark'

interface FitTokens {
  pageSolid: Rgb
  card: Rgb
  cardAlpha: number
  header: Rgb
  text: { primary: Rgb; secondary: Rgb; muted: Rgb }
}

export const ADMIN_BACKDROP_TOKENS: Record<BackdropMode, FitTokens> = {
  light: {
    pageSolid: [241, 249, 255],
    card: [244, 251, 255],
    cardAlpha: 0.7,
    header: [238, 249, 255],
    text: { primary: [24, 50, 75], secondary: [63, 96, 117], muted: [102, 130, 150] },
  },
  dark: {
    pageSolid: [15, 15, 35],
    card: [22, 33, 62],
    cardAlpha: 0.65,
    header: [15, 15, 35],
    text: { primary: [232, 232, 237], secondary: [176, 184, 200], muted: [139, 149, 171] },
  },
}

export const DEFAULT_FIT_TARGETS = {
  card: { primary: 4.5, secondary: 4.5, muted: 3.0 },
  onImage: 4.5,
  header: 4.5,
}

export const MAX_VEIL = 0.9
export const MAX_SCRIM = 0.95
export const MIN_HEADER = 0.3
export const MAX_HEADER = 0.96

export const DEFAULT_FITS: Record<BackdropMode, { veil: number; scrim: number; header: number }> = {
  light: { veil: 0.12, scrim: 0.72, header: 0.54 },
  dark: { veil: 0.23, scrim: 0.68, header: 0.35 },
}

const worstContrast = (
  text: Rgb,
  samples: Rgb[],
  background: (pixel: Rgb) => Rgb,
): number => {
  let worst = Number.POSITIVE_INFINITY
  for (const pixel of samples) {
    worst = Math.min(worst, contrastRatio(text, background(pixel)))
  }
  return worst
}

const cardBackground =
  (tokens: FitTokens, veil: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.card, composite(tokens.pageSolid, pixel, veil), tokens.cardAlpha)

const scrimBackground =
  (tokens: FitTokens, veil: number, scrim: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.pageSolid, composite(tokens.pageSolid, pixel, veil), scrim)

const headerBackground =
  (tokens: FitTokens, veil: number, header: number) =>
  (pixel: Rgb): Rgb =>
    composite(tokens.header, composite(tokens.pageSolid, pixel, veil), header)

const findMinAlpha = (
  maxAlpha: number,
  minAlpha: number,
  passes: (alpha: number) => boolean,
): number => {
  const start = Math.round(minAlpha * 100)
  const end = Math.round(maxAlpha * 100)
  for (let i = start; i <= end; i += 1) {
    const candidate = i / 100
    if (passes(candidate)) return candidate
  }
  return maxAlpha
}

export interface AdminFit {
  veil: number
  scrim: number
  header: number
}

export const solveFit = (
  stats: ImageStats | null,
  mode: BackdropMode,
  tokens: FitTokens = ADMIN_BACKDROP_TOKENS[mode],
  targets = DEFAULT_FIT_TARGETS,
): AdminFit => {
  if (!stats) return DEFAULT_FITS[mode]

  const full = stats.full.samples
  const center = stats.regions.center.samples
  const top = stats.regions.top.samples

  const veil = findMinAlpha(MAX_VEIL, 0, (candidate) => {
    const bg = cardBackground(tokens, candidate)
    return (
      worstContrast(tokens.text.primary, full, bg) >= targets.card.primary &&
      worstContrast(tokens.text.secondary, full, bg) >= targets.card.secondary &&
      worstContrast(tokens.text.muted, full, bg) >= targets.card.muted
    )
  })

  const scrim = findMinAlpha(MAX_SCRIM, 0, (candidate) =>
    worstContrast(tokens.text.primary, center, scrimBackground(tokens, veil, candidate)) >=
    targets.onImage,
  )

  const header = findMinAlpha(MAX_HEADER, MIN_HEADER, (candidate) =>
    worstContrast(tokens.text.secondary, top, headerBackground(tokens, veil, candidate)) >=
    targets.header,
  )

  const round = (value: number) => Math.ceil(value * 100 - 1e-6) / 100
  return { veil: round(veil), scrim: round(scrim), header: round(header) }
}

/**
 * 把分类色对「适配后的最坏情况卡底」的对比度估算出来：
 * 对 full.samples 的每个分位像素分别合成（veil → card），取最小对比度。
 * 没有 meta 统计时返回 null（调用方回退到旧的固定估算底色）。
 */
export const categoryContrastForStats = (
  category: Rgb,
  stats: ImageStats | null,
  mode: BackdropMode,
): number | null => {
  if (!stats) return null
  const tokens = ADMIN_BACKDROP_TOKENS[mode]
  const fit = solveFit(stats, mode, tokens)
  const bg = cardBackground(tokens, fit.veil)
  let worst = Number.POSITIVE_INFINITY
  for (const pixel of stats.full.samples) {
    worst = Math.min(worst, contrastRatio(category, bg(pixel)))
  }
  return worst
}

export const backdropVignette = (stats: ImageStats | null): number => {
  if (!stats) return 0
  const lumas = stats.full.samples.map((pixel) => relativeLuminance(pixel))
  const spread = Math.max(...lumas) - Math.min(...lumas)
  return Math.min(0.25, Math.max(0, (spread - 0.55) * 0.4))
}
