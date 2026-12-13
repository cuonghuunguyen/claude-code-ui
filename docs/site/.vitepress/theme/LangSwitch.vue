<script setup lang="ts">
// A visible language button in the navbar, at every width: the default theme hides its language menu
// below 1280px inside the "…" menu. It links to the same page in the other locale (English at /, Vietnamese at /vi/).
import { computed } from "vue";
import { useRoute, withBase } from "vitepress";

const route = useRoute();
const isVi = computed(() => route.path.startsWith(withBase("/vi/")) || route.path === withBase("/vi"));
const target = computed(() => {
  const base = withBase("/");
  const rel = route.path.slice(base.length - 1); // keeps the leading "/"
  return withBase(isVi.value ? rel.replace(/^\/vi(\/|$)/, "/") : `/vi${rel}`);
});
</script>

<template>
  <a class="lang-switch" :href="target" :lang="isVi ? 'en' : 'vi'" :hreflang="isVi ? 'en' : 'vi'">
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 6h-2.9a15.7 15.7 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8ZM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4ZM4.3 14a8.2 8.2 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4H4.3Zm.8 2h2.9c.3 1.3.8 2.5 1.4 3.6A8 8 0 0 1 5.1 16ZM8 8H5.1a8 8 0 0 1 4.3-3.6C8.8 5.5 8.3 6.7 8 8Zm4 12c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4Zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4Zm.3 5.6c.6-1.1 1.1-2.3 1.4-3.6h2.9a8 8 0 0 1-4.3 3.6Zm1.7-5.6a16.5 16.5 0 0 0 0-4h3.4a8.2 8.2 0 0 1 0 4h-3.4Z"
      />
    </svg>
    <span>{{ isVi ? "English" : "Tiếng Việt" }}</span>
  </a>
</template>

<style scoped>
.lang-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 12px;
  padding: 4px 12px;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: 999px;
  color: var(--vp-c-brand-1);
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
  white-space: nowrap;
  transition: background-color 0.2s, color 0.2s;
}
.lang-switch:hover {
  background-color: var(--vp-c-brand-1);
  color: var(--vp-c-white);
}
@media (max-width: 767px) {
  .lang-switch {
    margin-left: 4px;
    padding: 3px 10px;
  }
}
</style>
