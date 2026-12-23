<template>
  <div v-if="mode === 'all'" class="space-y-3">
    <a
      v-for="provider in availableProviders"
      :key="provider.id"
      :href="disabled ? undefined : providerHref(provider.id)"
      class="btn w-full"
      :class="{ 'btn-disabled': disabled }"
      :style="brandStyle(provider)"
      :aria-disabled="disabled || undefined"
      :tabindex="disabled ? -1 : undefined"
    >
      <i :class="provider.icon" class="text-lg" aria-hidden="true"></i>
      <span>{{
        t("authCenter.providers.continueWith", {
          provider: t(`authCenter.providers.${provider.id}`),
        })
      }}</span>
    </a>

    <div class="divider"></div>

    <button
      type="button"
      class="btn btn-ghost w-full"
      :disabled="disabled"
      @click="emit('back')"
    >
      <i class="ri-arrow-left-line text-base" aria-hidden="true"></i>
      <span>{{ backLabel || t("authCenter.providers.backToForm") }}</span>
    </button>
  </div>

  <div v-else-if="availableProviders.length" class="space-y-3">
    <div class="divider text-xs opacity-60">
      {{ t("authCenter.providers.divider") }}
    </div>

    <div class="space-y-3">
      <a
        v-for="provider in primaryProviders"
        :key="provider.id"
        :href="disabled ? undefined : providerHref(provider.id)"
        class="btn w-full"
        :class="{ 'btn-disabled': disabled }"
        :style="brandStyle(provider)"
        :aria-disabled="disabled || undefined"
        :tabindex="disabled ? -1 : undefined"
      >
        <i :class="provider.icon" class="text-lg" aria-hidden="true"></i>
        <span>{{
          t("authCenter.providers.continueWith", {
            provider: t(`authCenter.providers.${provider.id}`),
          })
        }}</span>
      </a>

      <button
        v-if="hasMoreProviders"
        type="button"
        class="btn w-full"
        :disabled="disabled"
        @click="emit('show-all')"
      >
        <i class="ri-apps-2-line text-base" aria-hidden="true"></i>
        <span>{{ t("authCenter.providers.moreProviders") }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { AUTH_PROVIDERS } from "../../../shared/auth-providers.js";
import { useLocale } from "@/i18n";
import { buildOAuthStartUrl } from "../api.js";

const props = defineProps({
  flow: { type: Object, required: true },
  providers: { type: Array, default: () => [] },
  disabled: Boolean,
  mode: {
    type: String,
    default: "compact",
    validator: (value) => value === "compact" || value === "all",
  },
  backLabel: { type: String, default: "" },
});

const emit = defineEmits(["show-all", "back"]);

const { t } = useLocale();

const availableProviders = computed(() => {
  const runtime = new Map(props.providers.map((item) => [item.id, item]));
  return AUTH_PROVIDERS.filter((item) => {
    const state = runtime.get(item.id);
    if (!state) return false;
    return Boolean(item.implemented && (state.configured ?? state.implemented));
  });
});

const hasMoreProviders = computed(() => availableProviders.value.length > 2);
const primaryProviders = computed(() =>
  hasMoreProviders.value
    ? availableProviders.value.slice(0, 1)
    : availableProviders.value,
);

function brandStyle(provider) {
  return {
    "--btn-color": provider.brandBg,
    "--btn-fg": provider.brandFg,
    "--btn-border": provider.brandBorder || provider.brandBg,
  };
}

function providerHref(providerId) {
  return buildOAuthStartUrl(providerId, {
    challenge: props.flow.challenge,
    returnTo: props.flow.returnTo,
    switchAccount: props.flow.switchAccount,
    reauthorize: props.flow.reauthorize,
  });
}
</script>
