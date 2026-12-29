<template>
  <template v-for="(part, index) in parts" :key="`${part.text}-${index}`">
    <mark
      v-if="part.match"
      class="rounded-sm bg-primary/75 px-0.5 text-primary-content"
      >{{ part.text }}</mark
    >
    <template v-else>{{ part.text }}</template>
  </template>
</template>

<script setup>
import { computed } from "vue";
import { splitArticleHighlight } from "@/core/utils/content-meta";

const props = defineProps({
  text: {
    type: String,
    default: "",
  },
  keyword: {
    type: String,
    default: "",
  },
});

const parts = computed(() => splitArticleHighlight(props.text, props.keyword));
</script>
