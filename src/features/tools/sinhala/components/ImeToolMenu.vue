<template>
  <label
    class="label min-w-0 max-w-full whitespace-normal cursor-pointer gap-1 p-0"
  >
    <Tooltip :disabled="disabled" class="shrink-0">
      <ActionMenu
        :label="translate('sinhala.ime.selectTool')"
        :groups="menuGroups"
        :disabled="disabled"
        placement="bottom"
        align="start"
        panel-class="min-w-48"
        :trigger-class="
          mode !== 'off'
            ? 'btn btn-ghost btn-sm text-primary'
            : 'btn btn-ghost btn-sm'
        "
        @select="handleSelect"
      >
        <template #trigger>
          <i :class="triggerIcon" aria-hidden="true"></i>
          {{ currentModeLabel }}
          <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
        </template>
      </ActionMenu>
      <template #tooltip-content>
        <p>{{ translate("sinhala.ime.selectTool") }}</p>
        <p class="inline-flex items-center gap-0.5">
          <kbd class="kbd kbd-xs">{{ keys.mod }}</kbd>
          <kbd class="kbd kbd-xs">{{ keys.shift }}</kbd>
          <kbd class="kbd kbd-xs">{{ keys.space }}</kbd>
        </p>
      </template>
    </Tooltip>
  </label>
  <Tooltip
    v-if="mode !== 'off'"
    :text="translate('sinhala.ime.helpButton')"
    :disabled="disabled"
    class="shrink-0"
  >
    <button
      type="button"
      class="inline-flex cursor-pointer items-center justify-center"
      :disabled="disabled"
      :aria-label="translate('sinhala.ime.helpButton')"
      @click="emit('open-help', mode)"
    >
      <i class="ri-question-line" aria-hidden="true"></i>
    </button>
  </Tooltip>
</template>

<script setup>
import { computed } from "vue";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { usePlatformKeys } from "@/core/composables/usePlatformKeys";
import { useLocale } from "@/i18n";

const props = defineProps({
  mode: {
    type: String,
    required: true,
    validator: (value) => ["off", "wijesekara", "singlish"].includes(value),
  },
  disabled: { type: Boolean, default: false },
  fuzzyEnabled: { type: Boolean, default: true },
});

const emit = defineEmits(["select-mode", "toggle-fuzzy", "open-help"]);

const { t: translate } = useLocale();
const { keys } = usePlatformKeys();

const triggerIcon = computed(() =>
  props.mode === "singlish"
    ? "ri-translate-2"
    : props.mode === "wijesekara"
      ? "ri-keyboard-line"
      : "ri-input-method-line",
);

const currentModeLabel = computed(() => {
  if (props.mode === "wijesekara") {
    return translate("sinhala.ime.modes.wijesekara");
  }
  if (props.mode === "singlish") {
    return translate("sinhala.ime.modes.singlish");
  }
  return translate("sinhala.ime.modes.system");
});

function handleSelect(id) {
  if (id === "toggle-fuzzy") {
    emit("toggle-fuzzy");
    return;
  }
  emit("select-mode", id);
}

const menuGroups = computed(() => [
  {
    items: [
      {
        id: "singlish",
        label: translate("sinhala.ime.modes.singlishFull"),
        icon: "ri-translate-2",
        role: "menuitemradio",
        active: props.mode === "singlish",
        checked: props.mode === "singlish",
      },
      {
        id: "wijesekara",
        label: translate("sinhala.ime.modes.wijesekaraFull"),
        icon: "ri-keyboard-line",
        role: "menuitemradio",
        active: props.mode === "wijesekara",
        checked: props.mode === "wijesekara",
      },
      {
        id: "off",
        label: translate("sinhala.ime.modes.system"),
        icon: "ri-computer-line",
        role: "menuitemradio",
        active: props.mode === "off",
        checked: props.mode === "off",
      },
    ],
  },
  {
    items: [
      {
        id: "toggle-fuzzy",
        label: translate("sinhala.ime.fuzzyMatch"),
        icon: "ri-sparkling-line",
        role: "menuitemcheckbox",
        checked: props.fuzzyEnabled,
      },
    ],
  },
]);
</script>
