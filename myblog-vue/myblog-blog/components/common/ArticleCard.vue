<template>
  <article
    v-spotlight="4"
    class="article-card"
    :class="{ 'has-badge': !!badge, 'article-card--hero': variant === 'hero' }"
  >
    <NuxtLink :to="`/article/${article.id}`" class="card-link" :aria-label="article.title">
      <div class="cover">
        <img
          v-if="article.coverImage"
          :src="coverSrc"
          :srcset="coverSrcSet"
          :sizes="coverSizes"
          :alt="article.title"
          :loading="variant === 'hero' ? 'eager' : 'lazy'"
          :fetchpriority="variant === 'hero' ? 'high' : 'auto'"
          decoding="async"
          class="cover-image"
          :class="{ 'cover-fallback': coverFailed }"
          @error="handleCoverError"
        />
        <div v-else class="cover-placeholder">
          <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
          <span>{{ article.title }}</span>
        </div>
        <span v-if="badge" class="cover-badge">{{ badge }}</span>
      </div>
      <div class="content">
        <h3 class="title">
          {{ article.title }}
        </h3>
        <p class="summary">{{ markdownToPlain(article.summary) }}</p>
        <div class="meta">
          <div class="meta-top">
            <span class="category meta-item">{{ article.type.typeName }}</span>
            <span v-for="tag in article.labels" :key="tag.id" class="tag meta-item">
              {{ tag.labelName }}
            </span>
          </div>
          <div class="meta-bottom">
            <time class="date meta-item">{{ formatDate(article.createdAt) }}</time>
            <div class="meta-right">
              <span class="read-time meta-item">
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                {{ readTime }}
              </span>
              <span class="views meta-item">{{ article.viewCount }} 阅读</span>
            </div>
          </div>
        </div>
      </div>
    </NuxtLink>
  </article>
</template>

<script setup lang="ts">
import type { Article } from "~/types";
import { formatDate, estimateReadTime } from "~/utils/format";
import { buildSrcSet } from "~/utils/image";
import { markdownToPlain } from "~/utils/markdown";

const props = withDefaults(
  defineProps<{
    article: Article;
    /** 卡片角标，如 "最新"，为空则不显示 */
    badge?: string;
    /** 卡片变体：grid = 网格卡（默认）；hero = 首页首篇重点卡（整行横排） */
    variant?: "grid" | "hero";
  }>(),
  { badge: "", variant: "grid" },
);

const readTime = computed(() => estimateReadTime(props.article.content || props.article.summary || ""));

// 封面：hero 重点卡用主图（1200px WebP）保证清晰度；grid 网格卡用缩略图（_thumb.webp 400px）
// 减轻移动端流量；变体缺失（sharp 未装 / 原图本身是 webp / 变体被删）时自动回退原图
const {
  src: coverSrc,
  failed: coverFailed,
  onError: handleCoverError,
} = useSmartImage(
  () => props.article.coverImage,
  () => (props.variant === "hero" ? "full" : "thumb"),
);

// 响应式图片：hero 卡占首屏大头（LCP 目标）用视口宽；grid 卡按网格列数估算
const coverSrcSet = computed(() => buildSrcSet(props.article.coverImage).srcset);
const coverSizes = computed(() =>
  props.variant === "hero" ? "100vw" : "(max-width: 640px) 100vw, (max-width: 900px) 50vw, 33vw",
);
</script>

<style lang="scss" scoped>
@use "../../assets/css/abstracts/variables" as *;

.article-card {
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-card-lg);
  overflow: hidden;
  transition:
    box-shadow var(--transition-bounce),
    transform var(--transition-bounce),
    background-color 0.3s,
    border-color 0.3s;
  background: var(--bg-card);
  backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(130%);
}

.article-card:hover {
  box-shadow: var(--shadow-elevated), var(--shadow-glow);
  /* 3D 轻倾斜：--tilt-x / --tilt-y 由 v-spotlight 指令写入（缺省 0deg，不改变原行为） */
  transform: perspective(900px) translateY(-2px) scale(1.005)
    rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg));
  border-color: transparent;
}

.card-link {
  display: block;
  text-decoration: none;
  color: inherit;
}

.cover {
  position: relative;
  aspect-ratio: 16 / 10;
  overflow: hidden;
}

/* ===== Featured 重点卡：整行横排 + 更大图幅 ===== */
.article-card--hero .card-link {
  display: flex;
  flex-direction: row;
}

.article-card--hero .cover {
  flex: 0 0 42%;
  aspect-ratio: 2 / 1;
}

.article-card--hero .content {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: $spacing-6 $spacing-8;
}

