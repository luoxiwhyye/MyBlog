// ============================================
// composables/useBackdrop.ts
// 背景中立层唯一接线点：settings → meta → solveFit → <style> 注入（SSR 直出）
// + 客户端 fallback（缺 meta 时用同源缩略图采样并缓存到 localStorage）
//
// 依赖方向：本文件是唯一 import 采样器/求解器的地方；组件只消费 CSS 变量。
// ============================================

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { getThumbWebpUrl, normalizeAssetUrl } from "~/utils/image";
import {
  buildBackdropCss,
  canonicalAssetKey,
  normalizeImageStats,
  parseBackdropMeta,
  sampleImageStats,
  solveFit,
  type BackdropMode,
  type ImageStats,
} from "~/utils/backdrop";

const CACHE_PREFIX = "myblog:backdrop:v1:";
const DESKTOP_ASPECT = 16 / 9;
const MOBILE_ASPECT = 9 / 16;
const ASPECT_TOLERANCE = 0.05;
const MAX_CACHED_ENTRIES = 8;

type AspectTag = "d" | "m";

const aspectTag = (mobile: boolean): AspectTag => (mobile ? "m" : "d");
const aspectInput = (tag: AspectTag): number =>
  tag === "m" ? MOBILE_ASPECT : DESKTOP_ASPECT;

const readCachedStats = (
  assetKey: string,
  tag: AspectTag,
): ImageStats | null => {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${assetKey}|${tag}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { stats?: unknown };
    return normalizeImageStats(parsed?.stats);
  } catch {
    return null;
  }
};

const writeCachedStats = (
  assetKey: string,
  tag: AspectTag,
  stats: ImageStats,
): void => {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      `${CACHE_PREFIX}${assetKey}|${tag}`,
      JSON.stringify({ ts: Date.now(), stats }),
    );

    // 简单 LRU：条目超出上限时删除时间戳最早的
    const entries: Array<[string, number]> = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const storageKey = localStorage.key(i);
      if (!storageKey?.startsWith(CACHE_PREFIX)) continue;
      let ts = 0;
      try {
        ts =
          Number(
            (JSON.parse(localStorage.getItem(storageKey) || "{}") as {
              ts?: unknown;
            }).ts,
          ) || 0;
      } catch {
        ts = 0;
      }
      entries.push([storageKey, ts]);
    }
    if (entries.length > MAX_CACHED_ENTRIES) {
      entries.sort((a, b) => a[1] - b[1]);
      for (const [storageKey] of entries.slice(
        0,
        entries.length - MAX_CACHED_ENTRIES,
      )) {
        localStorage.removeItem(storageKey);
      }
    }
  } catch {
    // 隐私模式 / 配额满：仅保留内存态，不影响渲染
  }
};

