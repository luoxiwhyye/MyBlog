// ============================================
// 后台侧：上传前本地采样（File → ImageStats）
// 与前台 myblog-blog/utils/backdrop/sampler.ts 同算法（分位点 / 区域几何一致）。
// 只做「测量」：把图片按 cover 裁到视口比例，缩到 64×36，输出亮度分位像素。
// ============================================

import { relativeLuminance, type Rgb } from './backdropContrast'
import type { ImageStats, RegionStats } from './backdropMeta'

const QUANTILES = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99] as const
const SCRIM_GEOMETRY = { cx: 0.5, cy: 0.46, rx: 0.62, ry: 0.56 } as const
const TOP_BAND = 0.12

interface SampledPixels {
  width: number
  height: number
  data: ArrayLike<number>
}

const clampFocal = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50

const isCenterRegion = (nx: number, ny: number): boolean => {
  const dx = (nx - SCRIM_GEOMETRY.cx) / SCRIM_GEOMETRY.rx
  const dy = (ny - SCRIM_GEOMETRY.cy) / SCRIM_GEOMETRY.ry
  return dx * dx + dy * dy <= 1
}

const regionStatsFrom = (
  pixels: SampledPixels,
  include: (nx: number, ny: number) => boolean,
): RegionStats => {
  const collected: Array<{ luma: number; rgb: Rgb }> = []
  let lumaSum = 0
  const { width, height, data } = pixels

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) / width
      const ny = (y + 0.5) / height
      if (!include(nx, ny)) continue
      const offset = (y * width + x) * 4
      const rgb: Rgb = [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0]
      const luma = relativeLuminance(rgb)
      lumaSum += luma
      collected.push({ luma, rgb })
    }
  }

  if (collected.length === 0) return { samples: [[0, 0, 0]], meanLuma: 0 }

  collected.sort(
    (a, b) => a.luma - b.luma || a.rgb[0] - b.rgb[0] || a.rgb[1] - b.rgb[1] || a.rgb[2] - b.rgb[2],
  )
  const last = collected.length - 1
  const samples: Rgb[] = QUANTILES.map((quantile) => {
    const index = Math.min(last, Math.max(0, Math.round(quantile * last)))
    const rgb = collected[index]?.rgb ?? [0, 0, 0]
    return [Math.round(rgb[0]), Math.round(rgb[1]), Math.round(rgb[2])] as Rgb
  })

  return { samples, meanLuma: Number((lumaSum / collected.length).toFixed(4)) }
}

const averageSatHue = (pixels: SampledPixels): { sat: number; hue: number } => {
  const { width, height, data } = pixels
  let satSum = 0
  let count = 0
  let weightSum = 0
  let cosSum = 0
  let sinSum = 0

  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4
    const r = (data[offset] ?? 0) / 255
    const g = (data[offset + 1] ?? 0) / 255
    const b = (data[offset + 2] ?? 0) / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const sat = max <= 0 ? 0 : (max - min) / max
    satSum += sat
    count += 1
    if (sat > 0.05 && max > 0) {
      let hueDeg = 0
      if (max === r) hueDeg = ((g - b) / (max - min)) % 6
      else if (max === g) hueDeg = (b - r) / (max - min) + 2
      else hueDeg = (r - g) / (max - min) + 4
      const hueRad = ((hueDeg * 60 * Math.PI) / 180 + Math.PI * 2) % (Math.PI * 2)
      cosSum += Math.cos(hueRad) * sat
      sinSum += Math.sin(hueRad) * sat
      weightSum += sat
    }
  }

  const sat = count > 0 ? Number((satSum / count).toFixed(3)) : 0
  if (weightSum <= 0) return { sat, hue: 0 }
  const hue = ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360
  return { sat, hue: Number(hue.toFixed(1)) }
}

const coverCrop = (
  sourceWidth: number,
  sourceHeight: number,
  refAspect: number,
  focal: { x: number; y: number },
) => {
  const imageAspect = sourceWidth / sourceHeight
  if (imageAspect > refAspect) {
    const sWidth = sourceHeight * refAspect
    return {
      sx: (sourceWidth - sWidth) * (clampFocal(focal.x) / 100),
      sy: 0,
      sWidth,
      sHeight: sourceHeight,
    }
  }
  const sHeight = sourceWidth / refAspect
  return {
    sx: 0,
    sy: (sourceHeight - sHeight) * (clampFocal(focal.y) / 100),
    sWidth: sourceWidth,
    sHeight,
  }
}

export interface BackdropSampleOptions {
  refAspect: number
  focal?: { x: number; y: number }
  sampleWidth?: number
  sampleHeight?: number
}

/** File/Blob → ImageStats（后台在用户选中背景图后调用，结果随表单一并保存） */
export const sampleImageStats = async (
  blob: Blob,
  options: BackdropSampleOptions,
): Promise<ImageStats> => {
  if (typeof document === 'undefined') {
    throw new Error('sampleImageStats 只能在浏览器环境调用')
  }

  const sampleWidth = options.sampleWidth ?? 64
  const sampleHeight = options.sampleHeight ?? 36
  const focal = {
    x: clampFocal(options.focal?.x ?? 50),
    y: clampFocal(options.focal?.y ?? 50),
  }

  let bitmap: ImageBitmap | null = null
  let objectUrl = ''
  try {
    let source: CanvasImageSource
    let sourceWidth = 0
    let sourceHeight = 0

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blob)
      source = bitmap
      sourceWidth = bitmap.width
      sourceHeight = bitmap.height
    } else {
      objectUrl = URL.createObjectURL(blob)
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.decoding = 'async'
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('背景图加载失败'))
        img.src = objectUrl
      })
      source = image
      sourceWidth = image.naturalWidth
      sourceHeight = image.naturalHeight
    }

    if (!sourceWidth || !sourceHeight) throw new Error('背景图尺寸无效')
    const refAspect = options.refAspect > 0 ? options.refAspect : sourceWidth / sourceHeight
    const crop = coverCrop(sourceWidth, sourceHeight, refAspect, focal)

    const canvas = document.createElement('canvas')
    canvas.width = sampleWidth
    canvas.height = sampleHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('无法创建 2d 上下文')
    context.drawImage(
      source,
      crop.sx,
      crop.sy,
      crop.sWidth,
      crop.sHeight,
      0,
      0,
      sampleWidth,
      sampleHeight,
    )
    const { data } = context.getImageData(0, 0, sampleWidth, sampleHeight)
    const pixels: SampledPixels = { width: sampleWidth, height: sampleHeight, data }

    const full = regionStatsFrom(pixels, () => true)
    const top = regionStatsFrom(pixels, (_nx, ny) => ny < TOP_BAND)
    const center = regionStatsFrom(pixels, isCenterRegion)
    const { sat, hue } = averageSatHue(pixels)

    return {
      v: 1,
      w: sourceWidth,
      h: sourceHeight,
      refAspect,
      full,
      regions: { top, center },
      sat,
      hue,
      focal,
    }
  } finally {
    bitmap?.close?.()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}
