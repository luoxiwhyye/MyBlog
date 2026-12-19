// ============================================
// utils/backdrop/contrast.ts
// 对比度 / 颜色合成（纯函数，WCAG 2.x 口径）
//
// alpha 合成在 sRGB（伽马）空间逐通道线性插值 —— 与浏览器 CSS 的合成行为一致。
// 相对亮度采用 WCAG 2.x 公式（阈值 0.03928，与后台 Settings.vue 既有口径一致）。
// ============================================

export type Rgb = readonly [number, number, number];

export const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export const parseHex = (hex: string): Rgb | null => {
  const matched = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!matched) return null;
  const value = parseInt(matched[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const linearizeChannel = (value: number): number => {
  const channel = clamp01(value / 255);
  return channel <= 0.03928
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
};

/** WCAG 相对亮度（输入为 0..255 的 sRGB 通道） */
export const relativeLuminance = (rgb: Rgb): number =>
  0.2126 * linearizeChannel(rgb[0]) +
  0.7152 * linearizeChannel(rgb[1]) +
  0.0722 * linearizeChannel(rgb[2]);

/** 用 top（带 alpha）覆盖 bottom */
export const composite = (top: Rgb, bottom: Rgb, alpha: number): Rgb => {
  const a = clamp01(alpha);
  return [
    top[0] * a + bottom[0] * (1 - a),
    top[1] * a + bottom[1] * (1 - a),
    top[2] * a + bottom[2] * (1 - a),
  ];
};

export const contrastRatio = (a: Rgb, b: Rgb): number => {
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
};
