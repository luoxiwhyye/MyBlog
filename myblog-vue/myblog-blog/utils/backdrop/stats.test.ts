import { describe, it, expect } from "vitest";
import {
  canonicalAssetKey,
  emptyBackdropMeta,
  normalizeImageStats,
  parseBackdropMeta,
  pruneBackdropMeta,
  removeImageStats,
  upsertImageStats,
  type ImageStats,
} from "./stats";

const region = () => ({
  samples: [
    [0, 0, 0],
    [128, 128, 128],
    [255, 255, 255],
  ] as [number, number, number][],
  meanLuma: 0.5,
});

const STATS: ImageStats = {
  v: 1,
  w: 1920,
  h: 1080,
  refAspect: 16 / 9,
  full: region(),
  regions: { top: region(), center: region() },
  sat: 0.4,
  hue: 200,
  focal: { x: 50, y: 50 },
};

describe("backdrop/stats", () => {
  it("canonicalAssetKey 把各种 URL 形态归到 /uploads/...", () => {
    expect(canonicalAssetKey("http://localhost:3000/uploads/a/b.jpg")).toBe(
      "/uploads/a/b.jpg",
    );
    expect(canonicalAssetKey("https://api.example.com/uploads/a/b.jpg")).toBe(
      "/uploads/a/b.jpg",
    );
    expect(canonicalAssetKey("/uploads/a/b.jpg?v=2#x")).toBe("/uploads/a/b.jpg");
    expect(canonicalAssetKey("https://cdn.example.com/a.png#hash")).toBe(
      "https://cdn.example.com/a.png",
    );
    expect(canonicalAssetKey("")).toBe("");
    expect(canonicalAssetKey(null)).toBe("");
  });

  it("normalizeImageStats 保留合法结构并补齐缺省字段", () => {
    const normalized = normalizeImageStats({
      ...STATS,
      focal: undefined,
      sat: "x",
      hue: Number.NaN,
    });
    expect(normalized).not.toBeNull();
    expect(normalized!.focal).toEqual({ x: 50, y: 50 });
    expect(normalized!.sat).toBe(0);
    expect(normalized!.hue).toBe(0);
  });

  it("normalizeImageStats 拒绝非法输入", () => {
    expect(normalizeImageStats(null)).toBeNull();
    expect(normalizeImageStats({ ...STATS, v: 2 })).toBeNull();
    expect(normalizeImageStats({ ...STATS, w: 0 })).toBeNull();
    expect(normalizeImageStats({ ...STATS, full: null })).toBeNull();
    expect(
      normalizeImageStats({
        ...STATS,
        full: { samples: [[0, 0]], meanLuma: 0 },
      }),
    ).toBeNull();
    expect(
      normalizeImageStats({ ...STATS, regions: { top: region() } }),
    ).toBeNull();
  });

  it("parseBackdropMeta 处理非法 JSON / 超长 / 版本不符", () => {
    expect(parseBackdropMeta("")).toBeNull();
    expect(parseBackdropMeta("not-json")).toBeNull();
    expect(parseBackdropMeta(JSON.stringify({ v: 2, images: {} }))).toBeNull();
    expect(parseBackdropMeta("x".repeat(40000))).toBeNull();
    expect(parseBackdropMeta(JSON.stringify({ v: 1 }))).toBeNull();
  });

  it("parseBackdropMeta 归一化 key 并丢弃非法条目", () => {
    const raw = JSON.stringify({
      v: 1,
      images: {
        "http://localhost:3000/uploads/x.jpg": STATS,
        "https://api.example.com/uploads/y.jpg": { ...STATS, v: 99 },
      },
    });
    const meta = parseBackdropMeta(raw);
    expect(meta).not.toBeNull();
    expect(Object.keys(meta!.images)).toEqual(["/uploads/x.jpg"]);
  });

  it("upsert / remove / prune 都按 canonical key 操作", () => {
    let meta = emptyBackdropMeta();
    meta = upsertImageStats(meta, "http://localhost:3000/uploads/a.jpg", STATS);
    expect(Object.keys(meta.images)).toEqual(["/uploads/a.jpg"]);

    // 同一张图的绝对 URL 覆盖同一个 key，不产生第二条
    meta = upsertImageStats(meta, "/uploads/a.jpg", STATS);
    expect(Object.keys(meta.images)).toEqual(["/uploads/a.jpg"]);

    meta = upsertImageStats(meta, "/uploads/b.jpg", STATS);
    expect(Object.keys(meta.images)).toHaveLength(2);

    meta = removeImageStats(meta, "https://api.example.com/uploads/a.jpg");
    expect(Object.keys(meta.images)).toEqual(["/uploads/b.jpg"]);

    meta = upsertImageStats(meta, "/uploads/c.jpg", STATS);
    const pruned = pruneBackdropMeta(meta, [
      "http://localhost:3000/uploads/b.jpg",
      "/uploads/missing.jpg",
    ]);
    expect(Object.keys(pruned.images)).toEqual(["/uploads/b.jpg"]);
  });
});
