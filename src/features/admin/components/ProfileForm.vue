<template>
  <div class="space-y-6">
    <div
      v-if="user.status === 'disabled'"
      role="status"
      class="alert alert-soft"
      :class="isTempDisabled ? 'alert-warning' : 'alert-error'"
    >
      <i
        :class="isTempDisabled ? 'ri-time-line' : 'ri-user-forbid-line'"
        class="shrink-0 self-start text-lg"
        aria-hidden="true"
      ></i>
      <div class="min-w-0 flex-1 space-y-1.5">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="font-semibold">{{
            t(isTempDisabled ? "admin.tempDisabled" : "admin.permDisabled")
          }}</span>
          <span
            v-if="isTempDisabled && remainingLabel"
            class="badge badge-soft badge-warning badge-xs font-mono"
          >
            {{
              t("auth.disabledNotice.remainingBadge", {
                duration: remainingLabel,
              })
            }}
          </span>
        </div>
        <p
          v-if="isTempDisabled"
          class="flex flex-wrap items-baseline gap-x-2 text-xs opacity-80 font-mono"
        >
          <span>{{ t("admin.disabledUntilLabel") }}</span>
          <time :datetime="new Date(user.disabledUntil).toISOString()">{{
            date(user.disabledUntil, {
              dateStyle: "medium",
              timeStyle: "short",
            })
          }}</time>
        </p>
        <p
          v-if="user.disabledAt"
          class="flex flex-wrap items-baseline gap-x-2 text-xs opacity-80 font-mono"
        >
          <span>{{ t("admin.disabledAtLabel") }}</span>
          <time :datetime="new Date(user.disabledAt).toISOString()">{{
            date(user.disabledAt, { dateStyle: "medium", timeStyle: "short" })
          }}</time>
        </p>
        <p
          v-if="user.disabledReason"
          class="whitespace-pre-line wrap-anywhere text-xs opacity-90 font-mono"
        >
          {{ user.disabledReason }}
        </p>
        <div v-if="user.manageable" class="pt-1">
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :disabled="busy"
            @click="emit('manage-disable')"
          >
            <i class="ri-settings-3-line text-sm" aria-hidden="true"></i>
            {{ t("admin.disableSettings") }}
          </button>
        </div>
      </div>
    </div>

    <template v-if="canEditUid && canModifyUid">
      <section class="space-y-3" :aria-label="t('admin.uid')">
        <hgroup class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">
            {{ t("admin.uid") }}
          </h3>
          <button
            v-if="user.uid == null || tier === 'reserved'"
            type="button"
            class="btn btn-outline btn-sm border-base-300"
            :disabled="busy"
            @click="emit('assign-uid', { mode: 'auto' })"
          >
            <i class="ri-magic-line text-sm" aria-hidden="true"></i>
            {{
              user.uid == null
                ? t("admin.assignAutoUid", {
                    uid: pool?.nextAutoUid ?? AUTO_UID_START,
                  })
                : t("admin.reclaimReservedUid", {
                    uid: pool?.nextAutoUid ?? AUTO_UID_START,
                  })
            }}
          </button>
        </hgroup>

        <form class="space-y-2.5" @submit.prevent="submitManualUid">
          <div class="join validator w-full">
            <input
              ref="uidInputEl"
              v-model.trim="uidInput"
              type="number"
              inputmode="numeric"
              :min="minAssignableUid"
              :max="MAX_MANUAL_UID"
              step="1"
              class="input validator join-item w-full font-mono tabular-nums"
              :placeholder="t('admin.uidInputPlaceholder')"
              :aria-label="t('admin.uid')"
              :disabled="busy"
              @input="syncUidValidity"
            />
            <button
              type="submit"
              class="btn btn-primary join-item"
              :disabled="
                busy ||
                !parsedManualUid ||
                parsedManualUid === user.uid ||
                Boolean(occupiedManualHolder)
              "
            >
              {{ t("admin.assignUid") }}
            </button>
          </div>
          <p class="validator-hint hidden">
            {{ uidHint }}
          </p>
        </form>

        <details
          class="collapse collapse-arrow border border-base-300 bg-base-200/35"
          @toggle="onPoolToggle"
        >
          <summary
            class="collapse-title flex items-center justify-between gap-2 text-sm font-medium"
          >
            <span>{{
              t("admin.reservedUidPool", {
                min: RESERVED_UID_MIN,
                max: RESERVED_UID_MAX,
              })
            }}</span>
            <span
              v-if="pool"
              class="badge badge-soft badge-sm font-mono tabular-nums"
            >
              {{ pool.availableCount }}/{{ pool.total }}
            </span>
          </summary>
          <div class="collapse-content">
            <div v-if="poolLoading && !pool" class="flex justify-center py-4">
              <span
                class="loading loading-spinner loading-sm"
                aria-hidden="true"
              ></span>
            </div>
            <div v-else class="grid grid-cols-7 gap-1.5 pt-1">
              <template v-for="slot in reservedSlots" :key="slot.uid">
                <Tooltip
                  v-if="slot.holder && !slot.isCurrent"
                  placement="top"
                  :text="slot.uid + ' · ' + slot.holder.displayName"
                >
                  <button
                    type="button"
                    class="btn btn-xs btn-disabled w-full font-mono tabular-nums"
                    disabled
                    :aria-label="slot.uid + ' · ' + slot.holder.displayName"
                  >
                    {{ slot.uid }}
                  </button>
                </Tooltip>
                <button
                  v-else
                  type="button"
                  class="btn btn-xs w-full font-mono tabular-nums"
                  :class="
                    slot.isCurrent
                      ? 'btn-primary'
                      : parsedManualUid === slot.uid
                        ? 'btn-info'
                        : 'btn-ghost border border-base-300 bg-base-100'
                  "
                  :disabled="busy"
                  @click="selectSlot(slot.uid)"
                >
                  {{ slot.uid }}
                </button>
              </template>
            </div>
          </div>
        </details>
      </section>

      <div class="divider"></div>
    </template>

    <template v-if="canEditProfile || publicProfileEntries.length">
      <section class="space-y-3" :aria-label="t('admin.userProfile')">
        <h3 class="text-sm font-semibold">{{ t("admin.userProfile") }}</h3>

        <form
          v-if="canEditProfile"
          :id="formId"
          class="space-y-3"
          @submit.prevent="submitProfile"
        >
          <fieldset :disabled="busy" class="space-y-3">
            <div class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.nickname") }}
                </legend>
                <input
                  v-model="draft.nickname"
                  type="text"
                  maxlength="40"
                  class="input w-full"
                  :placeholder="user.name || user.login"
                />
              </fieldset>

              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.username") }}
                </legend>
                <label class="input validator w-full">
                  <span class="label">
                    <i class="ri-at-line" aria-hidden="true"></i>
                  </span>
                  <input
                    ref="usernameInput"
                    v-model.trim="draft.username"
                    type="text"
                    maxlength="32"
                    :pattern="USERNAME_INPUT_PATTERN"
                    :placeholder="user.login"
                    autocomplete="off"
                    spellcheck="false"
                    @input="syncUsernameValidity"
                  />
                </label>
                <p class="validator-hint hidden">
                  {{ usernameHint }}
                </p>
              </fieldset>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset">
                <legend class="fieldset-legend">{{ t("admin.email") }}</legend>
                <input
                  v-model.trim="draft.email"
                  type="email"
                  maxlength="254"
                  placeholder="name@example.com"
                  class="input validator w-full"
                />
                <p class="validator-hint hidden">{{ t("admin.emailHint") }}</p>
              </fieldset>

              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.userLocale") }}
                </legend>
                <select v-model="draft.locale" class="select w-full">
                  <option value="">{{ t("admin.localeDefault") }}</option>
                  <option
                    v-for="item in LOCALES"
                    :key="item.code"
                    :value="item.code"
                  >
                    {{ item.name }}
                  </option>
                </select>
              </fieldset>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.location") }}
                </legend>
                <input
                  v-model="draft.location"
                  type="text"
                  maxlength="80"
                  :placeholder="t('admin.locationPlaceholder')"
                  class="input w-full"
                />
              </fieldset>

              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.website") }}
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
                    @input="
                      draft.website = applyHttpsPrefix($event.target.value)
                    "
                  />
                </label>
                <p class="validator-hint hidden">{{ t("admin.urlHint") }}</p>
              </fieldset>
            </div>

            <fieldset class="fieldset">
              <legend class="fieldset-legend">{{ t("admin.bio") }}</legend>
              <textarea
                v-model="draft.bio"
                rows="2"
                maxlength="300"
                :placeholder="t('admin.bioPlaceholder')"
                class="textarea w-full"
              ></textarea>
            </fieldset>

            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.adminNote") }}
              </legend>
              <textarea
                v-model="draft.adminNote"
                rows="2"
                maxlength="500"
                :placeholder="t('admin.adminNotePlaceholder')"
                class="textarea w-full"
              ></textarea>
            </fieldset>
          </fieldset>
        </form>

        <dl v-else class="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          <div
            v-for="entry in publicProfileEntries"
            :key="entry.key"
            :class="entry.fullWidth ? 'col-span-2' : ''"
          >
            <dt class="text-xs text-base-content/60">{{ entry.label }}</dt>
            <dd v-if="entry.href" class="mt-0.5 wrap-anywhere text-xs">
              <a
                :href="entry.href"
                target="_blank"
                rel="noopener noreferrer"
                class="link link-hover"
              >
                {{ entry.value }}
              </a>
            </dd>
            <dd v-else class="mt-0.5 wrap-anywhere" :class="entry.valueClass">
              {{ entry.value }}
            </dd>
          </div>
        </dl>
      </section>

      <div class="divider"></div>
    </template>

    <section class="space-y-2.5" :aria-label="t('admin.accountMeta')">
      <h3 class="text-sm font-semibold">{{ t("admin.accountMeta") }}</h3>
      <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <div>
          <dt class="text-base-content/60">{{ t("admin.registered") }}</dt>
          <dd class="mt-0.5 tabular-nums">{{ formatDate(user.createdAt) }}</dd>
        </div>
        <div>
          <dt class="text-base-content/60">{{ t("admin.lastLogin") }}</dt>
          <dd class="mt-0.5 tabular-nums">
            {{ user.lastLoginAt ? formatDate(user.lastLoginAt) : "—" }}
          </dd>
        </div>
        <div v-if="user.login">
          <dt class="text-base-content/60">GitHub</dt>
          <dd class="mt-0.5 font-mono wrap-anywhere">@{{ user.login }}</dd>
        </div>
        <div v-if="user.nickname && user.nickname !== user.name">
          <dt class="text-base-content/60">
            {{ t("admin.githubDisplayName") }}
          </dt>
          <dd class="mt-0.5 wrap-anywhere">{{ user.name }}</dd>
        </div>
      </dl>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useRemainingTime } from "@/core/composables/useRemainingTime";
