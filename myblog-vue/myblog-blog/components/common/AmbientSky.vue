<template>
  <Teleport v-if="mounted" to="body">
    <div class="ambient-sky" aria-hidden="true">
      <span class="ambient-sky__aura ambient-sky__aura--a"></span>
      <span class="ambient-sky__aura ambient-sky__aura--b"></span>
      <span class="ambient-sky__aura ambient-sky__aura--c"></span>
      <canvas ref="canvasRef" class="ambient-sky__canvas"></canvas>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
// 全站「活的天空」氛围层：极光色斑（CSS，纯令牌取色）+ 光尘 / 星萤（canvas）。
//
// 设计约束：
//   - 挂在 body 直接子层（Teleport），避开 #__nuxt 的入场 transform（否则 fixed 会失效）；
//   - z-index: -1 位于 body::before 背景图之上、body::after 主题遮罩之下；
//   - 颜色全部读运行时 CSS 令牌（--color-accent / --color-category / --color-fav / --deco-*），
//     换主题 / 换主题色预设自动跟随，不写死色值；
//   - prefers-reduced-motion 时不启动 canvas 动画；页面隐藏时暂停；DPR 上限 2、粒子数封顶；
//   - 不依赖背景图：背景图随便换，氛围层永远成立。
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

interface Particle {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
  twinkle: number;
  color: string;
}

const themeStore = useThemeStore();
const mounted = ref(false);
const canvasRef = ref<HTMLCanvasElement | null>(null);

let context: CanvasRenderingContext2D | null = null;
let particles: Particle[] = [];
let palette: { accent: string; category: string } | null = null;
let width = 0;
let height = 0;
let rafId = 0;
let lastTimestamp = 0;
let running = false;
let reducedMotion = false;
let resizeHandler: (() => void) | null = null;
let visibilityHandler: (() => void) | null = null;

const readTokenColor = (name: string): string => {
  if (typeof window === "undefined") return "";
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  if (value) return value;
  return getComputedStyle(document.body).color || "";
};

const readPalette = () => ({
  accent: readTokenColor("--color-accent"),
  category: readTokenColor("--color-category"),
});

const createParticles = () => {
  const colors = palette;
  if (!colors) return;
  const area = Math.max(1, width * height);
  const count = Math.min(56, Math.max(16, Math.round(area / 32000)));
  const dark = themeStore.isDark;

  particles = Array.from({ length: count }, (_, index) => {
    const color = index % 5 === 0 ? colors.category : colors.accent;
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      radius: dark ? 0.7 + Math.random() * 1.5 : 0.7 + Math.random() * 1.1,
      vx: (Math.random() - 0.5) * 0.014,
      vy: -(0.008 + Math.random() * 0.022),
      alpha: dark ? 0.16 + Math.random() * 0.44 : 0.1 + Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
      twinkle: 0.0006 + Math.random() * 0.0016,
      color,
    };
  });
};

const resize = () => {
  if (typeof window === "undefined") return;
  const canvas = canvasRef.value;
  if (!canvas) return;
  width = window.innerWidth;
  height = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  context = canvas.getContext("2d");
  if (context) {
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  createParticles();
};

const draw = (timestamp: number) => {
  if (!context) return;
  const delta = Math.min(48, lastTimestamp ? timestamp - lastTimestamp : 16);
  lastTimestamp = timestamp;
  context.clearRect(0, 0, width, height);

  for (const particle of particles) {
    particle.x += particle.vx * delta;
    particle.y += particle.vy * delta;
    if (particle.y < -8) {
      particle.y = height + 8;
      particle.x = Math.random() * width;
    }
    if (particle.x < -8) particle.x = width + 8;
    if (particle.x > width + 8) particle.x = -8;

    const twinkle =
      0.62 + 0.38 * Math.sin(particle.phase + timestamp * particle.twinkle);
    context.globalAlpha = Math.min(1, Math.max(0, particle.alpha * twinkle));
    context.fillStyle = particle.color;
    context.beginPath();
    context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
};

const loop = (timestamp: number) => {
  if (!running) return;
  draw(timestamp);
  rafId = requestAnimationFrame(loop);
};

const start = () => {
  if (running || reducedMotion || typeof document === "undefined") return;
  if (document.hidden) return;
  running = true;
  lastTimestamp = 0;
  rafId = requestAnimationFrame(loop);
};

const stop = () => {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
};

onMounted(() => {
  mounted.value = true;
  reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  nextTick(() => {
    palette = readPalette();
    resize();
    resizeHandler = () => resize();
    window.addEventListener("resize", resizeHandler, { passive: true });
    visibilityHandler = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener("visibilitychange", visibilityHandler);
    start();
  });
});

// 主题切换后重新读取令牌（运行时注入的 --color-* 随 html.dark 变化）
watch(
  () => themeStore.isDark,
  () => {
    requestAnimationFrame(() => {
      palette = readPalette();
      createParticles();
    });
  },
);

onBeforeUnmount(() => {
  stop();
  if (resizeHandler) window.removeEventListener("resize", resizeHandler);
  if (visibilityHandler) {
    document.removeEventListener("visibilitychange", visibilityHandler);
  }
});
</script>

<style lang="scss" scoped>
.ambient-sky {
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
}

.ambient-sky__aura {
  position: absolute;
  border-radius: 50%;
  will-change: transform, opacity;
}

.ambient-sky__aura--a {
  width: 70vmax;
  height: 70vmax;
  top: -28vmax;
  left: -18vmax;
  background:
    radial-gradient(circle at 40% 40%, var(--color-accent-light) 0%, transparent 58%),
    radial-gradient(circle at 60% 60%, var(--deco-a) 0%, transparent 66%);
  animation: ambient-drift-a 34s ease-in-out infinite alternate;
}

.ambient-sky__aura--b {
  width: 64vmax;
  height: 64vmax;
  right: -24vmax;
  bottom: -30vmax;
  background:
    radial-gradient(circle at 60% 40%, var(--color-accent-light) 0%, transparent 56%),
    radial-gradient(circle at 45% 60%, var(--deco-b) 0%, transparent 68%);
  animation: ambient-drift-b 44s ease-in-out infinite alternate;
}

.ambient-sky__aura--c {
  width: 52vmax;
  height: 52vmax;
  left: 34%;
  top: 26%;
  background: radial-gradient(
    circle at 50% 50%,
    var(--color-accent-light) 0%,
    transparent 68%
  );
  opacity: 0.85;
  animation: ambient-drift-c 52s ease-in-out infinite alternate;
}

.ambient-sky__canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

@keyframes ambient-drift-a {
  from {
    transform: translate3d(0, 0, 0) scale(1);
    opacity: 0.75;
  }
  to {
    transform: translate3d(6vmax, 4vmax, 0) scale(1.12);
    opacity: 1;
  }
}

@keyframes ambient-drift-b {
  from {
    transform: translate3d(0, 0, 0) scale(1.05);
    opacity: 0.7;
  }
  to {
    transform: translate3d(-5vmax, -4vmax, 0) scale(1);
    opacity: 1;
  }
}

@keyframes ambient-drift-c {
  from {
    transform: translate3d(-3vmax, 2vmax, 0) scale(0.95);
    opacity: 0.6;
  }
  to {
    transform: translate3d(4vmax, -3vmax, 0) scale(1.1);
    opacity: 0.9;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ambient-sky__aura {
    animation: none;
  }
}
</style>
