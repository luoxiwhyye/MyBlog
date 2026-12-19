import { describe, it, expect } from "vitest";
import { normalizeImageStats } from "./stats";
import {
  computeImageStatsFromPixels,
  coverCrop,
  type SampledPixels,
} from "./sampler";

const solidPixels = (
  width: number,
  height: number,
  color: [number, number, number],
): SampledPixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = color[0];
    data[i * 4 + 1] = color[1];
    data[i * 4 + 2] = color[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
};

const meta = {
  w: 1920,
  h: 1080,
  refAspect: 16 / 9,
  focal: { x: 50, y: 50 },
};

describe("backdrop/sampler", () => {
  describe("coverCrop（复刻 background-size: cover）", () => {
    it("宽图按 focal.x 横向裁切", () => {
      const center = coverCrop(1920, 1080, 1, { x: 50, y: 50 });
      expect(center.sWidth).toBeCloseTo(1080, 5);
      expect(center.sHeight).toBe(1080);
      expect(center.sx).toBeCloseTo(420, 5);
      expect(center.sy).toBe(0);

      const left = coverCrop(1920, 1080, 1, { x: 0, y: 50 });
      expect(left.sx).toBe(0);
      const right = coverCrop(1920, 1080, 1, { x: 100, y: 50 });
      expect(right.sx).toBeCloseTo(840, 5);
    });

    it("竖图按 focal.y 纵向裁切", () => {
      const center = coverCrop(1080, 1920, 1, { x: 50, y: 50 });
      expect(center.sHeight).toBeCloseTo(1080, 5);
      expect(center.sy).toBeCloseTo(420, 5);
      expect(center.sx).toBe(0);
    });

    it("比例相同时不裁切", () => {
      const rect = coverCrop(1600, 900, 16 / 9, { x: 30, y: 70 });
      expect(rect).toEqual({ sx: 0, sy: 0, sWidth: 1600, sHeight: 900 });
    });

    it("focal 越界被夹到 0..100", () => {
      expect(coverCrop(1920, 1080, 1, { x: -50, y: 50 }).sx).toBe(0);
      expect(coverCrop(1920, 1080, 1, { x: 500, y: 50 }).sx).toBeCloseTo(840, 5);
    });
  });

  describe("computeImageStatsFromPixels", () => {
    it("纯黑图：所有分位像素为黑，平均亮度 0", () => {
      const stats = computeImageStatsFromPixels(
        solidPixels(10, 10, [0, 0, 0]),
        meta,
      );
      for (const sample of stats.full.samples) {
        expect(sample).toEqual([0, 0, 0]);
      }
      expect(stats.full.meanLuma).toBe(0);
      expect(stats.regions.top.meanLuma).toBe(0);
      expect(stats.regions.center.meanLuma).toBe(0);
    });

    it("纯白图：分位像素为白，平均亮度 1", () => {
      const stats = computeImageStatsFromPixels(
        solidPixels(10, 10, [255, 255, 255]),
        meta,
      );
      for (const sample of stats.full.samples) {
        expect(sample).toEqual([255, 255, 255]);
      }
      expect(stats.full.meanLuma).toBe(1);
    });

    it("top 区域只取顶部带（10 行时仅第 0 行）", () => {
      const data = new Uint8ClampedArray(10 * 10 * 4);
      // 全白，再把第 0 行改黑
      for (let i = 0; i < 10 * 10; i += 1) {
        data[i * 4] = 255;
        data[i * 4 + 1] = 255;
        data[i * 4 + 2] = 255;
        data[i * 4 + 3] = 255;
      }
      for (let x = 0; x < 10; x += 1) {
        data[x * 4] = 0;
        data[x * 4 + 1] = 0;
        data[x * 4 + 2] = 0;
      }
      const stats = computeImageStatsFromPixels(
        { width: 10, height: 10, data },
        meta,
      );
      expect(stats.regions.top.samples.every((s) => s[0] === 0)).toBe(true);
      // 全图仍包含大量白色像素
      expect(stats.full.samples.at(-1)).toEqual([255, 255, 255]);
    });

    it("饱和红的主色相约 0 度、饱和度为 1", () => {
      const stats = computeImageStatsFromPixels(
        solidPixels(8, 8, [255, 0, 0]),
        meta,
      );
      expect(stats.sat).toBeCloseTo(1, 2);
      expect(stats.hue).toBeLessThan(1);
    });

    it("输出能通过 normalizeImageStats 的回环校验", () => {
      const stats = computeImageStatsFromPixels(
        solidPixels(12, 9, [120, 180, 220]),
        meta,
      );
      expect(normalizeImageStats(stats)).toEqual(stats);
    });
  });
});
