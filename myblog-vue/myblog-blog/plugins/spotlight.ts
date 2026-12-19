// ============================================
// plugins/spotlight.ts
// v-spotlight 指令：指针驱动的聚光灯 / 轻倾斜变量
//
// 给元素写入 --spot-x / --spot-y（像素，相对元素）与 --tilt-x / --tilt-y（度），
// 具体视觉由组件 scoped 样式消费（如 ArticleCard 的封面高光 + 3D 倾斜）。
//
// 约束：
//   - 只在 (hover: hover) and (pointer: fine) 且非 prefers-reduced-motion 时启用；
//   - SSR 提供 getSSRProps 返回空对象（与 scroll-reveal 同一范式）；
//   - pointerenter 缓存 rect，pointermove 只做加减乘除，不触发布局读取；
//   - unmounted 清理监听，避免路由切换后残留。
// ============================================

interface SpotlightElement extends HTMLElement {
  __spotlightCleanup?: () => void;
}

export default defineNuxtPlugin((nuxtApp) => {
  const canUse = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  nuxtApp.vueApp.directive("spotlight", {
    getSSRProps: () => ({}),
    mounted(el: SpotlightElement, binding) {
      if (!canUse()) return;

      // 倾斜强度（度）；不传或传 0 时只输出聚光灯坐标
      const intensity =
        typeof binding.value === "number" ? binding.value : 0;
      const clamp = (value: number, min: number, max: number) =>
        Math.min(max, Math.max(min, value));

      let rect: DOMRect | null = null;

      const ensureRect = () => {
        if (!rect) rect = el.getBoundingClientRect();
        return rect;
      };

      const onPointerEnter = () => {
        ensureRect();
      };

      const onPointerMove = (event: PointerEvent) => {
        const bounds = ensureRect();
        if (!bounds.width || !bounds.height) return;
        const x = event.clientX - bounds.left;
        const y = event.clientY - bounds.top;
        el.style.setProperty("--spot-x", `${x.toFixed(1)}px`);
        el.style.setProperty("--spot-y", `${y.toFixed(1)}px`);
        if (intensity > 0) {
          const nx = clamp((x / bounds.width - 0.5) * 2, -1, 1);
          const ny = clamp((y / bounds.height - 0.5) * 2, -1, 1);
          el.style.setProperty("--tilt-x", `${(-ny * intensity).toFixed(2)}deg`);
          el.style.setProperty("--tilt-y", `${(nx * intensity).toFixed(2)}deg`);
        }
      };

      const onPointerLeave = () => {
        rect = null;
        el.style.removeProperty("--spot-x");
        el.style.removeProperty("--spot-y");
        el.style.removeProperty("--tilt-x");
        el.style.removeProperty("--tilt-y");
      };

      el.classList.add("u-spotlight");
      el.addEventListener("pointerenter", onPointerEnter);
      el.addEventListener("pointermove", onPointerMove);
      el.addEventListener("pointerleave", onPointerLeave);

      el.__spotlightCleanup = () => {
        el.classList.remove("u-spotlight");
        el.removeEventListener("pointerenter", onPointerEnter);
        el.removeEventListener("pointermove", onPointerMove);
        el.removeEventListener("pointerleave", onPointerLeave);
        onPointerLeave();
      };
    },
    unmounted(el: SpotlightElement) {
      el.__spotlightCleanup?.();
      delete el.__spotlightCleanup;
    },
  });
});
