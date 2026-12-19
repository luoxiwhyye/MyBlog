<template>
  <button
    class="theme-toggle"
    :title="isDark ? '切换到亮色模式' : '切换到暗色模式'"
    :aria-label="isDark ? '切换到亮色模式' : '切换到暗色模式'"
    @click="toggleTheme"
  >
    <!-- 太阳图标（亮色模式） -->
    <svg v-if="isDark" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
    <!-- 月亮图标（暗色模式） -->
    <svg v-else xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  </button>
</template>

<script setup lang="ts">
const themeStore = useThemeStore();
const isDark = computed(() => themeStore.isDark);

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}
type DocumentWithViewTransition = Document & {
  startViewTransition?: (
    update: () => void | Promise<void>,
  ) => ViewTransitionLike;
};

/**
 * 主题切换：
 *   - 支持 View Transitions 且未开启「减少动效」时，用圆形扩散从点击位置揭晓新主题（新快照裁剪展开）；
 *   - 否则直接切换（原有 0.3s 过渡）。
 * 圆形扩散的默认交叉淡入淡出样式在 base/_utilities.scss 里被关掉，动画由这里用 WAAPI 驱动。
 */
const toggleTheme = async (event: MouseEvent) => {
  if (typeof document === "undefined") {
    themeStore.toggle();
    return;
  }
  const prefersReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const doc = document as DocumentWithViewTransition;
  if (prefersReduced || typeof doc.startViewTransition !== "function") {
    themeStore.toggle();
    return;
  }

  const x = event.clientX || Math.round(window.innerWidth / 2);
  const y = event.clientY || Math.round(window.innerHeight / 2);
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const transition = doc.startViewTransition(async () => {
    themeStore.toggle();
    await nextTick();
  });

  try {
    await transition.ready;
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${radius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration: 520,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        pseudoElement: "::view-transition-new(root)",
      } as KeyframeAnimationOptions,
    );
  } catch {
    // 过渡被跳过：主题已在 update 回调里完成切换
  }
};
</script>

<style lang="scss" scoped>
.theme-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    background 0.2s,
    color 0.2s,
    border-color 0.2s,
    box-shadow var(--transition-bounce),
    transform var(--transition-bounce);
  flex-shrink: 0;
}

.theme-toggle svg {
  transition: transform 0.4s var(--transition-bounce);
}

.theme-toggle:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
  box-shadow: var(--shadow-glow);
  transform: scale(1.05);
}

.theme-toggle:hover svg {
  transform: rotate(18deg);
}

.theme-toggle:active {
  transform: scale(0.96);
}

/* 移动端提升到 44px 触摸目标：原 36px 容易误触。
   放在文件末尾以覆盖上方的 width/height（同 specificity 时后者生效）。 */
@media (max-width: 768px) {
  .theme-toggle {
    width: 44px;
    height: 44px;
  }
}
</style>
