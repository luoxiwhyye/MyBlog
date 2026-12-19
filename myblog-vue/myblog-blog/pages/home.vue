<template>
  <div class="home-page">
    <div class="home-body">
      <!-- 公告栏：极简毛玻璃横向卡片 -->
      <section class="announce-card" v-reveal>
        <span class="announce-label">{{ t('home.announcement') }}</span>
        <p class="announce-text">{{ announcement || t('home.announcementEmpty') }}</p>
      </section>

      <!-- 博主信息卡：头像 + 简介 + 社交链接 + 关于入口 -->
      <section class="profile-card" v-reveal="80">
        <div class="profile-avatar">
          <img v-if="profileAvatar" :src="profileAvatar" :alt="authorName" @error="onAvatarError" />
          <span v-else class="avatar-fallback">{{ (authorName || 'B').slice(0, 1) }}</span>
        </div>
        <div class="profile-info">
          <h2 class="profile-name">{{ authorName }}</h2>
          <p class="profile-bio">{{ bio || t('home.profileEmpty') }}</p>
          <div v-if="socialLinks.length" class="profile-links">
            <SocialLinkItem
              v-for="link in socialLinks"
              :key="link.url"
              class="profile-link"
              :item="link"
            />
          </div>
        </div>
        <NuxtLink to="/about" class="profile-more">{{ t('home.viewProfile') }}</NuxtLink>
      </section>

      <!-- 文章列表：规律等宽网格，数据少时允许自然留白 -->
      <div v-if="loading" class="loading-skeleton" aria-label="加载中">
        <div class="article-grid">
          <SkeletonCard v-for="n in 3" :key="n" />
        </div>
      </div>
      <AppError
        v-else-if="loadError"
        :title="t('error.loadTitle')"
        :description="t('error.loadDesc')"
        :retry-text="t('error.retry')"
        @retry="retryLoad"
      />
      <EmptyState
        v-else-if="articles.length === 0"
        :message="t('archive.noArticles')"
        :description="t('archive.noArticlesDesc')"
        :action-text="t('notFound.backHome')"
        action-to="/home"
      />
      <template v-else>
        <div class="article-list-header">
          <h2 class="section-title">{{ t('home.articlesTitle') }}</h2>
          <div v-if="filterChips.length" class="filter-chips">
            <button
              type="button"
              class="chip"
              :class="{ active: activeTypeId === '' }"
              @click="handleTypeFilter('')"
            >
              {{ t('home.filterAll') }}
              <span class="chip-count">{{ total }}</span>
            </button>
            <button
              v-for="cat in filterChips"
              :key="cat.id"
              type="button"
              class="chip"
              :class="{ active: activeTypeId === cat.id }"
              @click="handleTypeFilter(cat.id)"
            >
              {{ cat.typeName }}
              <span class="chip-count">{{ cat.articleCount }}</span>
            </button>
          </div>
        </div>
        <div class="article-grid">
          <ArticleCard
            v-for="(article, i) in articles"
            :key="article.id"
            :article="article"
            :variant="showHero && i === 0 ? 'hero' : 'grid'"
            :badge="i === 0 && currentPage === 1 ? t('home.hero.latestBadge') : ''"
            v-reveal="i * 60"
          />
        </div>
      </template>

      <div class="pagination-wrap">
        <Pagination
          :total="total"
          :page="currentPage"
          :page-size="pageSize"
          @update="handlePageUpdate"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { articleApi, categoryApi } from "~/api";
import { parseSocialLinks } from "~/utils/socialLinks";
import type { Article, Category, PaginatedResponse } from "~/types";

const settingsStore = useSettingsStore();
const bloggerStore = useBloggerStore();
const { t } = useI18n();

await Promise.all([settingsStore.ensureSettings(), bloggerStore.ensureProfile()]);

const currentPage = ref(1);
const pageSize = ref(7);

