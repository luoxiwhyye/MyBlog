// ============================================
// utils/backdrop/sampler.ts
// 背景图采样（浏览器适配器 + 可单测的纯像素统计）
//
// 采样器只负责「测量」：把图片按 CSS `cover` + 焦点裁成视口区域，缩到 64×36，
// 输出 ImageStats（分位像素 / 区域 / 饱和度 / 主色相）。
// 不包含任何设计决策（α 由 fit.ts 解算）。
// ============================================

import { relativeLuminance, type Rgb } from "./contrast";
import type { ImageStats, RegionStats } from "./stats";
import { QUANTILES, SCRIM_GEOMETRY, SCRIM_TOP_BAND } from "./tokens";

export interface SampledPixels {
  width: number;
  height: number;
  /** RGBA 顺序（canvas ImageData.data） */
  data: ArrayLike<number>;
}

export interface ImageStatsMeta {
  w: number;
  h: number;
  refAspect: number;
  focal: { x: number; y: number };
}

const clampFocal = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : 50;

const isCenterRegion = (nx: number, ny: number): boolean => {
  const dx = (nx - SCRIM_GEOMETRY.cx) / SCRIM_GEOMETRY.rx;
  const dy = (ny - SCRIM_GEOMETRY.cy) / SCRIM_GEOMETRY.ry;
  return dx * dx + dy * dy <= 1;
};

const isTopRegion = (_nx: number, ny: number): boolean =>
  ny < SCRIM_TOP_BAND;

const comparePixels = (
  a: { luma: number; rgb: Rgb },
  b: { luma: number; rgb: Rgb },
): number =>
  a.luma - b.luma ||
  a.rgb[0] - b.rgb[0] ||
  a.rgb[1] - b.rgb[1] ||
  a.rgb[2] - b.rgb[2];

const regionStatsFrom = (
  pixels: SampledPixels,
  include: (nx: number, ny: number) => boolean,
): RegionStats => {
  const collected: Array<{ luma: number; rgb: Rgb }> = [];
  let lumaSum = 0;
  const { width, height, data } = pixels;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) / width;
      const ny = (y + 0.5) / height;
      if (!include(nx, ny)) continue;
      const offset = (y * width + x) * 4;
      const rgb: Rgb = [
        data[offset] ?? 0,
        data[offset + 1] ?? 0,
        data[offset + 2] ?? 0,
      ];
      const luma = relativeLuminance(rgb);
      lumaSum += luma;
      collected.push({ luma, rgb });
    }
  }

  if (collected.length === 0) {
    return { samples: [[0, 0, 0]], meanLuma: 0 };
  }

  collected.sort(comparePixels);
  const last = collected.length - 1;
  const samples: Rgb[] = QUANTILES.map((quantile) => {
    const index = Math.min(
      last,
      Math.max(0, Math.round(quantile * last)),
    );
    const rgb = collected[index].rgb;
    return [
      Math.round(rgb[0]),
      Math.round(rgb[1]),
      Math.round(rgb[2]),
    ] as Rgb;
  });

  return {
    samples,
    meanLuma: Number((lumaSum / collected.length).toFixed(4)),
  };
};

const computeAverageSatHue = (pixels: SampledPixels): { sat: number; hue: number } => {
  const { width, height, data } = pixels;
  let satSum = 0;
  let count = 0;
  let weightSum = 0;
  let cosSum = 0;
  let sinSum = 0;

  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4;
    const r = (data[offset] ?? 0) / 255;
    const g = (data[offset + 1] ?? 0) / 255;
    const b = (data[offset + 2] ?? 0) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max <= 0 ? 0 : (max - min) / max;
    satSum += sat;
    count += 1;

    if (sat > 0.05 && max > 0) {
      let hueDeg = 0;
      if (max === r) {
        hueDeg = ((g - b) / (max - min)) % 6;
      } else if (max === g) {
        hueDeg = (b - r) / (max - min) + 2;
      } else {
        hueDeg = (r - g) / (max - min) + 4;
      }
      const hueRad = ((hueDeg * 60 * Math.PI) / 180 + Math.PI * 2) % (Math.PI * 2);
      cosSum += Math.cos(hueRad) * sat;
      sinSum += Math.sin(hueRad) * sat;
      weightSum += sat;
    }
  }

  const sat = count > 0 ? Number((satSum / count).toFixed(3)) : 0;
  if (weightSum <= 0) return { sat, hue: 0 };
  const hue = ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360;
  return { sat, hue: Number(hue.toFixed(1)) };
};

