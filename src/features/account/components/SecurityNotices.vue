<template>
  <section
    v-if="visibleGroups.length"
    :aria-label="t('account.security.notices.title')"
  >
    <!-- Desktop inline alerts -->
    <div class="mb-6 hidden space-y-3 lg:block">
      <div
        v-for="group in visibleGroups"
        :key="group.level"
        :role="group.level === 'info' ? 'status' : 'alert'"
        class="alert alert-horizontal alert-soft"
        :class="levelStyles[group.level].alert"
      >
        <i
          :class="levelStyles[group.level].icon"
          class="shrink-0 text-lg"
          aria-hidden="true"
        ></i>
        <ul class="list">
          <li
            v-for="message in group.messages"
            :key="message.params?.provider || message.key"
            class="list-row px-0 py-2"
          >
            {{ translateMessage(message) }}
          </li>
        </ul>
        <ul
          v-if="group.actions.length"
          class="flex max-w-46 flex-wrap justify-end gap-2"
        >
          <li v-for="action in group.actions" :key="action">
            <RouterLink
              v-if="action === 'identities'"
              :to="{ name: 'security', hash: '#security-connected-accounts' }"
              class="btn btn-sm"
              :class="levelStyles[group.level].button"
            >
              {{ t("account.security.notices.viewLinkedAccounts") }}
            </RouterLink>
            <button
              v-else
              type="button"
              class="btn btn-sm"
              :class="levelStyles[group.level].button"
              :disabled="busy"
              @click="triggerAction(action)"
            >
              {{ t(actionLabels[action]) }}
            </button>
          </li>
        </ul>
      </div>
    </div>

    <!-- Mobile flush banners stacked upward directly above the bottom dock -->
    <div
      ref="mobileRootRef"
      class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-float shadow-[0_-4px_12px_rgba(0,0,0,0.06)] lg:hidden"
    >
      <div
        v-if="upperItems.length"
        :id="panelId"
        :inert="!expanded"
        class="grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none"
        :class="
          expanded
            ? 'grid-rows-[1fr] opacity-100'
            : 'pointer-events-none grid-rows-[0fr] opacity-0'
        "
      >
        <div class="overflow-hidden">
          <div class="max-h-[55dvh] overflow-y-auto">
            <div
              v-for="item in upperItems"
              :key="item.id"
              :role="item.level === 'info' ? 'status' : 'alert'"
              class="alert alert-horizontal alert-soft grid-cols-[auto_minmax(0,1fr)] rounded-none border-x-0 border-b-0 shadow-none"
              :class="levelStyles[item.level].alert"
            >
              <i
                :class="levelStyles[item.level].icon"
                class="shrink-0 self-start pt-0.5 text-base"
                aria-hidden="true"
              ></i>
              <div
                class="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5"
              >
                <p
                  class="min-w-0 flex-1 text-start text-xs leading-snug sm:text-sm"
                >
                  {{ translateMessage(item) }}
                </p>
                <div
                  v-if="item.actions.length"
                  class="ms-auto flex shrink-0 flex-wrap gap-1.5"
                >
                  <template v-for="action in item.actions" :key="action">
                    <RouterLink
                      v-if="action === 'identities'"
                      :to="{
                        name: 'security',
                        hash: '#security-connected-accounts',
                      }"
                      class="btn btn-xs"
                      :class="levelStyles[item.level].button"
                      @click="expanded = false"
                    >
                      {{ t("account.security.notices.viewLinkedAccounts") }}
                    </RouterLink>
                    <button
                      v-else
                      type="button"
                      class="btn btn-xs"
                      :class="levelStyles[item.level].button"
                      :disabled="busy"
                      @click="triggerAction(action)"
                    >
                      {{ t(actionLabels[action]) }}
                    </button>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Stationary bottom banner: identical layout before and after expanding -->
      <div
        :role="primaryItem.level === 'info' ? 'status' : 'alert'"
        class="alert alert-horizontal alert-soft grid-cols-[auto_minmax(0,1fr)] rounded-none border-x-0 border-b-0 shadow-none"
        :class="levelStyles[primaryItem.level].alert"
      >
        <i
          :class="levelStyles[primaryItem.level].icon"
          class="shrink-0 self-start pt-0.5 text-base"
          aria-hidden="true"
        ></i>
        <div
          class="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5"
        >
          <p class="min-w-0 flex-1 text-start text-xs leading-snug sm:text-sm">
            {{ translateMessage(primaryItem) }}
          </p>
          <div
            v-if="primaryItem.actions.length || upperItems.length"
            class="ms-auto flex shrink-0 flex-wrap items-center gap-1.5"
          >
            <template v-for="action in primaryItem.actions" :key="action">
              <RouterLink
                v-if="action === 'identities'"
                :to="{
                  name: 'security',
                  hash: '#security-connected-accounts',
                }"
                class="btn btn-xs"
                :class="levelStyles[primaryItem.level].button"
                @click="expanded = false"
              >
                {{ t("account.security.notices.viewLinkedAccounts") }}
              </RouterLink>
              <button
                v-else
                type="button"
                class="btn btn-xs"
                :class="levelStyles[primaryItem.level].button"
                :disabled="busy"
                @click="triggerAction(action)"
              >
                {{ t(actionLabels[action]) }}
              </button>
            </template>
            <button
              v-if="upperItems.length"
              type="button"
              class="btn btn-ghost btn-xs tabular-nums"
              :aria-expanded="expanded"
              :aria-controls="panelId"
              :aria-label="
                t(
                  expanded
                    ? 'account.security.notices.collapse'
                    : 'account.security.notices.expand',
                )
              "
              @click="expanded = !expanded"
            >
              <span>+{{ upperItems.length }}</span>
              <i
                class="ri-arrow-up-s-line text-sm transition-transform duration-200 motion-reduce:transition-none"
                :class="expanded && 'rotate-180'"
                aria-hidden="true"
              ></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { onClickOutside, onKeyStroke } from "@vueuse/core";
