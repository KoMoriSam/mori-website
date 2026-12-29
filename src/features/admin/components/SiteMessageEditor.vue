<template>
  <div class="min-w-0 space-y-2">
    <MarkdownEditor
      v-model="markdown"
      variant="boxed"
      :max-length="siteMessageLimit"
      :exclude="['mention', 'task', 'math', 'details']"
      :aria-label="label"
      :placeholder="placeholder"
      :layout="{ compact: true }"
      :render-options="{ mode: 'standard', proseSize: 'sm' }"
    />
    <div v-if="markdown.trim()" class="min-w-0 space-y-1">
      <p class="text-xs font-medium text-base-content/60">
        {{ t("admin.livePreview") }}
      </p>
      <slot />
    </div>
  </div>
</template>

<script setup>
import { useLocale } from "@/i18n";
import MarkdownEditor from "@/features/markdown/components/Editor.vue";
import { siteMessageLimit } from "../../../../shared/site-config.js";

defineProps({ label: String, placeholder: String });
const markdown = defineModel({ type: String, required: true });
const { t } = useLocale();
</script>
