<template>
  <header
    class="markdown-code-header flex shrink-0 select-none items-center justify-between gap-(--md-component-gap,0.5rem) border-b border-base-300 bg-base-100 py-[calc(var(--md-component-gap,0.5rem)*0.5)] ps-(--md-component-padding,0.75rem) pe-[calc(var(--md-component-gap,0.5rem)*0.5)]"
  >
    <hgroup
      class="flex min-w-0 items-center gap-(--md-component-gap,0.5rem) text-(length:--md-component-detail-size,0.875rem) leading-tight font-medium text-base-content"
    >
      <i
        :class="header.icon"
        class="markdown-toolbar-icon font-normal"
        aria-hidden="true"
      ></i>
      <h6 v-if="title" class="font-mono truncate">{{ title }}</h6>
      <h6 v-else-if="header.label" class="font-mono font-bold truncate">
        {{ header.label }}
      </h6>
    </hgroup>

    <client-only>
      <slot name="actions"></slot>
    </client-only>
  </header>
</template>

<script setup>
import { computed } from "vue";
import { resolveCodeHeaderMeta } from "@/features/markdown/utils/code-header-meta";

const props = defineProps({
  type: {
    type: String,
    default: "code",
    validator: (value) => ["code", "mermaid"].includes(value),
  },
  language: {
    type: String,
    default: "plaintext",
  },
  title: {
    type: String,
    default: "",
  },
});

const header = computed(() =>
  resolveCodeHeaderMeta({
    type: props.type,
    language: props.language,
    title: props.title,
  }),
);
</script>

<style scoped>
.markdown-code-header {
  --md-toolbar-icon: clamp(
    0.75rem,
    calc(var(--md-component-size, 1rem) * 0.75),
    1rem
  );
}

.markdown-code-header :deep(.markdown-toolbar-icon),
.markdown-code-header :deep(.markdown-control > i) {
  font-size: var(--md-toolbar-icon);
  line-height: 1;
}
</style>
