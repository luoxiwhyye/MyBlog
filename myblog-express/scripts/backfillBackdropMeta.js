/**
 * 一次性脚本：为「已配置的 4 张背景图」生成背景适配数据 site_bg_meta
 *
 * 背景中立层（Backdrop-Agnostic Layer）在前台按 site_bg_meta 里的图片统计
 * （分位亮度 / 区域统计）自动解算遮罩与衬底强度。后台上传背景图时会自动写入；
 * 本脚本用于给「升级前就已存在的背景图」补齐统计（幂等，可重复执行）。
 *
 * 用法：
 *   node scripts/backfillBackdropMeta.js            写入 site_bg_meta
 *   node scripts/backfillBackdropMeta.js --dry-run  只打印统计，不写库
 *
 * 说明：
 *   - 只写 setting 表一条 text 记录，不改表结构、不需要双端同步；
 *   - 直连库写入后必须清 Redis 的 settings 缓存（cache.invalidate 在 lazyConnect 下是 no-op，
 *     所以先显式 connect）；
 *   - 统计公式与前台 myblog-blog/utils/backdrop/{sampler,stats}.ts 保持一致
 *     （分位点 [0.01,0.05,0.25,0.5,0.75,0.95,0.99]、区域几何 62%/56% at 50%/46%、顶栏带 12%）。
 */

const path = require("path");
const fs = require("fs");
const pool = require("../config/database");
const Setting = require("../models/Setting");
const cache = require("../middleware/cache");
const { getRedis } = require("../config/redis");

let sharp = null;
try {
  sharp = require("sharp");
} catch {
  // sharp 是可选依赖（见 utils/sharpConverter.js）
}

const UPLOADS_ROOT = path.resolve(__dirname, "../uploads");
const BG_KEYS = [
  "site_bg_light",
  "site_bg_dark",
  "site_bg_light_mobile",
  "site_bg_dark_mobile",
];
const META_KEY = "site_bg_meta";
const QUANTILES = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99];
const SCRIM = { cx: 0.5, cy: 0.46, rx: 0.62, ry: 0.56 };
const TOP_BAND = 0.12;
const SAMPLE_W = 64;
const SAMPLE_H = 36;

const canonicalAssetKey = (url) => {
  if (!url) return "";
  const matched = /\/uploads\/[^?#\s]*/.exec(url);
  if (matched) return matched[0];
  return String(url).split("#")[0];
};

const urlToFilePath = (url) => {
  const key = canonicalAssetKey(url);
  if (!key.startsWith("/uploads/")) return null;
  const relative = decodeURIComponent(key.slice("/uploads/".length));
  const full = path.resolve(UPLOADS_ROOT, relative);
  if (full !== UPLOADS_ROOT && !full.startsWith(`${UPLOADS_ROOT}${path.sep}`)) {
    return null; // 防目录穿越
  }
  return full;
};

// ===== 与前台 sampler.ts 一致的统计公式 =====
const linearize = (value) => {
  const c = Math.min(255, Math.max(0, value)) / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
const luminance = (r, g, b) =>
  0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);

const regionStats = (pixels, include) => {
  const list = [];
  let sum = 0;
  for (let y = 0; y < SAMPLE_H; y += 1) {
    for (let x = 0; x < SAMPLE_W; x += 1) {
      const nx = (x + 0.5) / SAMPLE_W;
      const ny = (y + 0.5) / SAMPLE_H;
      if (!include(nx, ny)) continue;
      const i = (y * SAMPLE_W + x) * 3;
      const r = pixels[i] ?? 0;
      const g = pixels[i + 1] ?? 0;
      const b = pixels[i + 2] ?? 0;
      const luma = luminance(r, g, b);
      sum += luma;
      list.push({ luma, r, g, b });
    }
  }
  if (!list.length) return { samples: [[0, 0, 0]], meanLuma: 0 };
  list.sort(
    (a, b) => a.luma - b.luma || a.r - b.r || a.g - b.g || a.b - b.b,
  );
  const last = list.length - 1;
  const samples = QUANTILES.map((q) => {
    const item = list[Math.min(last, Math.max(0, Math.round(q * last)))];
    return [item.r, item.g, item.b];
  });
  return { samples, meanLuma: Number((sum / list.length).toFixed(4)) };
};

const satHue = (pixels) => {
  let satSum = 0;
  let weightSum = 0;
  let cosSum = 0;
  let sinSum = 0;
  const total = SAMPLE_W * SAMPLE_H;
  for (let i = 0; i < total; i += 1) {
    const r = (pixels[i * 3] ?? 0) / 255;
    const g = (pixels[i * 3 + 1] ?? 0) / 255;
    const b = (pixels[i * 3 + 2] ?? 0) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max <= 0 ? 0 : (max - min) / max;
    satSum += sat;
    if (sat > 0.05 && max > 0) {
      let deg = 0;
      if (max === r) deg = ((g - b) / (max - min)) % 6;
      else if (max === g) deg = (b - r) / (max - min) + 2;
      else deg = (r - g) / (max - min) + 4;
      const rad =
        ((deg * 60 * Math.PI) / 180 + Math.PI * 2) % (Math.PI * 2);
      cosSum += Math.cos(rad) * sat;
      sinSum += Math.sin(rad) * sat;
      weightSum += sat;
    }
  }
  const sat = Number((satSum / total).toFixed(3));
  if (weightSum <= 0) return { sat, hue: 0 };
  const hue = ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360;
  return { sat, hue: Number(hue.toFixed(1)) };
};

const analyzeFile = async (filePath, refAspect) => {
  const metadata = await sharp(filePath).metadata();
  const { data, info } = await sharp(filePath)
    .rotate()
    .resize(SAMPLE_W, SAMPLE_H, { fit: "cover", position: "centre" })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3 || data.length < SAMPLE_W * SAMPLE_H * 3) {
    throw new Error(`采样结果通道数异常：${info.channels}`);
  }
  const full = regionStats(data, () => true);
  const top = regionStats(data, (_nx, ny) => ny < TOP_BAND);
  const center = regionStats(
    data,
    (nx, ny) =>
      ((nx - SCRIM.cx) / SCRIM.rx) ** 2 + ((ny - SCRIM.cy) / SCRIM.ry) ** 2 <= 1,
  );
  const { sat, hue } = satHue(data);
  return {
    v: 1,
    w: metadata.width || SAMPLE_W,
    h: metadata.height || SAMPLE_H,
    refAspect,
    full,
    regions: { top, center },
    sat,
    hue,
    focal: { x: 50, y: 50 },
  };
};

