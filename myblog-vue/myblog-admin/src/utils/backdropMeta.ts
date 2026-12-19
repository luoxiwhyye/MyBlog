// ============================================
// 后台侧：背景适配数据契约（site_bg_meta）
// 与前台 myblog-blog/utils/backdrop/stats.ts 的 v1 schema 保持一致。
// 后台只负责「测量并写入」，α 的解算在前台完成（令牌只在那边）。
// ============================================

import type { Rgb } from './backdropContrast'

export interface RegionStats {
  samples: Rgb[]
  meanLuma: number
}

export interface ImageStats {
  v: 1
  w: number
  h: number
  refAspect: number
  full: RegionStats
  regions: { top: RegionStats; center: RegionStats }
  sat: number
  hue: number
  focal: { x: number; y: number }
}

export interface BackdropMeta {
  v: 1
  images: Record<string, ImageStats>
}

export const BACKDROP_META_VERSION = 1

const MAX_META_BYTES = 32768
const MAX_IMAGES = 16
const MAX_SAMPLES = 16

export const canonicalAssetKey = (url?: string | null): string => {
  if (!url) return ''
  const uploads = /\/uploads\/[^?#\s]*/.exec(url)
  if (uploads) return uploads[0] ?? ''
  return url.split('#')[0] ?? ''
}

const toFiniteNumber = (value: unknown, min: number, max: number): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(max, Math.max(min, value))
}

const normalizeRegion = (input: unknown): RegionStats | null => {
  if (!input || typeof input !== 'object') return null
  const obj = input as Record<string, unknown>
  if (!Array.isArray(obj.samples) || obj.samples.length === 0 || obj.samples.length > MAX_SAMPLES) {
    return null
  }
  const samples: Rgb[] = []
  for (const raw of obj.samples) {
    if (!Array.isArray(raw) || raw.length < 3) return null
    const r = toFiniteNumber(raw[0], 0, 255)
    const g = toFiniteNumber(raw[1], 0, 255)
    const b = toFiniteNumber(raw[2], 0, 255)
    if (r === null || g === null || b === null) return null
    samples.push([r, g, b])
  }
  const meanLuma = toFiniteNumber(obj.meanLuma, 0, 1)
  if (meanLuma === null) return null
  return { samples, meanLuma }
}

export const normalizeImageStats = (input: unknown): ImageStats | null => {
  if (!input || typeof input !== 'object') return null
  const obj = input as Record<string, unknown>
  if (obj.v !== BACKDROP_META_VERSION) return null

  const positiveOrNull = (value: unknown, max: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? Math.min(max, value)
      : null
  const w = positiveOrNull(obj.w, 100000)
  const h = positiveOrNull(obj.h, 100000)
  const refAspect = positiveOrNull(obj.refAspect, 10)
  if (w === null || h === null || refAspect === null) return null

  const full = normalizeRegion(obj.full)
  if (!full) return null
  const regionsRaw = obj.regions as Record<string, unknown> | undefined
  const top = normalizeRegion(regionsRaw?.top)
  const center = normalizeRegion(regionsRaw?.center)
  if (!top || !center) return null

  const focalRaw = obj.focal as Record<string, unknown> | undefined
  const focalX = toFiniteNumber(focalRaw?.x, 0, 100) ?? 50
  const focalY = toFiniteNumber(focalRaw?.y, 0, 100) ?? 50

  return {
    v: 1,
    w,
    h,
    refAspect,
    full,
    regions: { top, center },
    sat: toFiniteNumber(obj.sat, 0, 1) ?? 0,
    hue: toFiniteNumber(obj.hue, 0, 360) ?? 0,
    focal: { x: focalX, y: focalY },
  }
}

export const parseBackdropMeta = (raw?: string | null): BackdropMeta | null => {
  if (typeof raw !== 'string' || !raw.trim()) return null
  if (raw.length > MAX_META_BYTES) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const obj = parsed as Record<string, unknown>
  if (obj.v !== BACKDROP_META_VERSION) return null
  if (!obj.images || typeof obj.images !== 'object') return null

  const images: Record<string, ImageStats> = {}
  let count = 0
  for (const [key, value] of Object.entries(obj.images as Record<string, unknown>)) {
    if (count >= MAX_IMAGES) break
    const normalized = normalizeImageStats(value)
    if (!normalized) continue
    images[canonicalAssetKey(key) || key] = normalized
    count += 1
  }
  return { v: 1, images }
}

export const upsertImageStats = (meta: BackdropMeta, key: string, stats: ImageStats): BackdropMeta => {
  const normalizedKey = canonicalAssetKey(key) || key
  const images: Record<string, ImageStats> = {}
  for (const [k, value] of Object.entries(meta.images)) {
    if ((canonicalAssetKey(k) || k) === normalizedKey) continue
    images[k] = value
  }
  images[normalizedKey] = stats
  return { v: 1, images }
}

export const removeImageStats = (meta: BackdropMeta, key: string): BackdropMeta => {
  const normalizedKey = canonicalAssetKey(key) || key
  const images: Record<string, ImageStats> = {}
  for (const [k, value] of Object.entries(meta.images)) {
    if ((canonicalAssetKey(k) || k) === normalizedKey) continue
    images[k] = value
  }
  return { v: 1, images }
}

export const pruneBackdropMeta = (meta: BackdropMeta, activeKeys: string[]): BackdropMeta => {
  const keep = new Set(activeKeys.map((key) => canonicalAssetKey(key) || key).filter(Boolean))
  const images: Record<string, ImageStats> = {}
  for (const [k, value] of Object.entries(meta.images)) {
    const normalizedKey = canonicalAssetKey(k) || k
    if (keep.has(normalizedKey)) images[normalizedKey] = value
  }
  return { v: 1, images }
}