// 类目筛选 Chip（文章区顶部 "行动号召"）
const activeTypeId = ref<number | "">("");
// 分类全量（未过滤），用于生成 chips 与校验「已选中的分类是否仍有效」
const allCategories = ref<Category[]>([]);
try {
  const typeRes = await categoryApi.getList({ page: 1, pageSize: 100 });
  allCategories.value = typeRes.data.list || [];
} catch {
  // 分类拉取失败不阻塞列表展示
  allCategories.value = [];
}

// 只展示有文章的分类：0 篇文章的分类点进去必然是空列表，
// 对访客而言既没有入口价值，也是无谓的信息噪声
const filterChips = computed(() =>
  allCategories.value.filter((cat) => cat.articleCount > 0),
);

// 保底校验：若已选中的分类不在 chips 中（分类列表更新后可能出现），会留下
// 「筛选条件没有对应 chip」的悬空状态——列表仍按它过滤，用户却看不到、
// 也取消不掉。此时重置为全部，避免停留在空结果页
watch(
  filterChips,
  (chips) => {
    if (activeTypeId.value === "") return;
    if (!chips.some((cat) => cat.id === activeTypeId.value)) {
      activeTypeId.value = "";
    }
  },
  { immediate: true },
);

const emptyArticlePage = (): PaginatedResponse<Article> => ({
  list: [],
  total: 0,
  page: 1,
  pageSize: 7,
});

const {
  data: articlePage,
  pending,
  error: articlesError,
  refresh: refreshHome,
} = await useAsyncData(
  () => `home-articles-${currentPage.value}-${pageSize.value}-${activeTypeId.value}`,
  () =>
    articleApi
      .getList({
        page: currentPage.value,
        pageSize: pageSize.value,
        status: "published",
        typeId: activeTypeId.value === "" ? undefined : activeTypeId.value,
      })
      .then((response) => response.data),
  { watch: [currentPage, pageSize, activeTypeId], default: emptyArticlePage },
);

const loading = computed(() => pending.value);
const loadError = computed(() => !!articlesError.value);
const articles = computed(() => articlePage.value.list);
const total = computed(() => articlePage.value.total);

// 首页首篇重点卡（hero）：仅在首页第一页、无分类筛选、且文章不止一篇时启用；
// 否则单篇文章时 hero 卡会占满整行、其余区域大面积留白
const showHero = computed(
  () => currentPage.value === 1 && activeTypeId.value === "" && articles.value.length > 1,
);

const retryLoad = () => refreshHome();

/* ===== 公告 / 博主信息（动态配置，无硬编码假数据） =====
   - 公告：settings 中的 `announcement` 配置项（可空）
   - 社交链接：settings 中的 `social_links`（JSON 数组 [{name,url}]，可空） */
const announcement = computed(() => settingsStore.getSetting("announcement"));

const socialLinks = computed(() => parseSocialLinks(settingsStore.getSetting("social_links")));

const authorName = computed(() => bloggerStore.nickname());
const bio = computed(() => bloggerStore.bio());
// 头像用缩略图变体，缺失时由 useSmartImage 回退原图
const { src: profileAvatar, onError: onAvatarError } = useSmartImage(() =>
  bloggerStore.avatar() || settingsStore.getSetting("site_logo"),
);

const handlePageUpdate = (page: number, size: number) => {
  currentPage.value = page;
  pageSize.value = size;
};

const handleTypeFilter = (id: number | "") => {
  activeTypeId.value = id;
  currentPage.value = 1;
};

const siteDescription = computed(
  () => settingsStore.getSetting("site_description") || "一个个人网站",
);
// 标题后段 = 站长自己起的副标题（标题前段固定是站点名，见 useLayoutSeo 的 titleTemplate）。
// 未配置副标题时传 undefined，标题只显示站点名，不出现「A | A」式的自重复。
const siteSubtitle = computed(
  () => settingsStore.getSetting("site_subtitle") || undefined,
);

usePageSeo({
  title: siteSubtitle,
  description: siteDescription,
});
useWebsiteJsonLd();
</script>

