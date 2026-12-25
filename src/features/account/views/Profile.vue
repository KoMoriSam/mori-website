<template>
  <div class="space-y-4 sm:space-y-6">
    <section :aria-label="t('account.profile.title')">
      <div
        class="flex min-h-8 flex-wrap items-center justify-between gap-2 sm:min-h-9"
      >
        <h2
          class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
        >
          {{ t("account.profile.title") }}
        </h2>
        <span
          class="badge badge-soft badge-sm tabular-nums"
          :class="profileComplete ? 'badge-success' : 'badge-primary'"
        >
          {{
            t("account.profile.completeness", { percent: profileCompleteness })
          }}
        </span>
      </div>

      <form
        class="mt-2.5 space-y-2.5 sm:mt-4 sm:space-y-4"
        @submit.prevent="submit"
      >
        <div class="grid items-start gap-2.5 sm:grid-cols-2 sm:gap-4">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.nickname") }}
            </legend>
            <input
              v-model="draft.nickname"
              type="text"
              maxlength="40"
              class="input w-full"
              :placeholder="user.username || user.name || user.login"
              :disabled="formDisabled"
            />
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.username") }}
            </legend>
            <label
              class="input w-full"
              :class="usernameLocked ? 'input-disabled' : 'validator'"
            >
              <span class="label">
                <i class="ri-at-line" aria-hidden="true"></i>
              </span>
              <input
                ref="usernameInput"
                v-model.trim="draft.username"
                type="text"
                :required="Boolean(user.username)"
                minlength="3"
                maxlength="32"
                :pattern="USERNAME_INPUT_PATTERN"
                :placeholder="user.login"
                autocomplete="off"
                spellcheck="false"
                :disabled="formDisabled || usernameLocked"
                @input="syncUsernameValidity"
              />
            </label>
            <p v-if="!usernameLocked" class="validator-hint hidden">
              {{ usernameHint }}
            </p>
            <p v-if="usernameLocked" class="label whitespace-normal">
              <i class="ri-time-line shrink-0" aria-hidden="true"></i>
              <span>{{
                t("account.profile.usernameCooldownUntil", {
                  date: formatDateTime(user.usernameNextChangeAt),
                })
              }}</span>
            </p>
            <p
              v-else-if="user.role !== 'owner'"
              class="label label-hint whitespace-normal"
            >
              {{
                t("account.profile.usernameCooldownHint", {
                  days: cooldownDays,
                })
              }}
            </p>
          </fieldset>
        </div>

        <div class="grid items-start gap-2.5 sm:grid-cols-2 sm:gap-4">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.location") }}
            </legend>
            <input
              v-model="draft.location"
              type="text"
              maxlength="80"
              :placeholder="t('account.profile.locationPlaceholder')"
              class="input w-full"
              :disabled="formDisabled"
            />
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.website") }}
            </legend>
            <label class="input validator w-full">
              <span class="label font-mono">https://</span>
              <input
                :value="stripHttpsPrefix(draft.website)"
                type="text"
                inputmode="url"
                maxlength="200"
                :pattern="HTTPS_HOST_PATTERN"
                placeholder="example.com"
                :disabled="formDisabled"
                @input="draft.website = applyHttpsPrefix($event.target.value)"
              />
            </label>
            <p class="validator-hint hidden">
              {{ t("account.profile.urlHint") }}
            </p>
          </fieldset>
        </div>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("account.profile.bio") }}
          </legend>
          <textarea
            v-model="draft.bio"
            rows="2"
            maxlength="300"
            :placeholder="t('account.profile.bioPlaceholder')"
            class="textarea w-full"
            :disabled="formDisabled"
          ></textarea>
        </fieldset>

        <fieldset class="fieldset">
          <legend
            class="fieldset-legend flex w-full items-center justify-between gap-2"
          >
            <span>{{ t("account.profile.socialLinks") }}</span>
            <button
              v-if="draft.links.length < MAX_SOCIAL_LINKS"
              type="button"
              class="btn btn-ghost btn-xs font-normal"
              :disabled="formDisabled"
              @click="addLink"
            >
              <i class="ri-add-line text-sm" aria-hidden="true"></i>
              {{ t("account.profile.addSocialLink") }}
            </button>
          </legend>
          <div v-if="draft.links.length" class="space-y-2">
            <div
              v-for="(_, index) in draft.links"
              :key="index"
              class="flex items-start gap-1.5 sm:gap-2"
            >
              <div class="min-w-0 flex-1">
                <label class="input validator w-full">
                  <span class="label font-mono">https://</span>
                  <input
                    :value="stripHttpsPrefix(draft.links[index])"
                    type="text"
                    inputmode="url"
                    maxlength="200"
                    :pattern="HTTPS_HOST_PATTERN"
                    placeholder="github.com/..."
                    :disabled="formDisabled"
                    @input="
                      draft.links[index] = applyHttpsPrefix($event.target.value)
                    "
                  />
                  <i
                    v-if="draft.links[index]"
                    :class="resolveSocialLinkIcon(draft.links[index])"
                    class="shrink-0 text-base opacity-55"
                    aria-hidden="true"
                  ></i>
                </label>
                <p class="validator-hint hidden">
                  {{ t("account.profile.urlHint") }}
                </p>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-square btn-sm mt-1 shrink-0"
                :disabled="formDisabled"
                :aria-label="t('account.profile.removeSocialLink')"
                @click="removeLink(index)"
              >
                <i class="ri-close-line text-base" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </fieldset>

        <ul class="list rounded-box border border-base-300 bg-base-100">
          <li class="list-row items-center">
            <div class="list-col-grow min-w-0">
              <div class="text-sm font-medium">
                {{ t("account.profile.email") }}
              </div>
              <div
                class="mt-0.5 truncate text-xs opacity-65"
                :class="{ 'font-mono': Boolean(user.email) }"
              >
                {{ user.email || t("account.security.emailUnset") }}
              </div>
            </div>
            <RouterLink
              :to="
                user.email
                  ? { name: 'security' }
                  : { name: 'security', query: { verifyEmail: '1' } }
              "
              class="btn btn-ghost btn-sm shrink-0"
            >
              {{
                t(
                  user.email
                    ? "account.profile.manageEmailInSecurity"
                    : "account.security.setEmail",
                )
              }}
            </RouterLink>
          </li>
          <li v-if="user.email" class="list-row items-center">
            <div class="list-col-grow min-w-0 text-sm font-medium">
              {{ t("account.profile.emailPublic") }}
            </div>
            <input
              v-model="draft.emailPublic"
              type="checkbox"
              class="toggle toggle-primary shrink-0"
              :disabled="formDisabled"
              :aria-label="t('account.profile.emailPublic')"
            />
          </li>
        </ul>

        <div class="flex flex-wrap items-center gap-2 pt-1 sm:pt-2">
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="formDisabled || !dirty"
          >
            <span
              v-if="savingProfile"
              class="loading loading-spinner loading-sm"
              aria-hidden="true"
            ></span>
            {{ t("account.save") }}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            :disabled="formDisabled || !dirty"
            @click="resetDraft"
          >
            {{ t("account.reset") }}
          </button>
        </div>
      </form>
    </section>

    <div class="divider my-1 sm:my-4"></div>

    <OverviewStats
      :user="user"
      :security="security"
      :security-notice-level="securityNoticeLevel"
      :passkeys="passkeys"
      :identities="identities"
    />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import OverviewStats from "@/features/account/components/OverviewStats.vue";
