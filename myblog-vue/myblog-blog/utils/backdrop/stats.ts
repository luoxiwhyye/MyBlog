// ============================================
// utils/backdrop/stats.ts
// 背景适配数据契约（site_bg_meta）—— 解析 / 校验 / 归一化
//
// 只存「图片事实」（分位像素、区域、焦点），不存任何设计结论（如 α）。
// 这样换主题令牌、改阈值时不需要重新分析图片；存储里的一切内容都按不可信输入处理。
// ============================================

import type { Rgb } from "./contrast";

export interface RegionStats {
  /** 按亮度升序排列的分位像素（实际 sRGB）—— 求解器用它们复算合成后的最坏对比度 */
  samples: Rgb[];
  /** 该区域平均相对亮度（0..1），仅作说明 / 调试 */
  meanLuma: number;
}

export interface ImageStats {
  v: 1;
  /** 原图尺寸（像素） */
  w: number;
  h: number;
  /** 采样时假设的视口宽高比（desktop 16/9，mobile 9/16） */
  refAspect: number;
  /** 全图统计（卡片兜底：卡片可能压在任何像素上，与构图无关） */
  full: RegionStats;
  /** 视口映射后的区域统计 */
  regions: {
    top: RegionStats;
    center: RegionStats;
  };
  sat: number;
  hue: number;
  focal: { x: number; y: number };
}

export interface BackdropMeta {
  v: 1;
  images: Record<string, ImageStats>;
}

export const BACKDROP_META_VERSION = 1;

const MAX_META_BYTES = 32768;
const MAX_IMAGES = 16;
const MAX_SAMPLES = 16;

/**
 * 资源键归一化：同一张图的不同 URL 形态（本地回环 / 后端绝对地址 / 相对路径 / 带查询串）
 * 归到同一个 key（`/uploads/...`）；非上传外链退回去掉锚点的完整 URL。
 */
export const canonicalAssetKey = (url?: string | null): string => {
  if (!url) return "";
  const uploads = /\/uploads\/[^?#\s]*/.exec(url);
  if (uploads) return uploads[0] ?? "";
  return url.split("#")[0] ?? "";
};

const toFiniteNumber = (
  value: unknown,
  min: number,
  max: number,
): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
};

export const normalizeRegion = (input: unknown): RegionStats | null => {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  if (
    !Array.isArray(obj.samples) ||
    obj.samples.length === 0 ||
    obj.samples.length > MAX_SAMPLES
  ) {
    return null;
  }
  const samples: Rgb[] = [];
  for (const raw of obj.samples) {
    if (!Array.isArray(raw) || raw.length < 3) return null;
    const r = toFiniteNumber(raw[0], 0, 255);
    const g = toFiniteNumber(raw[1], 0, 255);
    const b = toFiniteNumber(raw[2], 0, 255);
    if (r === null || g === null || b === null) return null;
    samples.push([r, g, b]);
  }
  const meanLuma = toFiniteNumber(obj.meanLuma, 0, 1);
  if (meanLuma === null) return null;
  return { samples, meanLuma };
};

export const normalizeImageStats = (input: unknown): ImageStats | null => {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  if (obj.v !== BACKDROP_META_VERSION) return null;

  // 尺寸与比例必须为正数（0 / 负数 / 非数字一律拒绝，不做静默 clamp）
  const positiveOrNull = (value: unknown, max: number): number | null =>
    typeof value === "number" && Number.isFinite(value) && value > 0
      ? Math.min(max, value)
      : null;
  const w = positiveOrNull(obj.w, 100000);
  const h = positiveOrNull(obj.h, 100000);
  const refAspect = positiveOrNull(obj.refAspect, 10);
  if (w === null || h === null || refAspect === null) return null;

  const full = normalizeRegion(obj.full);
  if (!full) return null;

  const regionsRaw = obj.regions as Record<string, unknown> | undefined;
  const top = normalizeRegion(regionsRaw?.top);
  const center = normalizeRegion(regionsRaw?.center);
  if (!top || !center) return null;

  const focalRaw = obj.focal as Record<string, unknown> | undefined;
  const focalX = toFiniteNumber(focalRaw?.x, 0, 100) ?? 50;
  const focalY = toFiniteNumber(focalRaw?.y, 0, 100) ?? 50;

  const sat = toFiniteNumber(obj.sat, 0, 1) ?? 0;
  const hue = toFiniteNumber(obj.hue, 0, 360) ?? 0;

  return {
    v: 1,
    w,
    h,
    refAspect,
    full,
    regions: { top, center },
    sat,
    hue,
    focal: { x: focalX, y: focalY },
  };
};

export const emptyBackdropMeta = (): BackdropMeta => ({ v: 1, images: {} });

/**
 * 解析 `site_bg_meta` 设置值。任何异常（非字符串 / 非法 JSON / 超长 / 版本不符）
 * 一律返回 null，由调用方走默认值 + 运行时 fallback。
 */
export const parseBackdropMeta = (
  raw?: string | null,
): BackdropMeta | null => {
  if (typeof raw !== "string" || !raw.trim()) return null;
  if (raw.length > MAX_META_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== BACKDROP_META_VERSION) return null;
  if (!obj.images || typeof obj.images !== "object") return null;

  const images: Record<string, ImageStats> = {};
  let count = 0;
  for (const [key, value] of Object.entries(
    obj.images as Record<string, unknown>,
  )) {
    if (count >= MAX_IMAGES) break;
    const normalized = normalizeImageStats(value);
    if (!normalized) continue;
    images[canonicalAssetKey(key) || key] = normalized;
    count += 1;
  }
  return { v: 1, images };
};

export const getImageStats = (
  meta: BackdropMeta | null,
  url?: string | null,
): ImageStats | null => {
  if (!meta || !url) return null;
  return meta.images[canonicalAssetKey(url)] ?? null;
};

export const upsertImageStats = (
  meta: BackdropMeta,
  key: string,
  stats: ImageStats,
): BackdropMeta => {
  const normalizedKey = canonicalAssetKey(key) || key;
  const existing = Object.entries(meta.images).find(
    ([k]) => canonicalAssetKey(k) === normalizedKey,
  );
  if (existing && existing[0] !== normalizedKey) {
    const rest = { ...meta.images };
    delete rest[existing[0]];
    return { v: 1, images: { ...rest, [normalizedKey]: stats } };
  }
  return { v: 1, images: { ...meta.images, [normalizedKey]: stats } };
};

export const removeImageStats = (
  meta: BackdropMeta,
  key: string,
): BackdropMeta => {
  const normalizedKey = canonicalAssetKey(key) || key;
  const images: Record<string, ImageStats> = {};
  for (const [k, value] of Object.entries(meta.images)) {
    if ((canonicalAssetKey(k) || k) === normalizedKey) continue;
    images[k] = value;
  }
  return { v: 1, images };
};

/** 只保留当前仍在使用的图片条目（防止 meta 累积历史条目） */
export const pruneBackdropMeta = (
  meta: BackdropMeta,
  activeKeys: string[],
): BackdropMeta => {
  const keep = new Set(
    activeKeys.map((key) => canonicalAssetKey(key) || key).filter(Boolean),
  );
  const images: Record<string, ImageStats> = {};
  for (const [k, value] of Object.entries(meta.images)) {
    const normalizedKey = canonicalAssetKey(k) || k;
    if (keep.has(normalizedKey)) images[normalizedKey] = value;
  }
  return { v: 1, images };
};
