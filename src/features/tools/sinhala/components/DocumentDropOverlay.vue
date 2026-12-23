<template>
  <Teleport v-if="mounted" to="body" :disabled="!fullscreen">
    <Transition
      enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-100 ease-in motion-reduce:transition-none"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="visible"
        role="status"
        aria-live="polite"
        class="pointer-events-none flex items-center justify-center"
        :class="
          fullscreen
            ? 'fixed inset-0 z-overlay bg-base-100/75 p-4 backdrop-blur-xs'
            : 'absolute inset-0 z-10'
        "
      >
        <div
          class="card card-dash card-md min-w-0 border-2 border-dashed border-primary"
          :class="
            fullscreen
              ? 'w-full max-w-lg bg-base-100 shadow-lg'
              : 'size-full bg-base-100/90 shadow-sm backdrop-blur-xs'
          "
        >
          <div
            class="card-body min-w-0 items-center justify-center gap-2 text-center"
          >
            <span
              class="flex size-10 shrink-0 items-center justify-center rounded-box bg-primary/10 text-xl text-primary lg:size-12 lg:text-2xl"
              aria-hidden="true"
            >
              <i class="ri-file-transfer-line"></i>
            </span>
            <div class="min-w-0 max-w-md space-y-1">
              <p
                class="font-serif text-base font-bold text-base-content lg:text-lg"
              >
                {{ title }}
              </p>
              <p
                v-if="description"
                class="text-xs text-base-content/65 sm:text-sm"
              >
                {{ description }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { onMounted, ref } from "vue";

defineProps({
  visible: { type: Boolean, required: true },
  title: { type: String, required: true },
  description: { type: String, default: "" },
  fullscreen: { type: Boolean, default: false },
});

const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
</script>