import { useLocale } from "@/i18n";
import { resolveSocialLinkIcon } from "@/features/account/utils/social-links";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  stripHttpsPrefix,
} from "@/core/utils/prefix-input";
import {
  MAX_SOCIAL_LINKS,
  USERNAME_COOLDOWN_DAYS,
  USERNAME_INPUT_PATTERN,
  normalizeUsername,
} from "../../../../shared/users.js";

const PROFILE_FIELDS = ["nickname", "username", "location", "website", "bio"];

const props = defineProps({
  user: { type: Object, required: true },
  security: { type: Object, default: null },
  securityNoticeLevel: String,
  passkeys: { type: Array, default: () => [] },
  identities: { type: Array, default: () => [] },
  limits: { type: Object, default: null },
  savingProfile: Boolean,
  restricted: Boolean,
});
const emit = defineEmits(["save-profile"]);

const { t, locale } = useLocale();
const formDisabled = computed(() => props.savingProfile || props.restricted);

const usernameInput = ref(null);

const usernameIssue = computed(() => {
  const value = draft.username.trim();
  if (!value) return props.user.username ? "length" : null;
  const check = normalizeUsername(value, {
    isOwner: props.user.role === "owner",
  });
  return check.ok ? null : check.reason;
});

const usernameHint = computed(() => {
  if (usernameIssue.value === "length") {
    return t("account.profile.usernameLengthHint");
  }
  if (usernameIssue.value === "unavailable") {
    return t("account.profile.usernameUnavailableHint");
  }
  return t("account.profile.usernameFormatHint");
});

