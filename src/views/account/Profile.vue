<template>
  <div class="space-y-6">
    <section :aria-label="t('account.profile.title')">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">{{ t("account.profile.title") }}</h2>
        <button
          v-if="oauth?.connected"
          type="button"
          class="btn btn-sm"
          :disabled="syncingGithubProfile || savingProfile"
          @click="importFromGithub"
        >
          <span
            v-if="syncingGithubProfile"
            class="loading loading-spinner loading-xs"
            aria-hidden="true"
          ></span>
          <i v-else class="ri-github-line text-base" aria-hidden="true"></i>
          {{ t("account.profile.importGithub") }}
        </button>
      </div>

      <div class="mt-4 flex flex-col-reverse gap-8 md:flex-row md:items-start">
        <form class="min-w-0 flex-1 space-y-4" @submit.prevent="submit">
          <div class="grid items-start gap-4 sm:grid-cols-2">
            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("account.profile.nickname") }}
              </legend>
              <input
                v-model="draft.nickname"
                type="text"
                maxlength="40"
                class="input w-full"
                :placeholder="user.name || user.login"
                :disabled="savingProfile"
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
                <span class="label font-mono">@</span>
                <input
                  ref="usernameInput"
                  v-model.trim="draft.username"
                  type="text"
                  maxlength="32"
                  :pattern="USERNAME_INPUT_PATTERN"
                  :placeholder="user.login"
                  autocomplete="off"
                  spellcheck="false"
                  :disabled="savingProfile || usernameLocked"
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
              <p v-else class="label label-hint whitespace-normal">
                {{
                  t("account.profile.usernameCooldownHint", {
                    days: cooldownDays,
                  })
                }}
              </p>
            </fieldset>
          </div>

          <div class="grid items-start gap-4 sm:grid-cols-2">
            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("account.profile.email") }}
              </legend>
              <input
                v-model.trim="draft.email"
                type="email"
                maxlength="254"
                placeholder="name@example.com"
                class="input validator w-full"
                :disabled="savingProfile"
              />
              <p class="validator-hint hidden">
                {{ t("account.profile.emailHint") }}
              </p>
            </fieldset>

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
                :disabled="savingProfile"
              />
            </fieldset>
          </div>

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
                :disabled="savingProfile"
                @input="draft.website = applyHttpsPrefix($event.target.value)"
              />
            </label>
            <p class="validator-hint hidden">
              {{ t("account.profile.urlHint") }}
            </p>
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.bio") }}
            </legend>
            <textarea
              v-model="draft.bio"
              rows="3"
              maxlength="300"
              :placeholder="t('account.profile.bioPlaceholder')"
              class="textarea w-full"
              :disabled="savingProfile"
            ></textarea>
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.profile.socialLinks") }}
            </legend>
            <div class="space-y-2">
              <div
                v-for="(_, index) in draft.links"
                :key="index"
                class="flex items-start gap-2"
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
                      :disabled="savingProfile"
                      @input="
                        draft.links[index] = applyHttpsPrefix(
                          $event.target.value,
                        )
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
                  :disabled="savingProfile"
                  :aria-label="t('account.profile.removeSocialLink')"
                  @click="removeLink(index)"
                >
                  <i class="ri-close-line text-base" aria-hidden="true"></i>
                </button>
              </div>
              <button
                v-if="draft.links.length < MAX_SOCIAL_LINKS"
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="savingProfile"
                @click="addLink"
              >
                <i class="ri-add-line text-base" aria-hidden="true"></i>
                {{ t("account.profile.addSocialLink") }}
              </button>
            </div>
          </fieldset>

          <div class="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="savingProfile || !dirty"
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
              :disabled="savingProfile || !dirty"
              @click="resetDraft"
            >
              {{ t("account.reset") }}
            </button>
          </div>
        </form>

        <fieldset class="fieldset shrink-0 md:w-48">
          <legend class="fieldset-legend">
            {{ t("account.avatar.title") }}
          </legend>
          <input
            ref="fileInput"
            type="file"
            accept="image/webp,image/jpeg,image/png,.webp,.jpg,.jpeg,.png"
            class="hidden"
            @change="onFileChange"
          />
          <div
            class="relative w-fit rounded-full transition-shadow"
            :class="
              dragActive
                ? 'ring-2 ring-primary ring-offset-2 ring-offset-base-100'
                : ''
            "
            @dragenter.prevent="dragActive = true"
            @dragover.prevent="dragActive = true"
            @dragleave.self="dragActive = false"
            @drop.prevent="onDrop"
          >
            <Avatar
              :src="user.avatarUrl"
              :name="user.displayName"
              size-class="size-36 sm:size-40"
              text-class="text-5xl"
            />
            <ActionMenu
              :label="t('account.avatar.edit')"
              :groups="avatarMenuGroups"
              :disabled="savingAvatar"
              placement="bottom"
              align="start"
              trigger-class="btn btn-sm absolute bottom-1 left-0 shadow-sm"
              panel-class="min-w-44"
              @select="onAvatarMenuSelect"
            >
              <template #trigger>
                <span
                  v-if="savingAvatar"
                  class="loading loading-spinner loading-xs"
                  aria-hidden="true"
                ></span>
                <i v-else class="ri-pencil-line text-sm" aria-hidden="true"></i>
                {{ t("account.avatar.edit") }}
              </template>
            </ActionMenu>
          </div>
        </fieldset>
      </div>
    </section>

    <div class="divider"></div>

    <section class="space-y-3" :aria-label="t('account.profile.metaTitle')">
      <h2 class="text-lg font-semibold">
        {{ t("account.profile.metaTitle") }}
      </h2>
      <div
        class="stats stats-vertical sm:stats-horizontal border border-base-300 bg-base-100 w-full"
      >
        <div v-if="showDistinctGithub" class="stat min-w-0">
          <div class="stat-title">GitHub</div>
          <div class="stat-value font-mono text-base font-medium wrap-anywhere">
            @{{ user.login }}
          </div>
        </div>
        <div class="stat min-w-0">
          <div class="stat-title">{{ t("account.profile.registered") }}</div>
          <div class="stat-value text-base font-medium tabular-nums">
            {{ formatDate(user.createdAt) }}
          </div>
        </div>
        <div class="stat min-w-0">
          <div class="stat-title">{{ t("account.profile.lastLogin") }}</div>
          <div class="stat-value text-base font-medium tabular-nums">
            {{ user.lastLoginAt ? formatDate(user.lastLoginAt) : "—" }}
          </div>
        </div>
      </div>
    </section>

    <AvatarCropModal
      :visible="cropOpen"
      :file="pendingFile"
      :saving="savingAvatar"
      @close="closeCrop"
      @reselect="openFilePicker"
      @save="handleCropSave"
    />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import Avatar from "@/components/auth/Avatar.vue";
