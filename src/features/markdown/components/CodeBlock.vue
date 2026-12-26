<template>
  <section
    class="not-prose markdown-block markdown-block-panel"
    data-markdown-code-block
    :data-language="language"
    :data-title="title || undefined"
  >
    <CodeHeader type="code" :language="language" :title="title">
      <template #actions>
        <Tooltip as="aside" trigger-class="" activation-class="tooltip"
          class="tooltip-left font-mono"
          :class="copied ? 'tooltip-success' : ''"
          :text="copied ? translate('markdown.codeBlock.copied') : translate('markdown.codeBlock.copy')"
        >
          <button
            class="btn btn-sm btn-square markdown-control"
            :class="{
              'btn-success': copied,
              'btn-ghost': !copied,
            }"
            @click="copy(code)"
          >
            <i :class="copied ? 'ri-check-line' : 'ri-file-copy-line'"></i>
          </button>
        </Tooltip>
      </template>
    </CodeHeader>

    <CodeView :code="code" :language="language" />
  </section>
</template>

<script setup>
import "@/features/markdown/styles/markdown.css";
import Tooltip from "@/ui/display/Tooltip.vue";

import { useLocale } from '@/i18n';
const { t: translate } = useLocale();

import { useClipboard } from "@vueuse/core";
import { toRef } from "vue";
import CodeHeader from "@/features/markdown/components/CodeHeader.vue";
import CodeView from "@/features/markdown/components/CodeView.vue";

const props = defineProps({
  code: { type: String, required: true },
  language: { type: String, default: "" },
  title: { type: String, default: "" },
});

const code = toRef(props, "code");

const { copy, copied } = useClipboard({
  source: code,
  legacy: true,
});
</script>