/** 从一张已经缩放到视口比例的像素矩阵计算完整 ImageStats（纯函数，可单测） */
export const computeImageStatsFromPixels = (
  pixels: SampledPixels,
  meta: ImageStatsMeta,
): ImageStats => {
  const focal = { x: clampFocal(meta.focal.x), y: clampFocal(meta.focal.y) };
  const full = regionStatsFrom(pixels, () => true);
  const top = regionStatsFrom(pixels, isTopRegion);
  const center = regionStatsFrom(pixels, isCenterRegion);
  const { sat, hue } = computeAverageSatHue(pixels);

  return {
    v: 1,
    w: meta.w,
    h: meta.h,
    refAspect: meta.refAspect,
    full,
    regions: { top, center },
    sat,
    hue,
    focal,
  };
};

export interface CoverCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

/**
 * 复刻 CSS `background-size: cover` 的源矩形计算（focal 为百分比 0..100）。
 * 与浏览器行为一致：横向溢出按 focal.x 取裁切起点，纵向溢出按 focal.y。
 */
export const coverCrop = (
  sourceWidth: number,
  sourceHeight: number,
  refAspect: number,
  focal: { x: number; y: number },
): CoverCropRect => {
  const imageAspect = sourceWidth / sourceHeight;
  if (imageAspect > refAspect) {
    const sWidth = sourceHeight * refAspect;
    return {
      sx: (sourceWidth - sWidth) * (clampFocal(focal.x) / 100),
      sy: 0,
      sWidth,
      sHeight: sourceHeight,
    };
  }
  const sHeight = sourceWidth / refAspect;
  return {
    sx: 0,
    sy: (sourceHeight - sHeight) * (clampFocal(focal.y) / 100),
    sWidth: sourceWidth,
    sHeight,
  };
};

export interface ImageStatsSampleOptions {
  /** 采样时假设的视口宽高比（桌面 16/9，移动端 9/16） */
  refAspect: number;
  focal?: { x: number; y: number };
  sampleWidth?: number;
  sampleHeight?: number;
}

const loadHtmlImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("背景图加载失败"));
    image.src = src;
  });

/**
 * 浏览器端采样入口：Blob/File → ImageStats。
 * - 优先 createImageBitmap（避开主线程解码）；不可用时回退 Image + objectURL。
 * - 只能在浏览器环境调用（SSR 下会被 composable 的 onMounted 守卫住）。
 */
export const sampleImageStats = async (
  blob: Blob,
  options: ImageStatsSampleOptions,
): Promise<ImageStats> => {
  if (typeof document === "undefined") {
    throw new Error("sampleImageStats 只能在浏览器环境调用");
  }

  const sampleWidth = options.sampleWidth ?? 64;
  const sampleHeight = options.sampleHeight ?? 36;
  const focal = {
    x: clampFocal(options.focal?.x ?? 50),
    y: clampFocal(options.focal?.y ?? 50),
  };

  let bitmap: ImageBitmap | null = null;
  let objectUrl = "";

  try {
    let source: CanvasImageSource;
    let sourceWidth = 0;
    let sourceHeight = 0;

    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(blob);
      source = bitmap;
      sourceWidth = bitmap.width;
      sourceHeight = bitmap.height;
    } else {
      objectUrl = URL.createObjectURL(blob);
      const image = await loadHtmlImage(objectUrl);
      source = image;
      sourceWidth = image.naturalWidth;
      sourceHeight = image.naturalHeight;
    }

    if (!sourceWidth || !sourceHeight) {
      throw new Error("背景图尺寸无效");
    }

    const refAspect =
      options.refAspect > 0 ? options.refAspect : sourceWidth / sourceHeight;
    const crop = coverCrop(sourceWidth, sourceHeight, refAspect, focal);

    const canvas = document.createElement("canvas");
    canvas.width = sampleWidth;
    canvas.height = sampleHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法创建 2d 上下文");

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
    );

    const { data } = context.getImageData(0, 0, sampleWidth, sampleHeight);
    return computeImageStatsFromPixels(
      { width: sampleWidth, height: sampleHeight, data },
      {
        w: sourceWidth,
        h: sourceHeight,
        refAspect,
        focal,
      },
    );
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
};