import { LOCALES, useLocale } from "@/i18n";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  stripHttpsPrefix,
} from "@/core/utils/prefix-input";
import {
  AUTO_UID_START,
  MAX_MANUAL_UID,
  OWNER_UID,
  RESERVED_UID_MAX,
  RESERVED_UID_MIN,
  USERNAME_INPUT_PATTERN,
  isValidUid,
  normalizeUsername,
  uidTier,
} from "../../../../shared/users.js";

const props = defineProps({
  user: { type: Object, required: true },
  formId: { type: String, required: true },
  canEditUid: Boolean,
  canEditProfile: Boolean,
  pool: { type: Object, default: null },
  poolLoading: Boolean,
  busy: Boolean,
});
const emit = defineEmits([
  "assign-uid",
  "save-profile",
  "load-pool",
  "dirty-change",
  "manage-disable",
]);

const { t, locale, date } = useLocale();
const isTempDisabled = computed(
  () =>
    props.user.status === "disabled" &&
    typeof props.user.disabledUntil === "number" &&
    props.user.disabledUntil > 0,
);
const { label: remainingLabel } = useRemainingTime(
  computed(() => (isTempDisabled.value ? props.user.disabledUntil : null)),
);
const uidInput = ref("");
const uidInputEl = ref(null);
const usernameInput = ref(null);