.article-card--hero .title {
  font-size: clamp(1.25rem, 2.6vw, 1.8rem);
  font-weight: 700;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  min-height: 0;
}

.article-card--hero .summary {
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

@media (max-width: 640px) {
  .article-card--hero .card-link {
    flex-direction: column;
  }
  .article-card--hero .cover {
    flex: none;
    aspect-ratio: 16 / 10;
  }
  .article-card--hero .content {
    padding: $spacing-5;
  }
}

.cover-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.45s cubic-bezier(0.4, 0, 0.2, 1);
}

.article-card:hover .cover-image {
  transform: scale(1.06);
}

/* 封面聚光灯：跟随指针的柔光（只在精确指针 + 非降级环境启用） */
@media (hover: hover) and (pointer: fine) {
  .cover::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background: radial-gradient(
      420px circle at var(--spot-x, 50%) var(--spot-y, 50%),
      var(--deco-a) 0%,
      transparent 58%
    );
    opacity: 0;
    transition: opacity 0.35s ease;
  }

  .article-card:hover .cover::after {
    opacity: 1;
  }
}

/* 最新/热文角标：悬浮在封面左上角，使用亮/暗主题的品牌渐变 */
.cover-badge {
  position: absolute;
  top: $spacing-3;
  left: $spacing-3;
  z-index: 1;
  padding: 4px $spacing-3;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--gradient-brand-text, #fff);
  background: var(--gradient-brand, linear-gradient(135deg, var(--color-category), var(--color-accent)));
  box-shadow: var(--shadow-glow);
  backdrop-filter: blur(var(--glass-blur));
}

.cover-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-muted);
  background: linear-gradient(135deg, var(--bg-code), var(--bg-hover));
  font-size: 13px;
  padding: 0 16px;
  text-align: center;
}

.content {
  padding: $spacing-5;
}

.title {
  margin-bottom: $spacing-2;
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  min-height: calc(2 * 1.5em);
  transition: color 0.2s;
}

.article-card:hover .title {
  color: var(--color-link);
}

.summary {
  color: var(--text-secondary);
  font-size: $font-size-sm;
  line-height: 1.7;
  margin-bottom: $spacing-4;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}

.meta {
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 14px;
  color: var(--text-muted);
}

.meta-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-height: 24px;
  /* 标签行最多两行：卡片带的标签数量不固定，不封顶时窄屏会一直往下撑
     （实测 8 个标签、320px 下单列就折到 92px / 4 行）。
     注意只封行数不减少内容 —— 第二行之后被 chrome 的 line-clamp 截断。 */
  max-height: 58px;
  overflow: hidden;
}

.meta-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 24px;
  font-size: 14px;
  color: var(--text-muted);
}

.meta-right {
  display: flex;
  align-items: center;
  gap: 14px;
}

.read-time {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.meta-item {
  display: inline-flex;
  align-items: center;
  height: 24px;
  line-height: 24px;
}

.category {
  background: var(--color-category-soft);
  color: var(--color-category-strong);
  padding: 2px 8px;
  border-radius: 4px;
}

.tag {
  background: var(--color-accent-light);
  color: var(--color-accent-deep);
  padding: 2px 8px;
  border-radius: 4px;
  opacity: 0.8;
}

.date,
.views {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

/* ===== 移动端：卡片收紧内边距、缩小标题、摘要按断点减行（置于主规则之后，避免被覆盖） ===== */
@media (max-width: 640px) {
  .article-card .content {
    padding: clamp(0.71rem, 2.5vw, $spacing-4);
  }

  .article-card .title {
    font-size: 1.14rem;
  }

  /* 移动端摘要收紧到 1 行，避免整幅宽卡显得大而空 */
  .article-card .summary {
    font-size: 0.93rem;
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }

  /* 重点卡同样减少摘要行数，让手机端更紧凑 */
  .article-card--hero .summary {
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .article-card .meta {
    gap: clamp(0.43rem, 1.5vw, 0.71rem);
    font-size: clamp(0.79rem, 3.2vw, 1rem);
  }
}

/* ===== 真机（375~430px）：进一步收紧标题/元信息，避免偏大偏挤 ===== */
@media (max-width: 480px) {
  .article-card .title {
    /* 移动端标题以 rem 主导（随根字号缩放），上限收紧到 ~14px，实现全局缩小观感 */
    font-size: clamp(0.95rem, 3.4vw, 1.05rem);
  }

  .article-card .summary {
    font-size: clamp(0.86rem, 3.2vw, 0.93rem);
  }

  .article-card--hero .content {
    padding: clamp(0.86rem, 3vw, 1.14rem);
  }

  .article-card--hero .title {
    font-size: clamp(1.2rem, 4.2vw, 1.4rem);
  }
}
</style>