function syncUsernameValidity() {
  usernameInput.value?.setCustomValidity(
    usernameIssue.value === "unavailable" ? usernameHint.value : "",
  );
}

const draft = reactive({
  nickname: "",
  username: "",
  email: "",
  emailPublic: false,
  location: "",
  website: "",
  bio: "",
  links: [],
});

const storedLinks = computed(() =>
  (props.user.profileMeta?.links || []).map((item) => item.url),
);

const storedEmailPublic = computed(
  () =>
    props.user.emailPublic === true ||
    props.user.profileMeta?.emailPublic === true,
);

function syncDraft(user) {
  draft.nickname = user.nickname || "";
  draft.username = user.username || "";
  draft.email = user.email || "";
  draft.emailPublic =
    user.emailPublic === true || user.profileMeta?.emailPublic === true;
  draft.location = user.location || "";
  draft.website = user.website || "";
  draft.bio = user.bio || "";
  draft.links = (user.profileMeta?.links || []).map((item) => item.url);
  usernameInput.value?.setCustomValidity("");
}

watch(
  () => [
    props.user.id,
    props.user.nickname,
    props.user.username,
    props.user.email,
    props.user.emailPublic,
    props.user.profileMeta?.emailPublic,
    props.user.location,
    props.user.website,
    props.user.bio,
    JSON.stringify(props.user.profileMeta?.links || []),
  ],
  () => syncDraft(props.user),
  { immediate: true },
);

const cooldownDays = computed(
  () => props.limits?.usernameCooldownDays ?? USERNAME_COOLDOWN_DAYS,
);
const usernameLocked = computed(
  () => props.user.role !== "owner" && Boolean(props.user.usernameNextChangeAt),
);

const normalizedDraftLinks = computed(() =>
  draft.links.map((item) => item.trim()).filter(Boolean),
);

const profileStats = computed(() => {
  const checks = [
    Boolean(props.user.avatarUrl),
    Boolean(draft.nickname.trim()),
    Boolean(draft.username.trim()),
    Boolean(props.user.email),
    Boolean(draft.location.trim()),
    Boolean(draft.website.trim()),
    Boolean(draft.bio.trim()),
    normalizedDraftLinks.value.length > 0,
  ];

  const passed = checks.filter(Boolean).length;
  const total = checks.length;
  const percent = Math.round((passed / total) * 100);
  return { passed, total, percent };
});

const profileComplete = computed(() => profileStats.value.percent === 100);
const profileCompleteness = computed(
  () =>
    `${profileStats.value.percent}% (${profileStats.value.passed}/${profileStats.value.total})`,
);

const linksDirty = computed(() => {
  const next = normalizedDraftLinks.value;
  const prev = storedLinks.value;
  return (
    next.length !== prev.length || next.some((url, idx) => url !== prev[idx])
  );
});

const emailPublicDirty = computed(
  () => draft.emailPublic !== storedEmailPublic.value,
);

const dirty = computed(
  () =>
    linksDirty.value ||
    emailPublicDirty.value ||
    PROFILE_FIELDS.some((key) => {
      if (key === "username" && usernameLocked.value) return false;
      return draft[key].trim() !== (props.user[key] || "").trim();
    }),
);

function addLink() {
  if (draft.links.length < MAX_SOCIAL_LINKS) {
    draft.links.push("");
  }
}

function removeLink(index) {
  draft.links.splice(index, 1);
}

function resetDraft() {
  syncDraft(props.user);
}

function submit() {
  if (props.restricted || !dirty.value) return;
  const payload = {};
  for (const key of PROFILE_FIELDS) {
    if (key === "username" && usernameLocked.value) continue;
    if (draft[key].trim() !== (props.user[key] || "").trim()) {
      payload[key] = draft[key];
    }
  }
  if (linksDirty.value || emailPublicDirty.value) {
    payload.profileMeta = {
      ...(linksDirty.value && {
        links: normalizedDraftLinks.value.map((url) => ({ url })),
      }),
      ...(emailPublicDirty.value && { emailPublic: draft.emailPublic }),
    };
  }
  if (Object.keys(payload).length) {
    emit("save-profile", payload);
  }
}

const formatDateTime = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
</script>
