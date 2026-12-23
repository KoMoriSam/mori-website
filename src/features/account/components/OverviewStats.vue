<template>
  <section
    class="space-y-2 sm:space-y-3"
    :aria-label="t('account.profile.metaTitle')"
  >
    <h2
      class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
    >
      {{ t("account.profile.metaTitle") }}
    </h2>
    <div
      class="stats stats-vertical sm:stats-horizontal border border-base-300 bg-base-100 w-full"
    >
      <div class="stat min-w-0">
        <div v-if="user.githubLinked" class="stat-figure">
          <Avatar
            :src="commentAvatarUrl"
            :name="commentDisplayName"
            size-class="size-9 sm:size-10"
            text-class="text-base sm:text-lg"
          />
        </div>
        <div
          v-else
          class="stat-figure text-xl text-base-content/35 sm:text-2xl"
        >
          <i class="ri-github-fill" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("account.profile.commentIdentity") }}</div>
        <template v-if="user.githubLinked">
          <div class="stat-value truncate text-base font-semibold">
            {{ commentDisplayName }}
          </div>
          <div class="stat-desc flex items-center gap-1 font-mono">
            <i class="ri-github-fill shrink-0" aria-hidden="true"></i>
            <span class="truncate">@{{ user.login }}</span>
          </div>
        </template>
        <template v-else>
          <div class="stat-value text-base font-medium text-base-content/60">
            {{ t("account.profile.commentUnlinked") }}
          </div>
          <div class="stat-desc">
            <RouterLink
              :to="{ name: 'security' }"
              class="link link-primary link-hover"
            >
              {{ t("account.profile.linkGithubInSecurity") }}
            </RouterLink>
          </div>
        </template>
      </div>

      <div class="stat min-w-0">
        <div class="stat-figure text-xl text-base-content/45 sm:text-2xl">
          <i :class="roleIcon" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("account.profile.roleTitle") }}</div>
        <div class="stat-value truncate text-base font-semibold">
          {{ t(`auth.roles.${user.role || "user"}`) }}
        </div>
        <div class="stat-desc truncate">
          {{ roleAccessSummary }}
        </div>
      </div>

      <div class="stat min-w-0">
        <div class="stat-figure text-xl sm:text-2xl" :class="noticeColor">
          <i
            :class="
              securityNoticeLevel
                ? 'ri-shield-keyhole-line'
                : 'ri-shield-check-line'
            "
            aria-hidden="true"
          ></i>
        </div>
        <div class="stat-title">{{ t("account.profile.signInMethods") }}</div>
        <div class="stat-value text-base font-semibold tabular-nums">
          {{
            t(
              "account.profile.authMethodsCount",
              { count: authMethodCount },
              authMethodCount,
            )
          }}
        </div>
        <div class="stat-desc truncate">
          <RouterLink :to="{ name: 'security' }" class="link link-hover">
            {{ authMethodsSummary }}
          </RouterLink>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  user: { type: Object, required: true },
  security: { type: Object, default: null },
  securityNoticeLevel: String,
  passkeys: { type: Array, default: () => [] },
  identities: { type: Array, default: () => [] },
});

const { t } = useLocale();
const colors = {
  info: "text-info",
  warning: "text-warning",
  error: "text-error",
};
const noticeColor = computed(
  () => colors[props.securityNoticeLevel] || "text-success",
);

const commentDisplayName = computed(
  () =>
    (props.user.nickname || "").trim() ||
    (props.user.username || "").trim() ||
    props.user.login ||
    "",
);
const commentAvatarUrl = computed(
  () => props.user.avatarUrl || props.user.githubAvatarUrl || "",
);
const roleIcon = computed(() => {
  if (props.user.role === "owner" || props.user.role === "admin") {
    return "ri-shield-star-line";
  }
  return props.user.permissions?.canReadNovel
    ? "ri-book-open-line"
    : "ri-user-line";
});
const roleAccessSummary = computed(() => {
  if (props.user.permissions?.canManageSite) {
    return t("account.profile.accessAdmin");
  }
  return props.user.permissions?.canReadNovel
    ? t("account.profile.accessNovelEnabled")
    : t("account.profile.accessNovelDisabled");
});
const linkedIdentities = computed(() =>
  props.identities.filter((item) => item.linked),
);
const authMethodCount = computed(() => {
  if (typeof props.security?.authMethodCount === "number") {
    return props.security.authMethodCount;
  }
  return (
    (props.security?.hasPassword ? 1 : 0) +
    props.passkeys.length +
    linkedIdentities.value.length
  );
});
const authMethodsSummary = computed(() => {
  const parts = [];
  if (props.security?.hasPassword) {
    parts.push(t("account.profile.authMethodPassword"));
  }
  if (props.passkeys.length) {
    parts.push(
      t(
        "account.profile.authMethodPasskeys",
        { count: props.passkeys.length },
        props.passkeys.length,
      ),
    );
  }
  if (linkedIdentities.value.length === 1) {
    parts.push(
      t(`account.security.providers.${linkedIdentities.value[0].provider}`),
    );
  } else if (linkedIdentities.value.length > 1) {
    parts.push(
      t(
        "account.profile.authMethodThirdParty",
        { count: linkedIdentities.value.length },
        linkedIdentities.value.length,
      ),
    );
  }
  return parts.length ? parts.join(" · ") : t("account.profile.manageSecurity");
});
</script>
