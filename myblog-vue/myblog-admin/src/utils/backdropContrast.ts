// ============================================
// 后台侧：对比度 / 颜色合成（与前台 utils/backdrop/contrast.ts 同算法）
// 纯函数，仅用于后台展示对比度估算；一致性由前台的单测守卫（algorithm.sync.test.ts）保障。
// ============================================

export type Rgb = readonly [number, number, number]

export const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0

const linearizeChannel = (value: number): number => {
  const channel = clamp01(value / 255)
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

export const relativeLuminance = (rgb: Rgb): number =>
  0.2126 * linearizeChannel(rgb[0]) +
  0.7152 * linearizeChannel(rgb[1]) +
  0.0722 * linearizeChannel(rgb[2])

export const composite = (top: Rgb, bottom: Rgb, alpha: number): Rgb => {
  const a = clamp01(alpha)
  return [
    top[0] * a + bottom[0] * (1 - a),
    top[1] * a + bottom[1] * (1 - a),
    top[2] * a + bottom[2] * (1 - a),
  ]
}

export const contrastRatio = (a: Rgb, b: Rgb): number => {
  const lumA = relativeLuminance(a)
  const lumB = relativeLuminance(b)
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05)
}
