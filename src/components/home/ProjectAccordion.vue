<template>
  <div ref="root" class="min-w-0">
    <div class="space-y-3">
      <CatalogAccordionCard
        v-for="item in visibleItems"
        :key="item.name"
        :expanded="selectedName === item.name"
        :group-name="groupName"
        :value="item.name"
        :to="canEnter(item) ? item.to || { name: item.name } : null"
        :class="
          isPaused(item)
            ? 'border-warning/40 hover:border-warning/65 [&_[data-card-motion=actions]_.text-primary]:text-warning [&_[data-card-motion=cover]_img]:opacity-65 [&_[data-card-motion=cover]_img]:grayscale'
            : ''
        "
        :title="translate(item.titleKey)"
        title-tag="h4"
        :cover="{
          src: item.cover || '',
          icon: item.icon,
          sizes: '(min-width: 1280px) 560px, (min-width: 768px) 45vw, calc(100vw - 3rem)',
        }"
        :action="actionLabel(item)"
        @select="selectItem(item.name)"
        @activate="siteConfig.notifyModuleMaintenance(moduleIdOf(item), targetPathOf(item))"
      >
        <template #tags>
          <span
            v-if="isPaused(item)"
            class="badge badge-warning badge-sm gap-1 font-medium"
          >
            <i class="ri-tools-line text-xs" aria-hidden="true"></i>
            {{ translate("common.moduleMaintenance.badge") }}
          </span>
          <CatalogBadge v-if="item.categoryKey">
            {{ translate(item.categoryKey) }}
          </CatalogBadge>
          <CatalogBadge
            v-for="info in item.metadata || []"
            :key="info.labelKey"
            :icon="info.icon"
          >
            {{ translate(info.labelKey) }}
          </CatalogBadge>
        </template>
        <template #description>
          <template v-if="isPaused(item) && siteConfig.moduleNotice(moduleIdOf(item))">
            <span class="font-medium text-warning">
              {{ siteConfig.moduleNotice(moduleIdOf(item)) }}
            </span>
            <span> · </span>
          </template>
          {{ translate(item.descriptionKey) }}
        </template>
        <template #meta>
          <CatalogMeta v-if="item.minPlayers != null" icon="ri-group-line" class="text-xs">
            {{ translate("games.playerRange", { min: item.minPlayers, max: item.maxPlayers }) }}
          </CatalogMeta>
        </template>
      </CatalogAccordionCard>
    </div>
    <router-link v-if="items.length > limit" :to="moreTo" class="btn btn-ghost btn-sm mt-3 w-full">
      {{ translate("home.workshop.viewMore") }}<i class="ri-arrow-right-line" aria-hidden="true"></i>
    </router-link>
  </div>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import CatalogAccordionCard from "@/components/interaction/navigation/CatalogAccordionCard.vue";
import CatalogBadge from "@/components/interaction/navigation/CatalogBadge.vue";
import CatalogMeta from "@/components/interaction/navigation/CatalogMeta.vue";
import { moriSession } from "@/composables/auth/useMoriAuth";
import { useCardTransition } from "@/composables/home/useCardTransition";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/stores/site-config";

const props = defineProps({
  items: { type: Array, required: true },
  actionKey: { type: String, required: true },
  moreTo: { type: [String, Object], required: true },
  defaultOpen: { type: String, default: "" },
  limit: { type: Number, default: 3, validator: (value) => Number.isInteger(value) && value > 0 },
});
const { t: translate } = useLocale();
const siteConfig = useSiteConfigStore();
const root = ref(null);
const { change } = useCardTransition(root);
const groupName = `home-projects-${useId()}`;

const moduleIdOf = (item) => item.id || item.name;
const targetPathOf = (item) => (typeof item.to === "string" ? item.to : `/games/${item.id || item.name}`);
const isPaused = (item) => !siteConfig.isModuleEnabled(moduleIdOf(item));
const canEnter = (item) => siteConfig.isModuleEnabled(moduleIdOf(item)) || moriSession.isAdmin;
const actionLabel = (item) =>
  translate(canEnter(item) ? props.actionKey : "common.moduleMaintenance.viewDetails");

const visibleItems = computed(() => props.items.slice(0, props.limit));
const defaultItem = computed(() => {
  const preferred = visibleItems.value.find((item) => item.name === props.defaultOpen);
  if (preferred && !isPaused(preferred)) return preferred;
  return visibleItems.value.find((item) => !isPaused(item)) || preferred || visibleItems.value[0];
});
const selectedName = ref(defaultItem.value?.name || null);
let userSelected = false;

function selectItem(name) {
  userSelected = true;
  if (name !== selectedName.value) void change(() => { selectedName.value = name; });
}

watch(
  [visibleItems, defaultItem],
  ([items, nextDefault]) => {
    if (!items.some((item) => item.name === selectedName.value)) {
      selectedName.value = nextDefault?.name || null;
      return;
    }
    if (!userSelected && nextDefault && selectedName.value !== nextDefault.name) {
      selectedName.value = nextDefault.name;
    }
  },
);
</script>