import ActionMenu from "@/components/display/menu/ActionMenu.vue";
import { useToast } from "@/composables/useToast";
import { useLocale } from "@/i18n";
import { resolveSocialLinkIcon } from "@/utils/account/social-links";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  stripHttpsPrefix,
} from "@/utils/prefix-input";
import {
  MAX_SOCIAL_LINKS,
  USERNAME_COOLDOWN_DAYS,
  USERNAME_INPUT_PATTERN,
  normalizeUsername,
} from "../../../shared/users.js";
import AvatarCropModal from "@/components/account/AvatarCropModal.vue";

const ALLOWED_FILE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const PROFILE_FIELDS = [
  "nickname",
  "username",
  "email",
  "location",
  "website",
  "bio",
];

const props = defineProps({
  user: { type: Object, required: true },
  oauth: { type: Object, default: null },
  limits: { type: Object, default: null },
  savingProfile: Boolean,
  savingAvatar: Boolean,
  syncingGithubProfile: Boolean,
  requestGithubProfile: { type: Function, default: null },
});
const emit = defineEmits([
  "save-profile",
  "upload-avatar",
  "reset-avatar",
  "sync-github-avatar",
]);

const { t, locale } = useLocale();
const toast = useToast({ soft: true });

const fileInput = ref(null);
const usernameInput = ref(null);
const dragActive = ref(false);
const cropOpen = ref(false);
const pendingFile = ref(null);

