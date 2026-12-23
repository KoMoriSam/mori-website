<template>
  <ReadingGate v-if="chapterIntent && !auth.state.canReadNovel" />
  <KeepAlive v-else :key="auth.state.revision">
    <component :is="components[currentComponent]"></component>
  </KeepAlive>
</template>

<script setup>
import { useChapterSetup } from "@/features/novel/composables/useChapterSetup";
import { computed, defineAsyncComponent, h, watch } from "vue";
import { useRoute } from "vue-router";

import ReadingGate from "@/features/novel/components/ReadingGate.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
const auth = useMoriAuth();
import NovelDetail from "@/features/novel/views/NovelDetail.vue";
import LoadingPlaceholder from "@/features/reader/components/LoadingPlaceholder.vue";
import { isNovelReaderRoute, useNovelStore } from '@/features/novel/store';

const novel = useNovelStore();
const loadReader = () => import("@/features/novel/views/NovelReader.vue");
const Reader = defineAsyncComponent({
  loader: loadReader,
  loadingComponent: {
    setup: () => () => h(LoadingPlaceholder, { kind: 'novel', chapter: novel.currentChapter }),
  },
  delay: 0,
});

const { setupWatchers } = useChapterSetup();
setupWatchers();

const route = useRoute();

const chapterIntent = computed(() =>
  Boolean(route.params.volumeSlug || route.query.chapter || route.query.c),
);
// 会话校验期间只预载阅读器代码，挂载与正文请求仍由登录状态控制。
watch(
  () => chapterIntent.value && auth.state.hasSession,
  (shouldPreload) => {
    if (shouldPreload) void loadReader().catch(() => {});
  },
  { immediate: true },
);

const components = {
  NovelDetail,
  Reader,
};

const currentComponent = computed(() =>
  isNovelReaderRoute(route) ? "Reader" : "NovelDetail",
);
</script>