<style lang="scss" scoped>
@use "../assets/css/abstracts/variables" as *;
@use "../assets/css/abstracts/mixins" as *;

.home-page {
  padding-top: $spacing-2;
  display: flex;
  flex-direction: column;
  flex: 1;
}

.home-body {
  max-width: 1200px;
  margin: 0 auto;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: $spacing-6;
  /* 分页与内容保持自然间距，不再强制撑满屏幕 */
  padding-bottom: $spacing-6;
}

/* 骨架屏加载态：复用文章网格，保持页面结构感 */
.section-title {
  font-size: $font-size-lg;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: 0.2px;
}

/* ===== 文章区头部：标题 + 类目筛选 Chip ===== */
.article-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: $spacing-3;
}

.article-list-header .section-title {
  margin: 0;
}

/* 筛选项在空间充足时换行到第二行，与标题形成 "双行头部" */
.filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: $spacing-2;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: $border-radius-full;
  font-size: $font-size-sm;  font-weight: 500;
  color: var(--text-secondary);
  background: var(--bg-card);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(var(--glass-blur));
  cursor: pointer;
  transition:
    color $transition-fast,
    background-color $transition-fast,
    border-color $transition-fast,
    box-shadow var(--transition-bounce);
}

.chip:hover {
  color: var(--color-category-strong);
  border-color: var(--color-category);
}

.chip.active {
  color: var(--gradient-brand-text, #fff);
  background: var(--gradient-brand, var(--color-category));
  border-color: transparent;
  box-shadow: var(--shadow-glow);
}

/* 分类数量徽标：小圆角胶囊，弱化视觉干扰 */
.chip-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: $border-radius-full;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  background: var(--bg-hover);
  transition: color $transition-fast, background-color $transition-fast;
}

.chip:hover .chip-count {
  color: var(--color-category-strong);
  background: var(--color-category-soft);
}

.chip.active .chip-count {
  color: var(--gradient-brand-text, #fff);
  background: rgba(255, 255, 255, 0.25);
}

@media (max-width: 768px) {
  .filter-chips {
    width: 100%;
  }

  /* 移动端筛选项提升到 44px 触摸目标，避免误触 */
  .chip {
    min-height: 44px;
    padding: 8px 16px;
  }
}

/* ===== 公告栏 ===== */
.announce-card {
  display: flex;
  /* 正文可能是多行：标签对齐到首行，否则居中会在长公告下偏到垂直中间 */
  align-items: flex-start;
  gap: $spacing-4;
  padding: $spacing-5 $spacing-6; /* 卡片内边距基线 ≥ $spacing-5（≈18.75px） */
  border-radius: var(--radius-card-lg);
  background: var(--bg-card);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  transition:
    box-shadow var(--transition-bounce),
    transform var(--transition-bounce),
    border-color 0.3s ease;
}

.announce-label {
  flex-shrink: 0;
  padding: 2px $spacing-3;
  border-radius: $border-radius-full;
  font-size: $font-size-sm;
  font-weight: 600;
  /* 与正文同倍行高，使标签首行与正文首行居中对齐 */
  line-height: $line-height-relaxed;
  color: var(--color-category-strong);
  background: var(--color-category-soft);
}

.announce-text {
  margin: 0;
  /* 保留后台输入的换行（HTML 默认会把 \n 折叠成空格） */
  white-space: pre-line;
  /* 长链接/长串不断词时也能在容器内折行，不撑破卡片 */
  overflow-wrap: anywhere;
  /* flex 子项默认 min-width:auto，不加这行上面的折行不生效 */
  min-width: 0;
  flex: 1;
  color: var(--text-secondary);
  line-height: $line-height-relaxed;
}

/* ===== 博主信息卡 ===== */
.profile-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: $spacing-5;
  padding: $spacing-5 $spacing-6;
  border-radius: var(--radius-card-lg);
  background: var(--bg-card);
  border: 1px solid var(--glass-border);
  backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  transition:
    box-shadow var(--transition-bounce),
    transform var(--transition-bounce),
    border-color 0.3s ease;
}

