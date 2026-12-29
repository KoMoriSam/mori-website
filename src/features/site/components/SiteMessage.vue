<template>
  <Renderer
    v-if="!failed"
    :content="markdown"
    mode="standard"
    prose-size="sm"
    scope-anchors
    :manage-route-anchor="false"
    class="site-message max-w-none wrap-anywhere"
    @render-ready="emit('ready')"
  />
  <p v-else class="wrap-anywhere">{{ t("common.notices.loadFailed") }}</p>
</template>

<script setup>
import { defineAsyncComponent, ref } from "vue";
import { useLocale } from "@/i18n";

defineProps({ markdown: { type: String, required: true } });
const emit = defineEmits(["ready"]);
const { t } = useLocale();
const failed = ref(false);
const Renderer = defineAsyncComponent({
  loader: () => import("@/features/markdown/components/Renderer.vue"),
  onError(error, _retry, fail) {
    console.warn("Unable to load site message renderer", error);
    failed.value = true;
    emit("ready");
    fail();
  },
});
</script>

<style scoped>
.site-message {
  --md-block-gap: 0.5rem;
  --md-leading: 1.5rem;
  --tw-prose-body: currentColor;
  --tw-prose-headings: currentColor;
  --tw-prose-bold: currentColor;
  --tw-prose-links: currentColor;
  color: inherit;
  line-height: 1.5rem;
  text-align: start;
}
.site-message > :deep(:last-child) {
  margin-block-end: 0;
}
.site-message :deep(img) {
  max-height: 12rem;
  object-fit: contain;
}
.site-message :deep(a) {
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-underline-offset: 0.18em;
}
</style>
