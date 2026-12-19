<template>
  <section
    class="space-y-3.5 sm:space-y-5"
    aria-labelledby="admin-system-title"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Runtime &amp; Maintenance
        </p>
        <h1
          id="admin-system-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.system") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="busy"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !result" />
    <template v-if="result">
      <div class="grid gap-3.5 sm:gap-5 lg:grid-cols-2">
        <section
          class="card card-border card-sm sm:card-md min-w-0 bg-base-100"
        >
          <div class="card-body gap-0">
            <h2 class="card-title mb-3 font-serif">
              {{ t("admin.runtimeInfo") }}
            </h2>
            <ul class="list">
              <li class="list-row items-center px-0">
                <span class="list-col-grow text-base-content/70">{{
                  t("admin.environment")
                }}</span>
                <span class="badge badge-soft badge-sm">{{
                  result.website.environment
                }}</span>
              </li>
              <li class="list-row items-center px-0">
                <span class="list-col-grow text-base-content/70">{{
                  t("admin.deployVersion")
                }}</span>
                <span
                  class="max-w-48 truncate font-mono text-xs"
                  :title="result.website.version"
                  >{{ result.website.version }}</span
                >
              </li>
              <li class="list-row items-center px-0">
                <span class="list-col-grow text-base-content/70">{{
                  t("admin.changelogSync")
                }}</span>
                <span class="flex items-center gap-2">
                  <span class="font-mono text-xs">{{
                    result.kv.changelog.latestVersion ||
                    result.website.staticChangelogVersion ||
                    "—"
                  }}</span>
                  <span
                    class="badge badge-soft badge-sm"
                    :class="
                      result.website.changelogInSync
                        ? 'badge-success'
                        : 'badge-warning'
                    "
                  >
                    {{
                      t(
                        result.website.changelogInSync
                          ? "admin.inSync"
                          : "admin.outOfSync",
                      )
                    }}
                  </span>
                </span>
              </li>
              <li class="list-row items-center px-0">
                <span class="list-col-grow text-base-content/70">{{
                  t("admin.siteConfigStore")
                }}</span>
                <span class="badge badge-soft badge-sm">{{
                  t("admin.kvModes." + result.kv.siteConfigMode)
                }}</span>
              </li>
            </ul>
          </div>
        </section>

        <section
          class="card card-border card-sm sm:card-md min-w-0 bg-base-100"
        >
          <div class="card-body gap-0">
            <h2 class="card-title mb-3 font-serif">
              {{ t("admin.bindingsHealth") }}
            </h2>
            <ul class="list">
              <li
                v-for="item in bindings"
                :key="item.name"
                class="list-row items-center px-0 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-0.5"
              >
                <span
                  class="status shrink-0"
                  :class="item.ok ? 'status-success' : 'status-error'"
                ></span>
                <span class="list-col-grow min-w-0 font-medium">{{
                  item.name
                }}</span>
                <span
                  class="text-end text-xs text-base-content/70 tabular-nums max-sm:ms-auto"
                  >{{ item.detail }}</span
                >
              </li>
            </ul>
          </div>
        </section>

        <section
          class="card card-border card-sm sm:card-md min-w-0 bg-base-100"
        >
          <div class="card-body gap-0">
            <h2 class="card-title mb-3 font-serif">
              {{ t("admin.githubQuota") }}
            </h2>
            <p
              v-if="result.github.mode === 'local'"
              class="text-sm text-base-content/70"
            >
              {{ t("admin.githubLocalMode") }}
            </p>
            <div v-else-if="result.github.ok" class="space-y-3 text-sm">
              <div class="flex items-baseline justify-between gap-3">
                <span class="text-2xl font-semibold tabular-nums"
                  >{{ number(result.github.remaining) }} /
                  {{ number(result.github.limit) }}</span
                >
                <span class="text-xs text-base-content/65">{{
                  t("admin.quotaResets", {
                    time: formatDate(result.github.resetAt),
                  })
                }}</span>
              </div>
              <progress
                class="progress progress-primary w-full"
                :value="result.github.remaining"
                :max="result.github.limit"
              ></progress>
            </div>
            <p v-else class="text-sm text-error">
              {{ result.github.error || t("admin.githubUnavailable") }}
            </p>
          </div>
        </section>

        <section
          class="card card-border card-sm sm:card-md min-w-0 bg-base-100"
        >
          <div class="card-body gap-0">
            <h2 class="card-title mb-3 font-serif">
              {{ t("admin.maintenanceActions") }}
            </h2>
            <ul class="list">
              <li
                v-for="action in maintenance"
                :key="action.id"
                class="list-row items-center px-0 first:pt-0 last:pb-0"
              >
                <p class="list-col-grow min-w-0 text-sm font-medium">
                  {{ t("admin.systemActions." + action.id) }}
                </p>
                <button
                  type="button"
                  class="btn btn-outline btn-sm border-base-300"
                  :disabled="busy"
                  @click="pending = action.id"
                >
                  <i :class="action.icon" class="text-sm" aria-hidden="true"></i
                  >{{ t("admin.runAction") }}
                </button>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </template>
    <Modal
      :visible="Boolean(pending)"
      :title="pending ? t('admin.systemActions.' + pending) : ''"
      :description="pending ? t('admin.systemActionHints.' + pending) : ''"
      button-mode="confirm"
      :button-text="t('admin.confirm')"
      :cancel-text="t('admin.cancel')"
      :on-submit="execute"
      @close="pending = null"
    />
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useLocale } from "@/i18n";
import { formatMediaBytes } from "@/features/admin/composables/useAdminMedia";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import Modal from "@/ui/overlay/Modal.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";

