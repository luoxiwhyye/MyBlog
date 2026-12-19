<template>
  <NuxtLoadingIndicator color="var(--color-accent)" />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <!-- 全站氛围层：极光色斑 + 光尘 / 星萤（挂在 body，位于背景图之上、遮罩之下） -->
  <AmbientSky />
  <!-- 全局命令面板：挂在根组件，保证快捷键（Cmd / Ctrl + K）在所有页面可用 -->
  <CommandPalette />
</template>