/* 首页两张信息卡加入与文章卡一致的悬停反馈（只在精确指针启用，避免触屏粘滞） */
@media (hover: hover) and (pointer: fine) {
  .announce-card:hover,
  .profile-card:hover {
    transform: translateY(-1px);
    border-color: var(--color-category);
    box-shadow: var(--shadow-elevated), var(--shadow-glow);
  }
}

.profile-avatar {
  flex-shrink: 0;
  width: $spacing-20;
  height: $spacing-20;
  border-radius: 50%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.profile-avatar img,
.avatar-fallback {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-size-2xl;
  font-weight: 700;
  color: $color-white;
  background: var(--brand-logo-gradient);
}

.profile-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: $spacing-1;
}

.profile-name {
  margin: 0;
  font-size: $font-size-lg;
  font-weight: 700;
  color: var(--text-primary);
}

.profile-bio {
  margin: 0;
  color: var(--text-secondary);
  line-height: $line-height-relaxed;
  /* 保留后台输入的换行（与公告栏同一口径；HTML 默认会把 \n 折叠成空格） */
  white-space: pre-line;
}

.profile-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: $spacing-2;
  margin-top: $spacing-2;
}

/* 胶囊式：图标与文字用 inline-flex + align-items:center 对齐（原来内联 SVG
   走 baseline，与中文并排会错位），hover 时用品牌色描边与浅底 */
.profile-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border: 1px solid var(--border-light);
  border-radius: $border-radius-full;
  background: var(--bg-card);
  font-size: $font-size-sm;
  line-height: 1.4;
  color: var(--text-secondary);
  text-decoration: none;
  transition:
    color 0.2s,
    border-color 0.2s,
    background-color 0.2s,
    transform var(--transition-bounce);

  &:hover {
    color: var(--color-accent-deep);
    border-color: var(--color-accent-deep);
    background: var(--color-accent-light);
    transform: translateY(-1px);
  }

  /* 视觉 89×29：靠 ::after 扩到 45px 高。横向只能 ±3 ——
     ≤480px 时 `.profile-links` 的间距收到 6px，再大就会与相邻链接的命中区重叠。 */
  @include tap-target(3px, 8px);
}

/* 图标不参与 flex 压缩，保证各链接图标尺寸一致（与文字基线错位的根因）
   —— 该项已下沉到 SocialLinkItem 组件内部统一处理 */

.profile-more {
  flex-shrink: 0;
  padding: $spacing-2 $spacing-4;
  border-radius: $border-radius-full;
  font-size: $font-size-sm;
  color: var(--color-category-strong);
  background: var(--color-category-soft);
  text-decoration: none;
  transition:
    background-color 0.2s,
    box-shadow var(--transition-bounce);
  /* 视觉 65×32：靠 ::after 扩到 44px 高。
     这里**不能**真加高 —— 它会连带把博主卡（已 109px）再撑高。 */
  @include tap-target(4px, 6px);
}

.profile-more:hover {
  box-shadow: var(--shadow-glow);
}

/* ===== 文章网格：容器查询 auto-fit 3/2/1 列，数据不足时自然留白 ===== */
.article-grid {
  display: grid;
  /* auto-fill 保留空轨道：数据不足一行时卡片不拉伸占满，自然留白 */
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: clamp($spacing-4, 2vw, $spacing-6);
  align-items: stretch;
}

/* 首篇 Featured 重点卡：占满整行（与大屏留白一致），首屏形成 "1 大 + N 小" 层级 */
.article-grid .article-card--hero {
  grid-column: 1 / -1;
}

/* ===== 分页器：自然居中，不与内容脱节 ===== */
.pagination-wrap {
  margin-top: $spacing-2;
  display: flex;
  justify-content: center;
  flex-shrink: 0;
}

