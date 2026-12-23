<template>
  <Transition
    enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
    enter-from-class="translate-y-2 opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-100 ease-in motion-reduce:transition-none"
    leave-from-class="translate-y-0 opacity-100"
    leave-to-class="translate-y-2 opacity-0"
  >
    <div v-if="count > 0" class="pointer-events-none sticky bottom-4 z-sticky mt-4 flex justify-center">
      <div
        role="region"
        :aria-label="label || t('admin.selectedCount', { count })"
        class="alert alert-vertical sm:alert-horizontal pointer-events-auto w-full max-w-full border border-base-300 bg-base-100/95 shadow-lg backdrop-blur-md sm:w-fit"
      >
        <div class="flex items-center gap-2">
          <span class="badge badge-sm tabular-nums" :class="badgeClass">{{ count }}</span>
          <span class="text-sm font-medium">{{ label || t("admin.selectedCount", { count }) }}</span>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-1.5">
          <slot />
          <button
            type="button"
            class="btn btn-ghost"
            :class="buttonSize === 'sm' ? 'btn-sm' : ''"
            :disabled="busy"
            @click="emit('clear')"
          >
            {{ clearLabel || t("admin.clearSelection") }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import { useLocale } from "@/i18n";

defineProps({
  count: { type: Number, required: true },
  busy: Boolean,
  label: { type: String, default: "" },
  clearLabel: { type: String, default: "" },
  badgeClass: { type: String, default: "badge-primary" },
  buttonSize: { type: String, default: "sm" },
});
const emit = defineEmits(["clear"]);
const { t } = useLocale();
</script>
