<template>
  <ContentPage
    eyebrow="Tool List"
    :title="translate('tools.title')"
    :description="translate('tools.description')"
    :metas-label="translate('tools.info')"
  >
    <template #meta>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-tools-line" aria-hidden="true"></i>
        {{ translate("tools.count", { count: TOOLS.length }) }}
      </span>
    </template>
    <section
      class="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6"
      :aria-label="translate('tools.available')"
    >
      <CatalogCard
        v-for="tool in TOOLS"
        :key="tool.name"
        :to="canEnter(tool.name) ? tool.to : null"
        :role="canEnter(tool.name) ? undefined : 'button'"
        :tabindex="canEnter(tool.name) ? undefined : 0"
        :class="
          isPaused(tool.name)
            ? 'cursor-pointer border-warning/40 hover:border-warning/65 [&_[data-card-motion=actions]_.text-primary]:text-warning [&_[data-card-motion=cover]_img]:opacity-65 [&_[data-card-motion=cover]_img]:grayscale'
            : ''
        "
        :title="translate(tool.titleKey)"
        :cover="{
          src: tool.cover,
          icon: tool.icon,
          class: 'min-h-44 flex-1 sm:min-h-56',
        }"
        layout="responsive"
        :action="actionLabel(tool.name)"
        @click="onCardClick(tool)"
        @keydown.enter="onCardKeydown($event, tool)"
        @keydown.space="onCardKeydown($event, tool)"
      >
        <template #tags>
          <span
            v-if="isPaused(tool.name)"
            class="badge badge-warning badge-sm gap-1 font-medium"
          >
            <i class="ri-tools-line text-xs" aria-hidden="true"></i>
            {{ translate("common.moduleMaintenance.badge") }}
          </span>
          <CatalogBadge>{{ translate(tool.categoryKey) }}</CatalogBadge>
        </template>
        <template #description>
          <template v-if="isPaused(tool.name) && siteConfig.moduleNotice(tool.name)">
            <span class="font-medium text-warning">{{ siteConfig.moduleNotice(tool.name) }}</span>
            <span> · </span>
          </template>
          {{ translate(tool.descriptionKey) }}
        </template>
      </CatalogCard>
    </section>
  </ContentPage>
</template>

<script setup>
import CatalogBadge from "@/components/interaction/navigation/CatalogBadge.vue";
import CatalogCard from "@/components/interaction/navigation/CatalogCard.vue";
import ContentPage from "@/components/layout/ContentPage.vue";
import { moriSession } from "@/composables/auth/useMoriAuth";
import { TOOLS } from "@/constants/tools";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/stores/site-config";

const { t: translate } = useLocale();
const siteConfig = useSiteConfigStore();

const isPaused = (id) => !siteConfig.isModuleEnabled(id);
const canEnter = (id) => siteConfig.isModuleEnabled(id) || moriSession.isAdmin;
const actionLabel = (id) =>
  translate(canEnter(id) ? "tools.open" : "common.moduleMaintenance.viewDetails");

function onCardClick(tool) {
  if (!canEnter(tool.name)) siteConfig.notifyModuleMaintenance(tool.name, tool.to);
}

function onCardKeydown(event, tool) {
  if (canEnter(tool.name)) return;
  event.preventDefault();
  siteConfig.notifyModuleMaintenance(tool.name, tool.to);
}
</script>
