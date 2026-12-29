<template>
  <section class="min-w-0" :aria-label="label">
    <div ref="searchBox" class="relative min-w-0">
      <div class="flex gap-2">
        <div
          class="input flex h-auto min-h-12 w-full min-w-0 flex-wrap items-center gap-2 py-2 transition-shadow focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-base-content/20"
        >
          <label :for="inputId" class="sr-only">{{ placeholder }}</label>
          <i
            class="ri-search-line shrink-0 text-base-content/45"
            aria-hidden="true"
          ></i>

          <div
            v-if="chips.length"
            class="flex max-w-full flex-wrap items-center gap-1.5"
          >
            <button
              v-for="chip in chips"
              :key="chip.key"
              type="button"
              class="badge h-7 max-w-full gap-1 pl-2.5 pr-1.5"
              :class="chip.badgeClass || 'badge-primary badge-soft'"
              :aria-label="chip.removeLabel"
              @click="emit('remove-chip', chip)"
            >
              <span class="truncate">{{ chip.label }}</span>
              <i class="ri-close-line shrink-0" aria-hidden="true"></i>
            </button>
          </div>

          <input
            :id="inputId"
            ref="inputRef"
            :value="modelValue"
            type="search"
            :role="suggestions ? 'combobox' : undefined"
            class="min-w-32 flex-1"
            :placeholder="placeholder"
            autocomplete="off"
            spellcheck="false"
            :aria-autocomplete="suggestions ? 'list' : undefined"
            :aria-expanded="suggestions ? suggestions.open : undefined"
            :aria-controls="activeControlsId"
            :aria-activedescendant="activeDescendantId"
            @input="onInput"
            @focus="emit('focus', $event)"
            @click="emit('click', $event)"
            @keydown="emit('keydown', $event)"
            @compositionstart="emit('compositionstart', $event)"
            @compositionend="emit('compositionend', $event)"
          />

          <button
            v-if="hasClearAction"
            type="button"
            class="btn btn-circle btn-ghost btn-xs shrink-0"
            :aria-label="clearLabel"
            @click="emit('clear')"
          >
            <i class="ri-delete-bin-line" aria-hidden="true"></i>
          </button>
        </div>

        <slot name="actions"></slot>
      </div>

      <FilterTokenSuggestions
        v-if="suggestions"
        :open="suggestions.open"
        :anchor="searchBox"
        :id-prefix="suggestions.idPrefix"
        :header="suggestions.header"
        :groups="suggestions.groups"
        :active-index="suggestions.activeIndex"
        :empty-text="suggestions.emptyText"
        @update:active-index="emit('update:activeSuggestionIndex', $event)"
        @select="emit('select-suggestion', $event)"
        @close="emit('close-suggestions')"
      />
    </div>

    <div v-if="$slots.hint" class="mt-2 px-1 text-xs text-base-content/45">
      <slot name="hint"></slot>
    </div>

    <div v-if="$slots.filter" class="mt-3">
      <slot name="filter"></slot>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import FilterTokenSuggestions from "@/ui/controls/FilterTokenSuggestions.vue";

const props = defineProps({
  modelValue: {
    type: String,
    default: "",
  },
  inputId: {
    type: String,
    required: true,
  },
  label: {
    type: String,
    required: true,
  },
  placeholder: {
    type: String,
    default: "",
  },
  chips: {
    type: Array,
    default: () => [],
  },
  resultsId: {
    type: String,
    default: "",
  },
  suggestions: {
    type: Object,
    default: null,
  },
  clearLabel: {
    type: String,
    default: "",
  },
  showClear: {
    type: Boolean,
    default: undefined,
  },
});

const emit = defineEmits([
  "update:modelValue",
  "remove-chip",
  "clear",
  "input",
  "focus",
  "click",
  "keydown",
  "compositionstart",
  "compositionend",
  "select-suggestion",
  "update:activeSuggestionIndex",
  "close-suggestions",
]);

const searchBox = ref(null);
const inputRef = ref(null);

const hasClearAction = computed(() =>
  props.showClear !== undefined
    ? props.showClear
    : props.chips.length > 0 || Boolean(props.modelValue),
);

const activeControlsId = computed(() => {
  if (props.suggestions?.open) return `${props.suggestions.idPrefix}-suggestions`;
  return props.resultsId || undefined;
});

const activeDescendantId = computed(() => {
  if (
    props.suggestions?.open &&
    props.suggestions.activeIndex >= 0 &&
    props.suggestions.optionCount > 0
  ) {
    return `${props.suggestions.idPrefix}-option-${props.suggestions.activeIndex}`;
  }
  return undefined;
});

const onInput = (event) => {
  emit("update:modelValue", event.currentTarget.value);
  emit("input", event);
};

defineExpose({ inputRef, searchBox });
</script>
