import { describe, it, expect } from "vitest";
import {
  clamp01,
  composite,
  contrastRatio,
  parseHex,
  relativeLuminance,
  type Rgb,
} from "./contrast";

describe("backdrop/contrast", () => {
  it("parseHex 只接受 6 位十六进制", () => {
    expect(parseHex("#000000")).toEqual([0, 0, 0]);
    expect(parseHex("#FFFFFF")).toEqual([255, 255, 255]);
    expect(parseHex(" #18324b ")).toEqual([24, 50, 75]);
    expect(parseHex("#fff")).toBeNull();
    expect(parseHex("18324b")).toBeNull();
  });

  it("clamp01 处理非法数值", () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(0.3)).toBe(0.3);
  });

  it("相对亮度符合 WCAG 已知值（黑 0 / 白 1）", () => {
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 10);
  });

  it("黑白对比度为 21:1，同色为 1:1", () => {
    const black: Rgb = [0, 0, 0];
    const white: Rgb = [255, 255, 255];
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio([12, 34, 56], [12, 34, 56])).toBeCloseTo(1, 10);
  });

  it("composite 在 sRGB 空间逐通道线性插值", () => {
    const mixed = composite([255, 255, 255], [0, 0, 0], 0.5);
    expect(mixed).toEqual([127.5, 127.5, 127.5]);

    const clamped = composite([255, 255, 255], [0, 0, 0], 5);
    expect(clamped).toEqual([255, 255, 255]);

    const none = composite([255, 255, 255], [10, 20, 30], 0);
    expect(none).toEqual([10, 20, 30]);
  });

  it("题面基线：0.7 卡片 + 0.1 veil 压纯黑图的 secondary 不足 4.5", () => {
    // 与设计文档里的最坏情况基线一致（用于防止求解器目标被悄悄放宽）
    const tokens = {
      pageSolid: [241, 249, 255] as Rgb,
      card: [244, 251, 255] as Rgb,
      cardAlpha: 0.7,
      text: { secondary: [63, 96, 117] as Rgb },
    };
    const black: Rgb = [0, 0, 0];
    const effective = composite(
      tokens.card,
      composite(tokens.pageSolid, black, 0.1),
      tokens.cardAlpha,
    );
    expect(contrastRatio(tokens.text.secondary, effective)).toBeLessThan(4.5);
  });
});
