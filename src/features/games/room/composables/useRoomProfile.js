import {
  computed,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import ProfileForm from "@/features/games/room/components/ProfileForm.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useModal } from "@/core/composables/useModal";
import { useLocale } from "@/i18n";
import { PROFILE_SOURCE_STORAGE_KEY } from "@/features/games/room/utils/validation";
import {
  normalizeGameProfileSource,
  pickRandomAnonymousPresetId,
} from "../../../../../shared/games/identity.js";

export function useRoomProfile({
  room,
  selfPlayer,
  canAct,
  error,
  errorText,
  storageAvailable,
  updateProfile,
  onPreferenceChange,
}) {
  const { t, locale } = useLocale();
  const modal = useModal();
  const auth = useMoriAuth();

  const canUseAccount = computed(() =>
    Boolean(auth.profile.value && !auth.state.restriction),
  );
  const anonymousPresetId = ref(pickRandomAnonymousPresetId());
  const isAnonymous = ref(!canUseAccount.value);
  let preferredAnonymous = false;
  let profileSyncPending = false;
  let profileSyncing = false;
  let profileSaving = false;
  let profileEditor = null;

  const selectedProfile = computed(() => {
    if (!isAnonymous.value && canUseAccount.value) {
      return { profileSource: "account" };
    }
    return {
      profileSource: "anonymous",
      avatarPreset: anonymousPresetId.value,
      locale: locale.value,
    };
  });

  function roomUsedPresets(excludeIds = []) {
    const used = new Set(excludeIds);
    for (const player of room.value?.players ?? []) {
      if (player.id !== room.value.selfId && player.avatarPreset) {
        used.add(player.avatarPreset);
      }
    }
    return used;
  }

  function rerollAnonymous(extraExcluded = []) {
    const excluded = roomUsedPresets([
      anonymousPresetId.value,
      ...extraExcluded,
    ]);
    anonymousPresetId.value = pickRandomAnonymousPresetId({
      excludeIds: excluded,
    });
  }

  function chooseAnonymous(value) {
    preferredAnonymous = value;
    isAnonymous.value = value || !canUseAccount.value;
    try {
      localStorage.setItem(
        PROFILE_SOURCE_STORAGE_KEY,
        value ? "anonymous" : "account",
      );
    } catch {
      /* Keep the choice for this page. */
    }
    onPreferenceChange?.();
  }

  function closeProfileEditor() {
    profileEditor?.close();
    profileEditor = null;
  }

  async function syncProfile() {
    if (
      !profileSyncPending ||
      profileSyncing ||
      profileSaving ||
      room.value?.status !== "lobby" ||
      !canAct.value
    )
      return;
    profileSyncing = true;
    profileSyncPending = false;
    for (
      let attempt = 0;
      attempt < 3 && room.value?.status === "lobby" && canAct.value;
      attempt++
    ) {
      const profile = selectedProfile.value;
      const saved = await updateProfile(profile);
      if (saved || error.value !== "STALE") break;
      await nextTick();
    }
    profileSyncing = false;
    if (profileSyncPending) void syncProfile();
  }

  function editProfile() {
    if (room.value?.status !== "lobby" || !canAct.value || profileEditor) return;
    const roomCode = room.value.code;
    const currentSource = normalizeGameProfileSource(
      selfPlayer.value?.profileSource,
    );
    const draftAnonymous = ref(
      currentSource !== "account" || !canUseAccount.value,
    );
    const draftPresetId = ref(
      selfPlayer.value?.avatarPreset || anonymousPresetId.value,
    );
    const saving = ref(false);
    const failure = ref("");
    const editor = {
      setup() {
        watch(canUseAccount, (allowed) => {
          if (!allowed) draftAnonymous.value = true;
        });
        return () =>
          h("div", [
            h(ProfileForm, {
              anonymous: draftAnonymous.value,
              presetId: draftPresetId.value,
              disabled: saving.value || !canAct.value,
              "onUpdate:anonymous": (value) => {
                draftAnonymous.value = value;
                failure.value = "";
              },
              onReroll: () => {
                const excluded = roomUsedPresets([draftPresetId.value]);
                draftPresetId.value = pickRandomAnonymousPresetId({
                  excludeIds: excluded,
                });
                failure.value = "";
              },
            }),
            failure.value
              ? h(
                  "p",
                  { class: "mt-3 text-sm text-error", role: "alert" },
                  failure.value,
                )
              : null,
          ]);
      },
    };
    const handle = modal.confirm(t("auth.editProfile"), h(editor), {
      buttonText: t("auth.saveProfile"),
      cancelText: t("common.modal.cancel"),
      onCancel: () => {
        profileEditor = null;
      },
      onSubmit: () => {
        if (
          saving.value ||
          !canAct.value ||
          room.value?.code !== roomCode ||
          room.value.status !== "lobby"
        )
          return false;
        const useAccount = !draftAnonymous.value && canUseAccount.value;
        const profile = useAccount
          ? { profileSource: "account" }
          : {
              profileSource: "anonymous",
              avatarPreset: draftPresetId.value,
              locale: locale.value,
            };
        saving.value = true;
        profileSaving = true;
        failure.value = "";
        void updateProfile(profile)
          .then((saved) => {
            if (saved && room.value?.code === roomCode) {
              if (!useAccount) anonymousPresetId.value = draftPresetId.value;
              chooseAnonymous(!useAccount);
              if (profileEditor === handle) profileEditor = null;
              handle.close();
            } else if (!saved) {
              failure.value = errorText.value;
            }
          })
          .finally(() => {
            saving.value = false;
            profileSaving = false;
            void syncProfile();
          });
        // useModal 的确认回调同步判断返回值；异步保存成功后再关闭。
        return false;
      },
    });
    profileEditor = handle;
  }

  onMounted(() => {
    try {
      const stored = localStorage.getItem(PROFILE_SOURCE_STORAGE_KEY);
      preferredAnonymous =
        stored !== null
          ? normalizeGameProfileSource(stored, "account") === "anonymous"
          : false;
      isAnonymous.value = !canUseAccount.value || preferredAnonymous;
    } catch {
      storageAvailable.value = false;
    }
  });

  onBeforeUnmount(closeProfileEditor);

  watch([() => room.value?.code, () => room.value?.status], closeProfileEditor);

  watch(
    () => selfPlayer.value?.avatarPreset,
    (preset) => {
      if (preset) anonymousPresetId.value = preset;
    },
  );

  watch(
    [() => auth.profile.value, canUseAccount],
    ([profile, allowed], [previous, wasAllowed]) => {
      isAnonymous.value = !allowed || preferredAnonymous;
      if (room.value?.status !== "lobby") return;
      const currentSource = normalizeGameProfileSource(
        selfPlayer.value?.profileSource,
      );
      if (allowed && profile && !preferredAnonymous) {
        const accountChanged =
          !wasAllowed ||
          previous?.id !== profile.id ||
          previous?.name !== profile.name ||
          previous?.avatarUrl !== profile.avatarUrl;
        if (currentSource !== "account" || accountChanged) {
          profileSyncPending = true;
          void syncProfile();
        }
      } else if (!allowed && wasAllowed && currentSource === "account") {
        profileSyncPending = true;
        void syncProfile();
      }
    },
  );

  watch(
    [
      canAct,
      () => room.value?.status,
      () => auth.state.authenticated,
      () => auth.state.checking,
      canUseAccount,
    ],
    () => {
      if (
        !profileSyncing &&
        room.value?.status === "lobby" &&
        !auth.state.checking
      ) {
        const currentSource = normalizeGameProfileSource(
          selfPlayer.value?.profileSource,
        );
        if (
          currentSource === "account" &&
          (!auth.state.authenticated || !canUseAccount.value)
        ) {
          isAnonymous.value = true;
          profileSyncPending = true;
        } else if (
          currentSource === "anonymous" &&
          !preferredAnonymous &&
          canUseAccount.value
        ) {
          isAnonymous.value = false;
          profileSyncPending = true;
        }
      }
      void syncProfile();
    },
    { flush: "post" },
  );

  watch(
    () => room.value?.code,
    () => {
      isAnonymous.value = !canUseAccount.value || preferredAnonymous;
    },
  );

  return {
    auth,
    isAnonymous,
    anonymousPresetId,
    selectedProfile,
    chooseAnonymous,
    rerollAnonymous,
    editProfile,
  };
}
