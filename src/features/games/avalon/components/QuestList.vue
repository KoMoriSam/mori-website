<template>
  <div
    class="grid shrink-0 grid-cols-5 gap-2"
    :aria-label="t('avalon.quests')"
  >
    <Popover
      v-for="(size, index) in teamSizes"
      :key="index"
      :ref="(el) => setQuestPopover(index, el)"
      hover
      popup="dialog"
      align="center"
      :gap="8"
      :label="`${t('avalon.questNumber', { n: index + 1 })} · ${size} ${questLabel(index)}`"
      :trigger-class="[
        'relative block h-full w-full min-w-0 wrap-break-word rounded-box border p-2 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-3',
        questClasses(index),
      ]"
      panel-class="flex flex-col overflow-hidden w-80 max-w-[calc(100vw-2rem)] p-0 text-left"
    >
      <template #trigger>
        <p class="text-xs">{{ t("avalon.questNumber", { n: index + 1 }) }}</p>
        <p class="mt-1 flex items-center justify-center gap-1 text-lg font-semibold tabular-nums">
          {{ size }}
          <i :class="questIcon(index)" class="text-sm font-normal" aria-hidden="true"></i>
          <span class="sr-only">{{ questLabel(index) }}</span>
        </p>
        <span
          v-if="participantCount >= 7 && index === 3"
          class="badge badge-warning badge-xs absolute -top-2 right-1 gap-0.5 px-1"
        >
          <i class="ri-sword-line text-[10px]" aria-hidden="true"></i>
          <span aria-hidden="true">2</span>
          <span class="sr-only">{{ t("avalon.twoFails") }}</span>
        </span>
      </template>
      <div class="max-h-[min(24rem,50dvh)] min-h-0 overflow-y-auto overscroll-contain p-3 scrollbar-thin">
        <QuestHistory :room="room" :quest="index" :player-count="participantCount" />
      </div>
    </Popover>
  </div>
</template>

<script setup>
import { computed, watch } from "vue";
import Popover from "@/ui/display/Popover.vue";
import { useLocale } from "@/i18n";
import { QUEST_TEAMS } from "../../../../../shared/games/avalon/index.js";
import QuestHistory from "./QuestHistory.vue";

const props = defineProps({
  room: { type: Object, default: null },
  playerCount: { type: Number, default: 5 },
});
const { t } = useLocale();
const participantCount = computed(
  () => props.room?.participants.length ?? props.playerCount,
);
const teamSizes = computed(
  () => props.room?.teamSizes ?? QUEST_TEAMS[participantCount.value] ?? QUEST_TEAMS[5],
);
const questPopovers = [];
const setQuestPopover = (index, el) => {
  questPopovers[index] = el;
};
const questResult = (index) =>
  props.room?.quests.find((quest) => quest.quest === index);

function questClasses(index) {
  const result = questResult(index);
  return result
    ? result.success
      ? "border-success/40 bg-success/10"
      : "border-error/40 bg-error/10"
    : props.room && index === props.room.questIndex
      ? "border-base-content/40 bg-base-200"
      : "border-base-300";
}
function questLabel(index) {
  const result = questResult(index);
  return t(
    result
      ? result.success ? "avalon.success" : "avalon.failure"
      : "avalon.people",
  );
}
function questIcon(index) {
  const result = questResult(index);
  return result
    ? result.success ? "ri-checkbox-circle-line" : "ri-close-circle-line"
    : "ri-group-line";
}
watch(participantCount, () => {
  for (const popover of questPopovers) popover?.close({ restoreFocus: false });
});
</script>