const main = async () => {
  const dryRun = process.argv.includes("--dry-run");
  if (!sharp) {
    console.error("[backdrop] 未安装 sharp，无法读取图片（请先 npm install）");
    process.exit(1);
  }

  const settings = await Setting.getSettings();
  const images = {};
  let missing = 0;

  for (const key of BG_KEYS) {
    const url = settings[key]?.value || "";
    if (!url) continue;
    const assetKey = canonicalAssetKey(url);
    const filePath = urlToFilePath(url);
    if (!filePath || !fs.existsSync(filePath)) {
      console.warn(`[backdrop] ${key} 对应的文件不存在，跳过：${url}`);
      missing += 1;
      continue;
    }
    const refAspect = key.includes("mobile") ? 9 / 16 : 16 / 9;
    try {
      const stats = await analyzeFile(filePath, refAspect);
      images[assetKey] = stats;
      console.log(
        `[backdrop] ${key} → ${assetKey}：meanLuma=${stats.full.meanLuma} p01=${stats.full.samples[0]} p99=${stats.full.samples.at(-1)}`,
      );
    } catch (err) {
      console.warn(`[backdrop] ${key} 采样失败：${err.message}`);
      missing += 1;
    }
  }

  if (!Object.keys(images).length) {
    console.log("[backdrop] 没有可分析的背景图（未配置或文件缺失）");
    return;
  }

  const meta = { v: 1, images };

  if (dryRun) {
    console.log("[backdrop] --dry-run：未写库。生成的 JSON：");
    console.log(JSON.stringify(meta, null, 2));
    return;
  }

  await Setting.upsertSetting(
    META_KEY,
    JSON.stringify(meta),
    "text",
    "背景适配数据（自动生成）",
  );
  console.log(
    `[backdrop] 已写入 ${META_KEY}（${Object.keys(images).length} 张图${missing ? `，${missing} 张跳过` : ""}）`,
  );

  // 直连库写入后必须清缓存：lazyConnect 下 invalidate 会静默 no-op，先显式 connect
  try {
    const redis = getRedis();
    if (redis && redis.status !== "ready") {
      await redis.connect();
    }
    const removed = await cache.invalidate("settings");
    console.log(`[backdrop] 已清理 settings 缓存（${removed ?? 0} 个键）`);
    if (redis && redis.status === "ready") await redis.quit();
  } catch (err) {
    console.warn(
      `[backdrop] 清缓存失败（可稍后手动清）：${err.message}`,
    );
  }
};

main()
  .catch((err) => {
    console.error("[backdrop] 执行失败：", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
