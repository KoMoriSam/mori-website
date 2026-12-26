<template>
  <div class="content-image relative overflow-hidden bg-base-200">
    <img
      v-if="src && !failed"
      v-bind="imageAttrs"
      :alt="alt"
      :width="width"
      :height="height"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      class="absolute inset-0 size-full"
      :class="[contain ? 'object-contain' : 'object-cover', zoom ? 'transition-[opacity,transform,scale] duration-500 ease-out group-hover:scale-105 motion-reduce:transform-none motion-reduce:transition-none' : '']"
    />
    <div v-else class="flex size-full items-center justify-center p-5 font-serif text-xl text-base-content/60">
      <slot>{{ alt }}</slot>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { getImageAttrs } from '@/core/media/responsive-images';

const props = defineProps({
  src: { type: String, default: '' },
  alt: { type: String, default: '' },
  sizes: { type: String, default: '(min-width: 1280px) 600px, (min-width: 640px) 50vw, calc(100vw - 3rem)' },
  width: { type: Number, default: 1200 },
  height: { type: Number, default: 800 },
  contain: Boolean,
  eager: Boolean,
  zoom: Boolean,
});
const failed = ref(false);
function handleError() {
  failed.value = true;
}
const imageAttrs = computed(() =>
  getImageAttrs(props.src, props.sizes, { onError: handleError }),
);
watch(() => props.src, () => { failed.value = false; });
</script>
