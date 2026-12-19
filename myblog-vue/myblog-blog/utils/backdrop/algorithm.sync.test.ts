import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// ============================================
// 后台算法拷贝的一致性守卫
//
// 管理后台是独立 Vite 项目（不共享源码），为了在「主题色」Tab 里估算
// 「分类色对适配后卡底」的对比度，拷贝了同一套纯函数：
//   myblog-admin/src/utils/backdrop{Contrast,Meta,Sampler,Fit}.ts
// 这里读后台源文件，断言关键常量 / 阈值 / 几何 / 采样分位点与前台一致，
// 防止两边漂移（与 themePresetSync.test.ts 同一套路）。
// ============================================

const adminFile = (name: string): string =>
  readFileSync(
    new URL(`../../../myblog-admin/src/utils/${name}`, import.meta.url),
    "utf8",
  );

describe("背景中立层：前后台（admin 拷贝）算法常量一致", () => {
  it("对比度公式常量一致", () => {
    const src = adminFile("backdropContrast.ts");
    expect(src).toContain("0.03928");
    expect(src).toContain("0.2126");
    expect(src).toContain("0.7152");
    expect(src).toContain("0.0722");
  });

  it("求解器阈值 / 上下限 / 令牌参考色一致", () => {
    const src = adminFile("backdropFit.ts");
    expect(src).toContain("primary: 4.5");
    expect(src).toContain("secondary: 4.5");
    expect(src).toContain("muted: 3.0");
    expect(src).toContain("onImage: 4.5");
    expect(src).toContain("header: 4.5");
    expect(src).toContain("MAX_VEIL = 0.9");
    expect(src).toContain("MAX_SCRIM = 0.95");
    expect(src).toContain("MIN_HEADER = 0.3");
    expect(src).toContain("MAX_HEADER = 0.96");
    // 令牌镜像
    expect(src).toContain("pageSolid: [241, 249, 255]");
    expect(src).toContain("pageSolid: [15, 15, 35]");
    expect(src).toContain("card: [244, 251, 255]");
    expect(src).toContain("card: [22, 33, 62]");
    expect(src).toContain("cardAlpha: 0.7");
    expect(src).toContain("cardAlpha: 0.65");
    // 默认兜底
    expect(src).toContain("veil: 0.12, scrim: 0.72, header: 0.54");
    expect(src).toContain("veil: 0.23, scrim: 0.68, header: 0.35");
  });

  it("采样器分位点 / 区域几何 / 顶栏带一致", () => {
    const src = adminFile("backdropSampler.ts");
    expect(src).toContain(
      "QUANTILES = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99]",
    );
    expect(src).toContain("cx: 0.5, cy: 0.46, rx: 0.62, ry: 0.56");
    expect(src).toContain("TOP_BAND = 0.12");
    expect(src).toContain("sampleWidth ?? 64");
    expect(src).toContain("sampleHeight ?? 36");
  });

  it("数据契约版本与上限一致", () => {
    const src = adminFile("backdropMeta.ts");
    expect(src).toContain("BACKDROP_META_VERSION = 1");
    expect(src).toContain("MAX_META_BYTES = 32768");
    expect(src).toContain("MAX_IMAGES = 16");
  });
});