const usernameIssue = computed(() => {
  const value = draft.username.trim();
  if (!value) return null;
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

const avatarMenuGroups = computed(() => {
  const groups = [
    {
      items: [
        {
          id: "upload",
          label: t("account.avatar.upload"),
          icon: "ri-upload-2-line",
        },
        {
          id: "sync-github",
          label: t("account.avatar.syncGithub"),
          icon: "ri-github-line",
        },
      ],
    },
  ];
  if (props.user.avatarSource === "custom") {
    groups.push({
      items: [
        {
          id: "remove-custom",
          label: t("account.avatar.removeCustom"),
          icon: "ri-delete-bin-line",
          destructive: true,
        },
      ],
    });
  }
  return groups;
});

const draft = reactive({
  nickname: "",
  username: "",
  email: "",
  location: "",
  website: "",
  bio: "",
  links: [],
});

const storedLinks = computed(() =>
  (props.user.profileMeta?.links || []).map((item) => item.url),
);

function syncDraft(user) {
  draft.nickname = user.nickname || "";
  draft.username = user.username || "";
  draft.email = user.email || "";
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
const usernameLocked = computed(() => Boolean(props.user.usernameNextChangeAt));
const showDistinctGithub = computed(() =>
  Boolean(
    props.user.login &&
    props.user.username &&
    props.user.username.toLowerCase() !== props.user.login.toLowerCase(),
  ),
);

const normalizedDraftLinks = computed(() =>
  draft.links.map((item) => item.trim()).filter(Boolean),
);

const linksDirty = computed(() => {
  const next = normalizedDraftLinks.value;
  const prev = storedLinks.value;
  return (
    next.length !== prev.length || next.some((url, idx) => url !== prev[idx])
  );
});

const dirty = computed(
  () =>
    linksDirty.value ||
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

async function importFromGithub() {
  if (!props.requestGithubProfile) return;
  const result = await props.requestGithubProfile();
  if (!result?.ok || !result.profile) return;
  let imported = 0;
  for (const key of ["nickname", "bio", "website", "location"]) {
    const incoming = result.profile[key];
    if (incoming && incoming !== draft[key]) {
      draft[key] = incoming;
      imported++;
    }
  }
  toast.success(
    t(
      imported > 0
        ? "account.profile.githubImported"
        : "account.profile.githubUpToDate",
    ),
  );
}

function submit() {
  if (!dirty.value) return;
  const payload = {};
  for (const key of PROFILE_FIELDS) {
    if (key === "username" && usernameLocked.value) continue;
    if (draft[key].trim() !== (props.user[key] || "").trim()) {
      payload[key] = draft[key];
    }
  }
  if (linksDirty.value) {
    payload.profileMeta = {
      links: normalizedDraftLinks.value.map((url) => ({ url })),
    };
  }
  if (Object.keys(payload).length) {
    emit("save-profile", payload);
  }
}

function openFilePicker() {
  fileInput.value?.click();
}

function onAvatarMenuSelect(id) {
  if (id === "upload") openFilePicker();
  else if (id === "sync-github") emit("sync-github-avatar");
  else if (id === "remove-custom") emit("reset-avatar");
}

function acceptFile(file) {
  if (!file) return;
  const ext = file.name.split(".").at(-1)?.toLowerCase();
  const validExt = ["webp", "jpg", "jpeg", "png"].includes(ext);
  if (
    (file.type && !ALLOWED_FILE_TYPES.has(file.type)) ||
    (!file.type && !validExt)
  ) {
    toast.error(t("account.errors.mediaUnsupportedType"), { duration: 4000 });
    return;
  }
  if (file.size > MAX_SOURCE_BYTES) {
    toast.error(t("account.errors.mediaTooLarge"), { duration: 4000 });
    return;
  }
  pendingFile.value = file;
  cropOpen.value = true;
}

function onFileChange(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  acceptFile(file);
}

function onDrop(event) {
  dragActive.value = false;
  if (props.savingAvatar) return;
  acceptFile(event.dataTransfer?.files?.[0]);
}

function closeCrop() {
  cropOpen.value = false;
  pendingFile.value = null;
}

function handleCropSave({ blob, name }) {
  emit("upload-avatar", {
    blob,
    name,
    done: () => closeCrop(),
  });
}

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: "medium" }).format(
    new Date(value),
  );
const formatDateTime = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
</script>