import { computed, ref, useId, watch } from "vue";
import { useRoute } from "vue-router";
import { useLocale } from "@/i18n";

const props = defineProps({
  groups: { type: Array, required: true },
  security: { type: Object, required: true },
  busy: Boolean,
});
const emit = defineEmits(["action"]);
const { t } = useLocale();
const route = useRoute();
const mobileRootRef = ref(null);
const expanded = ref(false);
const panelId = `security-notices-stack-${useId()}`;
const passkeySupported = browserSupportsWebAuthn();

const filterActions = (actions = []) =>
  passkeySupported ? actions : actions.filter((action) => action !== "passkey");

const visibleGroups = computed(() =>
  props.groups.map((group) => ({
    ...group,
    actions: filterActions(group.actions),
    messages: group.messages.map((message) => ({
      ...message,
      actions: filterActions(message.actions),
    })),
  })),
);

const flatItems = computed(() =>
  visibleGroups.value.flatMap((group) =>
    group.messages.map((message) => ({
      id: `${group.level}:${message.params?.provider || message.key}`,
      level: group.level,
      key: message.key,
      params: message.params,
      actions: message.actions,
    })),
  ),
);

const primaryItem = computed(() => flatItems.value[0]);
const upperItems = computed(() => flatItems.value.slice(1).reverse());

onClickOutside(mobileRootRef, () => {
  expanded.value = false;
});
onKeyStroke("Escape", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  expanded.value = false;
});

watch(
  () => upperItems.value.length,
  (count) => {
    if (!count) expanded.value = false;
  },
);
watch(
  () => route.fullPath,
  () => {
    expanded.value = false;
  },
);

const levelStyles = {
  error: {
    alert: "alert-error",
    icon: "ri-error-warning-line",
    button: "btn-error",
  },
  warning: {
    alert: "alert-warning",
    icon: "ri-alert-line",
    button: "btn-warning",
  },
  info: {
    alert: "alert-info",
    icon: "ri-shield-user-line",
    button: "btn-info",
  },
};

const actionLabels = computed(() => ({
  email:
    props.security.pendingEmail || props.security.pendingVerifyExpiresAt
      ? "account.security.enterCode"
      : props.security.email
        ? "account.security.verifyEmail"
        : "account.security.setEmail",
  password: "account.security.setPassword",
  passkey: "account.security.addPasskey",
}));

function triggerAction(action) {
  expanded.value = false;
  emit("action", action);
}

function translateMessage({ key, params }) {
  const messageKey = `account.security.notices.${key}`;
  return params
    ? t(messageKey, {
        provider: t(`account.security.providers.${params.provider}`),
      })
    : t(messageKey);
}
</script>
