<template>
  <div
    v-if="listOnly"
    :class="[
      'space-y-1 py-2',
      mobile ? 'min-h-32' : 'min-h-0 flex-1 overflow-hidden',
    ]"
    aria-hidden="true"
  >
    <div
      v-for="line in mobile ? 8 : 12"
      :key="line"
      class="flex h-8 items-center gap-2 px-2"
      :class="line % 4 === 1 ? 'rounded-lg bg-base-200/60' : 'ml-4'"
    >
      <span
        v-if="novel && line % 4 === 1"
        class="skeleton size-3 shrink-0 motion-reduce:animate-none"
      ></span>
      <span
        class="skeleton h-3 motion-reduce:animate-none"
        :class="line % 3 ? 'w-4/5' : 'w-3/5'"
      ></span>
    </div>
  </div>
  <div
    v-else
    class="not-prose min-w-0 w-full max-w-full"
    :class="mobile ? '' : 'flex h-full min-h-0 flex-col'"
    aria-hidden="true"
  >
    <div
      :class="
        mobile
          ? 'rounded-box border border-base-300/90 bg-base-100 p-2'
          : 'mb-3'
      "
    >
      <div
        class="flex w-full min-w-0 items-center gap-2"
        :class="mobile ? 'px-1' : 'justify-between'"
      >
        <i
          class="shrink-0 text-2xl text-primary"
          :class="novel ? 'ri-book-2-line' : 'ri-list-unordered'"
        ></i>
        <template v-if="mobile">
          <span class="min-w-0 flex-1 text-xs py-0">
            <span class="flex min-w-0 items-center gap-2 leading-tight">
              <small class="min-w-0 truncate font-bold">{{
                translate("reader.toc.progress")
              }}</small>
              <small class="shrink-0 font-semibold text-primary">0%</small>
            </span>
            <span
              class="skeleton mt-0.5 block h-3 w-2/3 motion-reduce:animate-none"
            ></span>
          </span>
          <i class="ri-arrow-down-s-line shrink-0"></i>
        </template>
        <template v-else>
          <h2 class="truncate text-base font-bold">
            {{ translate("reader.toc.progress") }}
          </h2>
          <span class="ml-auto shrink-0 text-xs font-semibold text-primary"
            >0%</span
          >
        </template>
      </div>
      <progress
        class="progress progress-primary block h-1.5 w-full"
        :class="mobile ? 'mt-2 mb-1' : 'mt-2'"
        value="0"
        max="100"
      ></progress>
    </div>
    <div
      v-if="!mobile"
      class="min-h-0 flex-1 space-y-1 overflow-hidden py-2"
    >
      <div
        v-for="line in 12"
        :key="line"
        class="flex h-8 items-center gap-2 px-2"
        :class="line % 4 === 1 ? 'rounded-lg bg-base-200/60' : 'ml-4'"
      >
        <span
          v-if="novel && line % 4 === 1"
          class="skeleton size-3 shrink-0 motion-reduce:animate-none"
        ></span>
        <span
          class="skeleton h-3 motion-reduce:animate-none"
          :class="line % 3 ? 'w-4/5' : 'w-3/5'"
        ></span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useLocale } from "@/i18n";

defineProps({
  mobile: { type: Boolean, default: false },
  novel: { type: Boolean, default: false },
  listOnly: { type: Boolean, default: false },
});
const { t: translate } = useLocale();
</script>