export const useBackdrop = () => {
  const settingsStore = useSettingsStore();
  const themeStore = useThemeStore();

  const meta = computed(() =>
    parseBackdropMeta(settingsStore.getSetting("site_bg_meta")),
  );
  const bgLight = computed(() =>
    normalizeAssetUrl(settingsStore.getSetting("site_bg_light")),
  );
  const bgDark = computed(() =>
    normalizeAssetUrl(settingsStore.getSetting("site_bg_dark")),
  );
  const bgLightMobile = computed(() =>
    normalizeAssetUrl(settingsStore.getSetting("site_bg_light_mobile")),
  );
  const bgDarkMobile = computed(() =>
    normalizeAssetUrl(settingsStore.getSetting("site_bg_dark_mobile")),
  );

  /** 客户端 fallback / 缓存结果（key = canonicalKey|d|m） */
  const runtimeStats = ref<Record<string, ImageStats>>({});
  const mounted = ref(false);
  const isMobileViewport = ref(false);
  const inflight = new Set<string>();

  const pickStats = (url: string, tag: AspectTag): ImageStats | null => {
    if (!url) return null;
    const key = canonicalAssetKey(url);
    if (!key) return null;

    const expectedAspect = aspectInput(tag);
    const shipped = meta.value?.images[key];
    // meta 的 refAspect 必须与当前槽位一致：移动端槽位复用桌面图时，
    // 桌面图的区域统计不适用，交给运行时按移动端比例重新采样。
    if (
      shipped &&
      Math.abs(shipped.refAspect - expectedAspect) <= ASPECT_TOLERANCE
    ) {
      return shipped;
    }

    return runtimeStats.value[`${key}|${tag}`] ?? null;
  };

  const desktopLightStats = computed(() => pickStats(bgLight.value, "d"));
  const desktopDarkStats = computed(() => pickStats(bgDark.value, "d"));
  const mobileLightStats = computed(() =>
    pickStats(bgLightMobile.value || bgLight.value, "m"),
  );
  const mobileDarkStats = computed(() =>
    pickStats(bgDarkMobile.value || bgDark.value, "m"),
  );

  const slots = computed(() => ({
    desktopLight: solveFit(desktopLightStats.value, "light"),
    desktopDark: solveFit(desktopDarkStats.value, "dark"),
    mobileLight: solveFit(mobileLightStats.value, "light"),
    mobileDark: solveFit(mobileDarkStats.value, "dark"),
  }));

  const css = computed(() => buildBackdropCss(slots.value));

  useHead(() => ({
    style: [{ key: "myblog-backdrop", innerHTML: css.value }],
  }));

  // ===== 客户端 fallback：只补「当前生效的那一张」缺失的统计 =====
  const activeBgUrl = computed(() => {
    if (isMobileViewport.value) {
      return themeStore.isDark
        ? bgDarkMobile.value || bgDark.value
        : bgLightMobile.value || bgLight.value;
    }
    return themeStore.isDark ? bgDark.value : bgLight.value;
  });

  const activeTag = computed<AspectTag>(() => aspectTag(isMobileViewport.value));
  const activeMode = computed<BackdropMode>(() =>
    themeStore.isDark ? "dark" : "light",
  );

  const fetchStats = async (url: string, tag: AspectTag) => {
    const key = canonicalAssetKey(url);
    if (!key) return;
    const cacheKey = `${key}|${tag}`;
    if (inflight.has(cacheKey)) return;

    // meta 已有（且比例匹配）或运行时已有 → 跳过
    const expectedAspect = aspectInput(tag);
    const shipped = meta.value?.images[key];
    if (
      (shipped &&
        Math.abs(shipped.refAspect - expectedAspect) <= ASPECT_TOLERANCE) ||
      runtimeStats.value[cacheKey]
    ) {
      return;
    }

    const candidates: string[] = [];
    if (key.startsWith("/uploads/")) {
      // 同源 /uploads/** 代理：canvas 不会被跨域污染；缩略图足够小
      const thumb = getThumbWebpUrl(key);
      if (thumb && thumb !== key) candidates.push(thumb);
      candidates.push(key);
    } else {
      candidates.push(url);
    }

    inflight.add(cacheKey);
    try {
      for (const candidate of candidates) {
        try {
          const response = await fetch(candidate, {
            credentials: "same-origin",
          });
          if (!response.ok) continue;
          const blob = await response.blob();
          if (blob.type && !blob.type.startsWith("image/")) continue;
          const stats = await sampleImageStats(blob, {
            refAspect: aspectInput(tag),
          });
          runtimeStats.value = { ...runtimeStats.value, [cacheKey]: stats };
          writeCachedStats(key, tag, stats);
          return;
        } catch {
          // 换下一个候选（缩略图缺失 / 解码失败 / 跨域失败）
        }
      }
    } finally {
      inflight.delete(cacheKey);
    }
  };

  const checkActive = () => {
    const url = activeBgUrl.value;
    if (!url) return;
    const tag = activeTag.value;
    const key = canonicalAssetKey(url);
    if (!key) return;

    const cacheKey = `${key}|${tag}`;
    if (!runtimeStats.value[cacheKey]) {
      const expectedAspect = aspectInput(tag);
      const shipped = meta.value?.images[key];
      const metaUsable =
        shipped &&
        Math.abs(shipped.refAspect - expectedAspect) <= ASPECT_TOLERANCE;
      if (!metaUsable) {
        const cached = readCachedStats(key, tag);
        if (cached) {
          runtimeStats.value = { ...runtimeStats.value, [cacheKey]: cached };
        }
      }
    }

    void fetchStats(url, tag);
  };

  let mediaQuery: MediaQueryList | null = null;
  const handleMediaChange = (event: MediaQueryListEvent) => {
    isMobileViewport.value = event.matches;
  };

  onMounted(() => {
    mounted.value = true;
    mediaQuery = window.matchMedia("(max-width: 768px)");
    isMobileViewport.value = mediaQuery.matches;
    mediaQuery.addEventListener("change", handleMediaChange);
    checkActive();
  });

  onBeforeUnmount(() => {
    mediaQuery?.removeEventListener("change", handleMediaChange);
  });

  watch([activeBgUrl, isMobileViewport], () => {
    if (mounted.value) checkActive();
  });

  return {
    meta,
    slots,
    css,
    activeBgUrl,
    activeMode,
  };
};

