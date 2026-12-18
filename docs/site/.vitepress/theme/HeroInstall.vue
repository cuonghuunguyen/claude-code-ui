<script setup lang="ts">
// The install steps right under the home hero buttons, so a visitor sees them without scrolling.
// The full steps stay on the install page.
import { computed } from "vue";
import { useData, withBase } from "vitepress";

const { lang } = useData();
const vi = computed(() => lang.value.startsWith("vi"));
</script>

<template>
  <div class="hero-install">
    <pre><code><span class="p">$</span> npm install -g claude-code-ui
<span class="p">$</span> claude-ui</code></pre>
    <p v-if="vi">
      Mở liên kết được in ra. Sau đó bật <b>Cài đặt › Trình khởi chạy › Lối tắt khởi chạy</b> (hoặc chạy <code>claude-ui launcher install</code>) để mở từ menu Start / Applications, không cần terminal.
      <a :href="withBase('/vi/guide/install')">Chi tiết</a>
    </p>
    <p v-else>
      Open the printed link. Then turn on <b>Settings › Launcher › Launcher shortcut</b> (or run <code>claude-ui launcher install</code>) to start it from the Start menu or Applications, no terminal needed.
      <a :href="withBase('/guide/install')">Details</a>
    </p>
  </div>
</template>

<style scoped>
.hero-install {
  margin-top: 24px;
  max-width: 560px;
}
.hero-install pre {
  margin: 0;
  padding: 12px 16px;
  border-radius: 8px;
  background: var(--vp-code-block-bg);
  font-family: var(--vp-font-family-mono);
  font-size: 14px;
  line-height: 1.7;
  overflow-x: auto;
}
.hero-install .p {
  color: var(--vp-c-text-3);
  user-select: none;
}
.hero-install p {
  margin: 10px 0 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
.hero-install a {
  color: var(--vp-c-brand-1);
  font-weight: 500;
}
</style>