const draft = reactive({
  nickname: "",
  username: "",
  email: "",
  bio: "",
  website: "",
  location: "",
  locale: "",
  adminNote: "",
});

const usernameIssue = computed(() => {
  const value = draft.username.trim();
  if (!value) return null;
  const check = normalizeUsername(value, {
    isOwner: props.user.role === "owner",
  });
  return check.ok ? null : check.reason;
});

const usernameHint = computed(() => {
  if (usernameIssue.value === "length") return t("admin.usernameLengthHint");
  if (usernameIssue.value === "unavailable")
    return t("admin.usernameUnavailableHint");
  return t("admin.usernameFormatHint");
});

function syncUsernameValidity() {
  usernameInput.value?.setCustomValidity(
    usernameIssue.value === "unavailable" ? usernameHint.value : "",
  );
}

const PROFILE_KEYS = [
  "nickname",
  "username",
  "email",
  "bio",
  "website",
  "location",
  "locale",
  "adminNote",
];

function syncProfileDraft(user) {
  draft.nickname = user.nickname || "";
  draft.username = user.username || "";
  draft.email = user.email || "";
  draft.bio = user.bio || "";
  draft.website = user.website || "";
  draft.location = user.location || "";
  draft.locale = user.locale || "";
  draft.adminNote = user.adminNote || "";
  usernameInput.value?.setCustomValidity("");
}

watch(
  () => [props.user.id, props.user.uid],
  () => {
    uidInput.value = props.user.uid != null ? String(props.user.uid) : "";
    uidInputEl.value?.setCustomValidity("");
  },
  { immediate: true },
);