/* ===== 移动端：博主信息卡紧凑排版（置于主规则之后，避免被覆盖） ===== */
@media (max-width: 768px) {
  .profile-card {
    gap: clamp(10px, 2vw, $spacing-4);
    padding: clamp(10px, 2vw, 16px);
  }

  .profile-avatar {
    width: $spacing-16;
    height: $spacing-16;
  }

  .profile-name {
    font-size: clamp(1rem, 4.5vw, 1.29rem);
  }

  .profile-bio {
    font-size: clamp(0.93rem, 3.8vw, 1rem);
    line-height: 1.6;
    max-width: 60ch;
  }

  /* 社交链接胶囊收一档：图标 + 文字 + 内外边距都比桌面小一档 */
  .profile-link {
    padding: 4px 10px;
    gap: 4px;
    font-size: $font-size-xs;
  }

  /* 「关于我」在移动端不再显示：它独占一行后会被拉成整行宽度，
     而桌面端仍保留（作为唯一的整站介绍入口，移动端可从顶栏进关于页）。
     隐藏后博主卡回到「头像 + 信息列」两列，信息列拿到整宽。 */
  .profile-more {
    display: none;
  }
}

/* ===== 移动端（375~430px 真机）：整体收紧间距，避免"偏大偏挤" ===== */
@media (max-width: 480px) {
  .home-body {
    gap: clamp(0.86rem, 3vw, $spacing-6);
  }

  .section-title {
    font-size: clamp(1rem, 4.5vw, 1.29rem);
  }

  /* 公告栏：收窄内边距 */
  .announce-card {
    gap: clamp(0.57rem, 2vw, 0.86rem);
    padding: clamp(0.57rem, 2vw, 0.86rem) clamp(0.71rem, 2.5vw, 1rem);
  }

  .announce-label {
    font-size: clamp(0.79rem, 3vw, 0.93rem);
    padding: 2px clamp(0.57rem, 2vw, 0.86rem);
  }

  /* 公告正文：只缩小字号，不再行数截断。
     原先这里限制 2 行，导致后台写入的换行在移动端仍被裁掉，
     与桌面端行为也不一致（桌面不截断）。 */
  .announce-text {
    font-size: clamp(0.86rem, 3.5vw, 1rem);
  }

  /* Chip 触摸目标仍保证 ≥44px，但收窄横向留白 */
  .chip {
    padding: 8px clamp(0.57rem, 2.5vw, 1rem);
    font-size: $font-size-sm;
  }

  /* 列表头：标题 + 筛选条。原实测 127px，其中筛选条占 95px（6 个 chip 折成 2 行，
     每行 44px）。改成横向滚动单行后回到 44px，列表头降到约 76px，
     且**触摸目标不变**（chip 仍是 44px，只是换成拇指横扫）—— 比缩小 chip 更合适。 */
  .article-list-header {
    gap: $mobile-block-gap;
  }

  /* 信息列给一个下限，避免长站点名/长简介把它压得过窄 */
  .profile-info {
    min-width: 140px;
  }

  .filter-chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    /* 横向滚动用拇指手势，不需要可见滑轨；保留可滚动能力 */
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .filter-chips::-webkit-scrollbar {
    display: none;
  }

  /* 不收缩：否则 chip 会被压扁到文字宽度以下 */
  .chip {
    flex-shrink: 0;
  }

  /* 博主卡：实测 109px，内容（名 / 简介 / 链接）已无冗余，只收行间距 */
  .profile-links {
    gap: 6px;
    margin-top: 4px;
  }
}

/* 小屏（≤360px）：信息列只剩 ~204px，而三个社交胶囊需 224px → 再收内边距与图标间距。
   ⚠️ 必须放在上面 ≤480px 块**之后** —— 两者特异性相同，靠顺序决定胜负。 */
@media (max-width: 360px) {
  .profile-link {
    padding: 3px 7px;
    gap: 3px;
  }
}

/* 极窄屏（≤330px，目前只有 320px 一类）：再收一档，否则三个胶囊仍差几像素 */
@media (max-width: 330px) {
  .profile-links {
    gap: 4px;
  }

  .profile-link {
    padding: 3px 5px;
  }
}
</style>
