<template>
  <ul
    v-if="items.length"
    class="list rounded-box border transition-colors"
    :class="[
      toneStyle.container,
      scrollable && items.length > 1
        ? 'max-h-56 overflow-y-auto scrollbar-thin'
        : '',
    ]"
  >
    <li
      v-for="item in items"
      :key="item.key"
      class="list-row items-center shrink-0"
      :class="selectable && item.current ? 'bg-primary/6' : ''"
    >
      <component
        :is="selectable ? 'button' : 'div'"
        :type="selectable ? 'button' : undefined"
        class="list-col-grow rounded-field flex min-w-0 items-center gap-3 text-left"
        :class="
          selectable &&
          'cursor-pointer transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60'
        "
        :disabled="selectable ? disabled || item.disabled : undefined"
        @click="selectable && emit('select', item.raw)"
      >
        <Avatar
          :src="item.avatarUrl"
          :icon="item.avatarIcon"
          :name="item.displayName"
          size-class="size-10 shrink-0"
          text-class="text-base"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <slot name="status" :item="item.raw" :summary="item">
              <span v-if="item.current" class="badge badge-primary badge-xs">
                {{ t("auth.currentBadge") }}
              </span>
            </slot>
            <span
              class="text-sm font-semibold"
              :class="selectable ? 'truncate' : 'min-w-0 wrap-anywhere'"
            >
              {{ item.displayName }}
            </span>
            <span v-if="item.uidLabel" class="badge badge-xs font-mono">
              {{ item.uidLabel }}
            </span>
          </div>
          <p
            v-if="item.primarySub"
            class="mt-0.5 truncate text-sm opacity-65"
            :class="{ 'font-mono': item.primaryMono }"
          >
            {{ item.primarySub }}
          </p>
          <!-- <p v-if="item.secondarySub" class="truncate text-xs opacity-55">
            <small>
              {{ item.secondarySub }}
            </small>
          </p> -->
        </div>
        <template v-if="selectable && (isRowLoading(item) || showArrow)">
          <span
            v-if="isRowLoading(item)"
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
      <slot name="actions" :item="item.raw" :summary="item" />
      <i
        v-if="showTrailingIcon && !$slots.actions"
        :class="[icon, toneStyle.icon]"
        class="shrink-0 self-center text-xl"
        aria-hidden="true"
      />
    </li>
  </ul>
</template>

<script setup>
import { computed } from "vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import { useLocale } from "@/i18n";
import { formatUid } from "../../../../shared/users.js";

const TONE_STYLES = {
  neutral: {
    container: "border-base-300 bg-base-200/40",
    icon: "text-base-content/55",
  },
  success: {
    container: "border-success/40 bg-success/5",
    icon: "text-success",
  },
  warning: {
    container: "border-warning/40 bg-warning/5",
    icon: "text-warning",
  },
  error: {
    container: "border-error/40 bg-error/5",
    icon: "text-error",
  },
};

const props = defineProps({
  accounts: { type: Array, default: () => [] },
  selectable: Boolean,
  disabled: Boolean,
  loadingId: { type: String, default: "" },
  tone: {
    type: String,
    default: "neutral",
    validator: (value) =>
      ["neutral", "success", "warning", "error"].includes(value),
  },
  icon: { type: String, default: "" },
  scrollable: Boolean,
  showArrow: { type: Boolean, default: true },
});

const emit = defineEmits(["select"]);
const { t } = useLocale();

const toneStyle = computed(() => TONE_STYLES[props.tone]);

const items = computed(() => {
  const list = [];
  for (let index = 0; index < props.accounts.length; index++) {
    const info = props.accounts[index];
    if (!info) continue;
    const username = (info.username || "").trim();
    const login = (info.login || "").trim();
    const email = (info.email || "").trim();
    const explicitSubtitle = (info.subtitle || "").trim();
    const displayName =
      (info.displayName || "").trim() ||
      (info.name || "").trim() ||
      username ||
      login ||
      email;
    if (!displayName) continue;

    let primarySub = "";
    let primaryMono = false;
    let secondarySub = "";
    if (explicitSubtitle) {
      primarySub = explicitSubtitle;
      primaryMono =
        explicitSubtitle.startsWith("@") || explicitSubtitle.includes("@");
    } else {
      const rawHandle = username || login;
      if (rawHandle) {
        primarySub = `@${rawHandle}`;
        primaryMono = true;
        if (email) secondarySub = email;
      } else if (email) {
        primarySub = email;
        primaryMono = true;
      }
    }
    if (primarySub === displayName) {
      primarySub = secondarySub;
      secondarySub = "";
    }

    list.push({
      raw: info,
      key: info.id ?? info.uid ?? `${displayName}:${primarySub}:${index}`,
      displayName,
      avatarUrl: info.avatarUrl || "",
      avatarIcon: info.icon || "",
      uidLabel: info.uid != null ? formatUid(info.uid) : "",
      primarySub,
      primaryMono,
      secondarySub,
      current: Boolean(info.current),
      disabled: Boolean(info.disabled),
    });
  }
  return list;
});

const showTrailingIcon = computed(
  () => Boolean(props.icon) && !props.selectable && items.value.length === 1,
);

function isRowLoading(item) {
  return (
    Boolean(props.loadingId) && (item.raw.id ?? item.key) === props.loadingId
  );
}
</script>
