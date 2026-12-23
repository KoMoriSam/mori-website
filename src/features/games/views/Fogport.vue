<template>
  <Room
    game-type="fogport"
    :entry-notice="entryNotice"
  >
    <template v-if="moduleNotice" #notice>
      <ModuleNotice module-id="fogport" />
    </template>
    <template #page-notice>
      <p
        class="flex items-start gap-2 text-xs leading-5 text-base-content/75"
        role="status"
      >
        <span class="badge badge-warning badge-soft badge-sm shrink-0">{{
          t("fogport.testStatus")
        }}</span>
        <span>{{ t("fogport.testNotice") }}</span>
      </p>
    </template>
    <template #page-actions="{ room }"
      ><ReferenceDialog v-if="room.status !== 'lobby'" mobile-only
    /></template>
    <template #instructions
      ><h2 class="font-serif text-xl font-bold">{{ t("fogport.howTo") }}</h2>
      <p class="mt-4 text-sm leading-7 text-base-content/70">
        {{ t("fogport.guide") }}
      </p></template
    >
    <template #lobby-guide
      ><div class="divider"></div>
      <PlayGuide />
      <div class="divider"></div
    ></template>
    <template #settings="{ room, canAct, run }">
      <section class="card">
        <div class="card-body gap-3 p-0">
          <h2 class="card-title font-serif">{{ t("fogport.gameMode") }}</h2>
          <select
            class="select w-full"
            :aria-label="t('fogport.gameMode')"
            :value="room.gameConfig.mode"
            :disabled="!canAct || room.hostId !== room.selfId"
            @change="
              run('configure', { config: { mode: $event.target.value } })
            "
          >
            <option value="full">{{ t("fogport.full") }}</option>
            <option value="introductory">
              {{ t("fogport.introductory") }}
            </option>
          </select>
          <p class="text-xs text-base-content/60">
            {{ t("fogport.modeHint") }}
          </p>
        </div>
      </section>
    </template>
    <template #default="{ room, canAct, run, error }"
      ><PlayTable :room="room" :can-act="canAct" :run="run" :error="error"
    /></template>
    <template #sidebar="{ room, expandSidebar }"
      ><Sidebar :room="room" @expand="expandSidebar()"
    /></template>
  </Room>
</template>

<script setup>
import { computed } from "vue";
import Room from "@/features/games/room/components/Room.vue";
import ModuleNotice from "@/features/site/components/ModuleNotice.vue";
import PlayTable from "@/features/games/fogport/components/PlayTable.vue";
import ReferenceDialog from "@/features/games/fogport/components/ReferenceDialog.vue";
import Sidebar from "@/features/games/fogport/components/Sidebar.vue";
import PlayGuide from "@/features/games/fogport/components/PlayGuide.vue";
import { provideFogportLayout } from "@/features/games/fogport/composables/useFogportLayout";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useLocale } from "@/i18n";

const { t } = useLocale();
const siteConfig = useSiteConfigStore();
const moduleNotice = computed(() =>
  siteConfig.isModuleEnabled("fogport")
    ? ""
    : siteConfig.moduleNotice("fogport") || t("common.moduleUnavailable"),
);
const entryNotice = computed(() => {
  const test = `${t("fogport.testStatus")} · ${t("fogport.testNotice")}`;
  return moduleNotice.value ? `${moduleNotice.value} · ${test}` : test;
});
provideFogportLayout();
</script>
