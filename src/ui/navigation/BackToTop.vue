<template>
  <FloatingActionButton
    :main-on-click="scrollToTop"
    :main-visible="showButton"
    main-icon="ri-skip-up-line"
    :main-button-class="`btn-info btn-soft`"
    :main-label="translate('common.toTop.label')"
    :fab-class="`fixed right-6 bottom-18 z-float transition-opacity duration-500`"
  />
</template>

<script setup>
import { useLocale } from '@/i18n';
const { t: translate } = useLocale();

import FloatingActionButton from "@/ui/controls/FloatingActionButton.vue";

import { onMounted } from "vue";

import { useScrollTo } from "@/core/composables/useScrollTo";

const { showButton, scrollToTop, handleScroll } = useScrollTo();

onMounted(() => {
  handleScroll();
});
</script>