watch(
  () => [
    props.user.id,
    props.user.nickname,
    props.user.username,
    props.user.email,
    props.user.bio,
    props.user.website,
    props.user.location,
    props.user.locale,
    props.user.adminNote,
  ],
  () => syncProfileDraft(props.user),
  { immediate: true },
);

const tier = computed(() => uidTier(props.user.uid));
const canModifyUid = computed(() => props.user.uid !== OWNER_UID);
const minAssignableUid = computed(() =>
  props.user.role === "owner" ? OWNER_UID : RESERVED_UID_MIN,
);

const parsedManualUid = computed(() => {
  if (!uidInput.value) return null;
  const num = Number(uidInput.value);
  return isValidUid(num) && num >= minAssignableUid.value ? num : null;
});

const occupiedByUid = computed(() => {
  const map = new Map();
  for (const item of props.pool?.occupied ?? []) map.set(item.uid, item);
  return map;
});

const occupiedManualHolder = computed(() => {
  if (!parsedManualUid.value || parsedManualUid.value === props.user.uid) {
    return null;
  }
  return occupiedByUid.value.get(parsedManualUid.value) ?? null;
});

const uidHint = computed(() => {
  const raw = String(uidInput.value ?? "").trim();
  if (!raw) {
    return t("admin.uidRangeHint", {
      min: minAssignableUid.value,
      max: MAX_MANUAL_UID,
    });
  }
  if (!/^-?\d+$/.test(raw)) return t("admin.invalidUid");
  const num = Number(raw);
  if (num === OWNER_UID && minAssignableUid.value > OWNER_UID) {
    return t("admin.uidReservedOwner");
  }
  if (occupiedManualHolder.value) {
    return t("admin.uidTakenBy", {
      uid: num,
      name:
        occupiedManualHolder.value.displayName ||
        occupiedManualHolder.value.login,
    });
  }
  return t("admin.uidRangeHint", {
    min: minAssignableUid.value,
    max: MAX_MANUAL_UID,
  });
});

function syncUidValidity() {
  uidInputEl.value?.setCustomValidity(
    occupiedManualHolder.value ? uidHint.value : "",
  );
}

const reservedSlots = computed(() => {
  const slots = [];
  for (let uid = RESERVED_UID_MIN; uid <= RESERVED_UID_MAX; uid++) {
    const holder = occupiedByUid.value.get(uid) ?? null;
    slots.push({ uid, holder, isCurrent: props.user.uid === uid });
  }
  return slots;
});

const publicProfileEntries = computed(() => {
  const entries = [];
  const u = props.user;
  if (u.nickname)
    entries.push({
      key: "nickname",
      label: t("admin.nickname"),
      value: u.nickname,
      valueClass: "font-medium",
    });
  if (u.username)
    entries.push({
      key: "username",
      label: t("admin.username"),
      value: "@" + u.username,
      valueClass: "font-mono text-xs",
    });
  if (u.email && u.emailPublic)
    entries.push({
      key: "email",
      label: t("admin.email"),
      value: u.email,
      valueClass: "font-mono text-xs",
    });
  if (u.location)
    entries.push({
      key: "location",
      label: t("admin.location"),
      value: u.location,
      valueClass: "text-xs",
    });
  if (u.website)
    entries.push({
      key: "website",
      label: t("admin.website"),
      value: u.website,
      href: u.website,
    });
  if (u.bio)
    entries.push({
      key: "bio",
      label: t("admin.bio"),
      value: u.bio,
      valueClass: "whitespace-pre-wrap text-xs",
      fullWidth: true,
    });
  return entries;
});

const dirty = computed(
  () =>
    props.canEditProfile &&
    PROFILE_KEYS.some(
      (key) => draft[key].trim() !== (props.user[key] || "").trim(),
    ),
);

watch(dirty, (value) => emit("dirty-change", value), { immediate: true });

function selectSlot(uid) {
  uidInput.value = String(uid);
}

function submitManualUid() {
  if (!parsedManualUid.value || parsedManualUid.value === props.user.uid)
    return;
  emit("assign-uid", { uid: parsedManualUid.value });
}

function onPoolToggle(event) {
  if (event.target.open && !props.pool) emit("load-pool");
}

function submitProfile() {
  if (!dirty.value) return;
  const payload = {};
  for (const key of PROFILE_KEYS) {
    const current = (props.user[key] || "").trim();
    const next = draft[key].trim();
    if (next !== current) payload[key] = draft[key];
  }
  emit("save-profile", payload);
}

function reset() {
  syncProfileDraft(props.user);
}

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

defineExpose({ reset });
</script>