const { t, number, locale } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const pending = ref(null);

const maintenance = [
  { id: "purge-github-cache", icon: "ri-eraser-line" },
  { id: "cleanup-analytics", icon: "ri-delete-bin-6-line" },
  { id: "cleanup-auth", icon: "ri-shield-keyhole-line" },
];

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

const bindings = computed(() => {
  const data = result.value;
  if (!data) return [];
  return [
    {
      name: "AUTH_DB",
      ok: Boolean(data.authDb?.ok),
      detail: t("admin.authDbDetail", {
        sessions: number(data.authDb?.activeSessions ?? 0),
        expired: number(data.authDb?.expiredSessions ?? 0),
      }),
    },
    {
      name: "ANALYTICS_DB",
      ok: Boolean(data.analyticsDb?.ok),
      detail: t("admin.analyticsDbDetail", {
        events: number(data.analyticsDb?.pendingEvents ?? 0),
      }),
    },
    {
      name: "NOVEL_VAULT (R2)",
      ok: Boolean(data.website?.novelVault?.ok),
      detail: data.website?.novelVault?.version?.slice(0, 12) || "—",
    },
    {
      name: "MEDIA_BUCKET (R2)",
      ok: Boolean(data.mediaBucket?.ok),
      detail: t("admin.mediaBucketDetail", {
        count: number(data.mediaBucket?.count ?? 0),
        size: formatMediaBytes(data.mediaBucket?.totalBytes ?? 0),
      }),
    },
    {
      name: "ANNOUNCEMENTS_KV",
      ok: Boolean(data.kv?.announcements?.ok),
      detail: t("admin.itemCount", {
        count: number(data.kv?.announcements?.count ?? 0),
      }),
    },
    {
      name: "RATE_LIMIT_KV",
      ok: Boolean(data.kv?.rateLimit),
      detail: t(data.kv?.rateLimit ? "admin.enabled" : "admin.disabled"),
    },
  ];
});

const load = () => run("system");
onMounted(() => void load());

async function execute() {
  const action = pending.value;
  const ok = await run("system/actions", {
    method: "POST",
    data: { action },
    replace: false,
  });
  if (ok) await load();
}
</script>
