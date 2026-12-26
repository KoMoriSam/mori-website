<template>
  <FloatingActionButton
    ref="fab"
    :main-on-click="jump"
    :main-visible="showButton"
    :main-progress="progressConfig"
    :main-icon="destination === 'top' ? 'ri-skip-up-line' : 'ri-skip-down-line'"
    main-button-class="btn-info btn-dash bg-base-100 text-info"
    :main-label="translate(`common.scroll.${destination}`)"
  />
</template>

<script setup>
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { useScrollTo } from "@/core/composables/useScrollTo";
import { useLocale } from "@/i18n";
import FloatingActionButton from "@/ui/controls/FloatingActionButton.vue";

const { t: translate } = useLocale();
const route = useRoute();
const fab = ref(null);
const { showButton, scrollProgress, isScrolling, destination, jump } = useScrollTo({
  pageKey: () => route.path,
  onScrollDelta: (delta) => fab.value.handleScrollDelta(delta),
  onFastScrollEnd: () => fab.value.wakeAfterScroll(),
});
const progressConfig = computed(() => ({
  value: scrollProgress.value,
  active: isScrolling.value,
}));
</script>
