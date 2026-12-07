<template>
  <ul class="list rounded-box border-base-300 bg-base-200/40 border">
    <li v-for="item in items" :key="item.id" class="list-row items-center">
      <component
        :is="selectable ? 'button' : 'div'"
        :type="selectable ? 'button' : undefined"
        class="list-col-grow rounded-field flex min-w-0 items-center gap-3 text-left"
        :class="selectable && 'cursor-pointer transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60'"
        :disabled="selectable ? disabled : undefined"
        @click="selectable && emit('select', item)"
      >
        <Avatar
          :src="item.avatarUrl"
          :icon="item.icon"
          :name="item.displayName"
          size-class="size-10"
          text-class="text-base"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="text-sm font-semibold" :class="selectable ? 'truncate' : 'min-w-0 wrap-anywhere'">
              {{ item.displayName }}
            </span>
            <slot name="status" :item="item">
              <span
                v-if="item.current"
                class="badge badge-soft badge-primary badge-xs shrink-0"
              >
                {{ t("authCenter.login.currentBadge") }}
              </span>
            </slot>
          </div>
          <div v-if="subtitle(item)" class="truncate text-xs opacity-65">
            {{ subtitle(item) }}
          </div>
        </div>
        <template v-if="selectable">
          <span
            v-if="loadingId === item.id"
            class="loading loading-spinner loading-xs shrink-0"
            aria-hidden="true"
          ></span>
          <i
            v-else
            class="ri-arrow-right-s-line shrink-0 text-base opacity-45"
            aria-hidden="true"
          ></i>
        </template>
      </component>
      <slot name="actions" :item="item"></slot>
    </li>
  </ul>
</template>

<script setup>
import Avatar from "@/features/auth/components/Avatar.vue";
import { useLocale } from "@/i18n";

defineProps({
  items: { type: Array, required: true },
  selectable: Boolean,
  disabled: Boolean,
  loadingId: String,
});
const emit = defineEmits(["select"]);
const { t } = useLocale();

function subtitle(item) {
  if (item.username) return `@${item.username}`;
  if (item.email) return item.email;
  return item.subtitle ?? (item.login ? `@${item.login}` : "");
}
</script>
