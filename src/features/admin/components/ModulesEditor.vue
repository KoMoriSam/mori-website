<template>
  <div class="divide-y divide-base-300/70">
    <div
      v-for="(group, groupIndex) in groups"
      :key="group.kind"
      class="grid gap-2.5 sm:gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8"
      :class="groupIndex === 0 ? 'pb-4 sm:pb-6' : 'pt-4 sm:pt-6'"
    >
      <div class="space-y-1">
        <div class="flex flex-wrap items-center justify-between gap-2 min-h-9">
          <h3 class="font-serif text-base font-semibold">
            {{ t("admin.moduleGroups." + group.kind) }}
          </h3>
          <RouterLink
            v-if="group.kind === 'game'"
            :to="{ name: 'admin-games' }"
            class="link link-hover text-xs font-medium text-primary"
          >
            {{ t("admin.manageGameRooms") }}
            <i class="ri-arrow-right-line" aria-hidden="true"></i>
          </RouterLink>
        </div>
        <p
          v-if="group.kind === 'game'"
          class="text-xs leading-relaxed text-base-content/65"
        >
          {{ t("admin.moduleGroupHints.game") }}
        </p>
      </div>
      <ul class="list min-w-0 divide-y divide-base-300/60">
        <li
          v-for="item in group.items"
          :key="item.id"
          class="py-2.5 first:pt-0 last:pb-0 sm:py-3.5"
        >
          <div class="flex items-center gap-3">
            <span
              class="grid size-9 shrink-0 place-items-center rounded-field transition-colors"
              :class="
                modules[item.id].enabled
                  ? 'bg-base-200/80 text-base-content'
                  : 'bg-warning/12 text-warning'
              "
            >
              <i
                :class="item.icon"
                class="text-lg leading-none"
                aria-hidden="true"
              ></i>
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="truncate text-sm font-medium">{{
                  t(item.labelKey)
                }}</span>
                <span
                  class="badge badge-sm"
                  :class="
                    modules[item.id].enabled
                      ? 'badge-soft badge-success'
                      : 'badge-soft badge-warning'
                  "
                >
                  {{
                    t(
                      modules[item.id].enabled
                        ? "admin.moduleRunning"
                        : "admin.modulePaused",
                    )
                  }}
                </span>
              </div>
            </div>
            <input
              v-model="modules[item.id].enabled"
              type="checkbox"
              class="toggle toggle-primary shrink-0"
              :aria-label="t(item.labelKey)"
            />
          </div>

          <!-- 停用时渐进展开维护提示输入 -->
          <div v-if="!modules[item.id].enabled" class="mt-2.5 sm:mt-3 sm:ps-12">
            <label class="input w-full">
              <span class="label text-warning">{{
                t("admin.moduleNotice")
              }}</span>
              <input
                v-model.trim="modules[item.id].notice"
                maxlength="200"
                :aria-label="t(item.labelKey) + ' · ' + t('admin.moduleNotice')"
                :placeholder="t('admin.moduleNoticePlaceholder')"
              />
            </label>
          </div>

          <!-- Minecraft 服务器状态专属默认地址参数 -->
          <div v-if="item.id === 'server-status'" class="mt-2.5 sm:mt-3 sm:ps-12">
            <label class="input validator w-full sm:max-w-md">
              <span class="label">{{ t("admin.server") }}</span>
              <input
                v-model.trim="defaultServer"
                class="font-mono"
                maxlength="253"
                pattern="(?:[a-zA-Z0-9.\-]+|\[[a-fA-F0-9:]+\])(?::\d{1,5})?"
                :title="t('admin.serverHint')"
                placeholder="mc.example.net:25565"
              />
            </label>
            <p class="validator-hint hidden">{{ serverErrorHint }}</p>
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";

const modules = defineModel({ type: Object, required: true });
const defaultServer = defineModel("defaultServer", {
  type: String,
  default: "",
});
const { t } = useLocale();
const serverErrorHint = computed(() =>
  /^[a-z]+:\/\//i.test(defaultServer.value.trim())
    ? t("admin.serverProtocolHint")
    : t("admin.serverHint"),
);

const groups = [
  {
    kind: "tool",
    items: [
      {
        id: "image-converter",
        icon: "ri-image-edit-line",
        labelKey: "admin.moduleNames.image-converter",
      },
      {
        id: "server-status",
        icon: "ri-server-line",
        labelKey: "admin.moduleNames.server-status",
      },
      {
        id: "sinhala-font-converter",
        icon: "ri-code-s-slash-line",
        labelKey: "admin.moduleNames.sinhala-font-converter",
      },
    ],
  },
  {
    kind: "game",
    items: [
      {
        id: "avalon",
        icon: "ri-sword-line",
        labelKey: "admin.moduleNames.avalon",
      },
      {
        id: "fogport",
        icon: "ri-building-2-line",
        labelKey: "admin.moduleNames.fogport",
      },
    ],
  },
];
</script>
