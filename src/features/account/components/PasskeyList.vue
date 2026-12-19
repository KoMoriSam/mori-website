<template>
  <section
    id="security-passkeys"
    class="space-y-2 sm:space-y-3"
    :aria-label="t('account.security.passkeysTitle')"
  >
    <div
      class="flex min-h-8 flex-wrap items-center justify-between gap-2 sm:min-h-9"
    >
      <h2
        class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
      >
        {{ t("account.security.passkeysTitle") }}
      </h2>
      <button
        v-if="supported"
        type="button"
        class="btn btn-sm"
        :class="passkeys.length ? 'btn-outline border-base-300' : 'btn-primary'"
        :disabled="busy || disabled"
        @click="onRegister"
      >
        <span
          v-if="busy"
          class="loading loading-spinner loading-xs"
          aria-hidden="true"
        ></span>
        <i v-else class="ri-key-2-line text-base" aria-hidden="true"></i>
        {{ t("account.security.addPasskey") }}
      </button>
    </div>

    <div
      v-if="!supported"
      class="rounded-box border border-base-300 bg-base-100 p-3 text-sm opacity-70 sm:p-4"
    >
      {{ t("account.security.passkeyUnsupported") }}
    </div>

    <div
      v-else-if="!passkeys.length"
      class="rounded-box border border-base-300 bg-base-100 p-3 text-sm opacity-70 sm:p-4"
    >
      {{ t("account.security.passkeysEmpty") }}
    </div>

    <ul v-else class="list rounded-box border border-base-300 bg-base-100">
      <li
        v-for="item in passkeys"
        :key="item.id"
        class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center"
      >
        <div class="flex min-w-44 flex-1 items-center gap-2.5 sm:contents">
          <i
            class="ri-key-2-line shrink-0 text-xl opacity-75"
            aria-hidden="true"
          ></i>
          <div class="list-col-grow min-w-0">
            <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span class="truncate text-sm font-semibold">{{
                item.name
              }}</span>
              <span
                v-if="item.backedUp"
                class="badge badge-soft badge-info badge-xs"
              >
                {{ t("account.security.passkeySynced") }}
              </span>
            </div>
            <div class="mt-0.5 text-xs tabular-nums opacity-65">
              <span class="md:hidden">
                {{
                  t("account.security.passkeyAddedAt", {
                    date: formatDate(item.createdAt, "short"),
                  })
                }}<template v-if="item.lastUsedAt">
                  ·
                  {{
                    t("account.security.passkeyLastUsed", {
                      date: formatDate(item.lastUsedAt, "short"),
                    })
                  }}</template
                >
              </span>
              <span class="hidden md:inline">
                {{
                  t("account.security.passkeyAddedAt", {
                    date: formatDate(item.createdAt, "medium"),
                  })
                }}<template v-if="item.lastUsedAt">
                  ·
                  {{
                    t("account.security.passkeyLastUsed", {
                      date: formatDate(item.lastUsedAt, "medium"),
                    })
                  }}</template
                >
              </span>
            </div>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1 sm:gap-1.5 max-sm:ms-auto">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy || disabled"
            @click="openRename(item)"
          >
            {{ t("account.security.renamePasskey") }}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm text-error"
            :disabled="busy || disabled || authMethodCount <= 1"
            :title="
              authMethodCount <= 1
                ? t('account.security.lastAuthMethodHint')
                : undefined
            "
            @click="deletingItem = item"
          >
            {{ t("account.security.deletePasskey") }}
          </button>
        </div>
      </li>
    </ul>

    <Modal
      :visible="Boolean(renamingItem)"
      :title="t('account.security.renamePasskey')"
      button-mode="close"
      panel-class="max-w-sm"
      @close="renamingItem = null"
    >
      <template #description>
        <form :id="renameFormId" @submit.prevent="submitRename">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.security.passkeyName") }}
            </legend>
            <input
              v-model.trim="renameValue"
              type="text"
              required
              maxlength="64"
              class="input w-full"
              :placeholder="t('account.security.passkeyNamePlaceholder')"
              :disabled="busy"
            />
          </fieldset>
        </form>
      </template>
      <template #actions>
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="renamingItem = null"
        >
          {{ t("common.modal.cancel") }}
        </button>
        <button
          type="submit"
          :form="renameFormId"
          class="btn btn-primary"
          :disabled="busy || !renameValue"
        >
          {{ t("account.save") }}
        </button>
      </template>
    </Modal>

    <Modal
      :visible="Boolean(deletingItem)"
      :title="t('account.security.deletePasskey')"
      :description="
        t('account.security.deletePasskeyConfirm', {
          name: deletingItem?.name || '',
        })
      "
      button-mode="confirm"
      :button-text="t('account.security.deletePasskey')"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="confirmDelete"
      @close="deletingItem = null"
    />
  </section>
</template>

<script setup>
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { ref, useId } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  passkeys: { type: Array, default: () => [] },
  authMethodCount: { type: Number, default: 1 },
  busy: Boolean,
  disabled: Boolean,
  onRegister: { type: Function, required: true },
  onRename: { type: Function, required: true },
  onDelete: { type: Function, required: true },
});

const { t, date: formatLocaleDate } = useLocale();
const supported = browserSupportsWebAuthn();
const renameFormId = `passkey-rename-${useId()}`;

const renamingItem = ref(null);
const renameValue = ref("");
const deletingItem = ref(null);

const formatDate = (value, dateStyle = "medium") =>
  formatLocaleDate(value, { dateStyle });

function openRename(item) {
  renamingItem.value = item;
  renameValue.value = item.name;
}

async function submitRename() {
  if (!renamingItem.value || !renameValue.value) return;
  const result = await props.onRename(renamingItem.value.id, renameValue.value);
  if (result?.ok) renamingItem.value = null;
}

async function confirmDelete() {
  if (!deletingItem.value) return;
  await props.onDelete(deletingItem.value.id);
  deletingItem.value = null;
}
</script>
