<template>
  <PageShell section-id="site-chrome">
    <div class="space-y-6">
      <section
        class="flex flex-wrap items-center justify-between gap-3 rounded-box border px-4 py-3"
        :class="
          hasActiveOverrides
            ? 'border-warning/40 bg-warning/10'
            : 'border-base-300 bg-base-200/40'
        "
      >
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span
            class="badge badge-sm"
            :class="hasActiveOverrides ? 'badge-warning' : 'badge-ghost'"
          >
            {{ hasActiveOverrides ? "外壳覆盖生效中" : "当前为默认外壳状态" }}
          </span>
          <span class="text-base-content/75">
            所有改动仅在内存生效，离开本页后自动恢复站点原配置。
          </span>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          :class="hasActiveOverrides ? 'btn-warning' : 'btn-ghost'"
          :disabled="!hasActiveOverrides"
          @click="resetAll"
        >
          <i class="ri-refresh-line" aria-hidden="true"></i>
          全部恢复默认
        </button>
      </section>

      <!-- 1. SiteBanner -->
      <section class="space-y-4 rounded-box border border-base-300 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-serif text-lg font-semibold">顶部提示条（SiteBanner）</h2>
            <p class="text-xs text-base-content/65">
              试用三种提示级别，检查长文展开和收起时的导航位置。
            </p>
          </div>
          <label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              v-model="banner.enabled"
              type="checkbox"
              class="toggle toggle-sm toggle-primary"
            />
            显示顶部提示条
          </label>
        </div>

        <div class="grid gap-3 md:grid-cols-2">
          <div class="space-y-2">
            <p class="text-xs text-base-content/70">语义色</p>
            <div role="tablist" class="tabs tabs-box tabs-sm">
              <button
                v-for="item in bannerTones"
                :key="item.value"
                type="button"
                role="tab"
                class="tab"
                :class="{ 'tab-active': banner.tone === item.value }"
                @click="banner.tone = item.value"
              >
                {{ item.label }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-end gap-4">
            <label class="flex items-center gap-2 text-sm">
              <input
                v-model="banner.dismissible"
                type="checkbox"
                class="checkbox checkbox-sm"
              />
              允许关闭
            </label>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              @click="reopenBanner"
            >
              重新提醒
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-xs btn-outline border-base-300"
            @click="applyBannerPreset('short')"
          >
            短提示
          </button>
          <button
            type="button"
            class="btn btn-xs btn-outline border-base-300"
            @click="applyBannerPreset('long')"
          >
            长文本换行边界
          </button>
        </div>

        <textarea
          v-model="banner.markdown"
          rows="3"
          class="textarea w-full"
          placeholder="输入站点提示的 Markdown 正文"
        />
      </section>

      <!-- 2. CookieConsentBar & NavigationFeedback -->
      <div class="grid gap-5 lg:grid-cols-2">
        <section class="space-y-3 rounded-box border border-base-300 p-4">
          <div>
            <h2 class="font-serif text-lg font-semibold">
              Cookie 偏好确认条（CookieConsentBar）
            </h2>
            <p class="text-xs text-base-content/65">
              经由统一 Toast 栈显现首次访问确认卡片（桌面右下角 / 移动端底部居中），不篡改已保存的隐私设置。
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm"
              :class="
                cookieConsent.devForceBanner ? 'btn-primary' : 'btn-outline border-base-300'
              "
              @click="
                cookieConsent.setDevForceBanner(!cookieConsent.devForceBanner)
              "
            >
              <i class="ri-cookie-line" aria-hidden="true"></i>
              {{
                cookieConsent.devForceBanner
                  ? "隐藏 Cookie 确认条"
                  : "显示 Cookie 确认条"
              }}
            </button>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              @click="stackToastWithCookieBar"
            >
              同位叠加 Toast
            </button>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              @click="cookieConsent.openModal()"
            >
              打开偏好设置弹窗
            </button>
          </div>
        </section>

        <section class="space-y-3 rounded-box border border-base-300 p-4">
          <div>
            <h2 class="font-serif text-lg font-semibold">
              顶部导航进度条（NavigationFeedback）
            </h2>
            <p class="text-xs text-base-content/65">
              冻结视口极顶 `z-progress` 的 1px 脉动进度条（独立于路由加载 Toast）。
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm"
              :class="
                devNavigationProgressActive ? 'btn-primary' : 'btn-outline border-base-300'
              "
              @click="setDevNavigationProgress(!devNavigationProgressActive)"
            >
              <i class="ri-loader-3-line" aria-hidden="true"></i>
              {{
                devNavigationProgressActive
                  ? "停止顶部进度条"
                  : "冻结顶部进度条"
              }}
            </button>
          </div>
        </section>
      </div>

      <!-- 3. Module Maintenance -->
      <section class="space-y-4 rounded-box border border-base-300 p-4">
        <div>
          <h2 class="font-serif text-lg font-semibold">
            模块维护弹窗与行内告警（App 维护弹窗 / ModuleNotice）
          </h2>
          <p class="text-xs text-base-content/65">
            模拟后台禁用指定工具或桌游模块，预览行内 `ModuleNotice` 并触发全局拦截弹窗。
          </p>
        </div>

        <div class="flex flex-wrap items-end gap-3">
          <label class="grid min-w-48 flex-1 gap-1 text-xs text-base-content/70">
            目标模块
            <select v-model="maintenance.moduleId" class="select select-sm w-full">
              <option
                v-for="mod in moduleOptions"
                :key="mod.id"
                :value="mod.id"
              >
                {{ mod.label }}
              </option>
            </select>
          </label>
          <label class="grid min-w-64 flex-2 gap-1 text-xs text-base-content/70">
            维护说明
            <input
              v-model="maintenance.notice"
              type="text"
              class="input input-sm w-full"
            />
          </label>
          <button
            type="button"
            class="btn btn-sm btn-warning btn-soft"
            @click="triggerMaintenanceModal"
          >
            <i class="ri-tools-line" aria-hidden="true"></i>
            弹出真实维护弹窗
          </button>
        </div>

        <div class="space-y-2">
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input
              v-model="maintenance.disableInConfig"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            在站点配置覆盖中将该模块标记为维护中（下方实时渲染 ModuleNotice）
          </label>
          <ModuleNotice
            v-if="maintenance.disableInConfig"
            :module-id="maintenance.moduleId"
          />
        </div>
      </section>

      <!-- 4. Auth callback Toast notices -->
      <section class="space-y-4 rounded-box border border-base-300 p-4">
        <div>
          <h2 class="font-serif text-lg font-semibold">
            认证回调通知（useAuthNotice）
          </h2>
          <p class="text-xs text-base-content/65">
            直接触发第三方登录/绑定跳回主站后由 URL 参数引发的真实 Toast 反馈。
          </p>
        </div>

        <div class="space-y-2">
          <p class="text-xs font-medium text-base-content/65">绑定成功通知</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="provider in AUTH_PROVIDERS"
              :key="provider.id"
              type="button"
              class="btn btn-sm btn-success btn-soft"
              @click="showAuthNotice({ linked: provider.id })"
            >
              <i :class="provider.icon" aria-hidden="true"></i>
              {{ t(`auth.providers.${provider.id}`) }}
            </button>
          </div>
        </div>

        <div class="space-y-2">
          <p class="text-xs font-medium text-base-content/65">失败回调错误码</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="item in authFailures"
              :key="item.code"
              type="button"
              class="btn btn-sm btn-error btn-soft"
              @click="showAuthNotice({ failure: item.code })"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
      </section>
    </div>
  </PageShell>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, watch } from "vue";
import { AUTH_PROVIDERS } from "../../../../shared/auth-providers.js";
import ModuleNotice from "@/features/site/components/ModuleNotice.vue";
import { TOOLS } from "@/features/tools/catalog";
import { GAMES } from "@/features/games/catalog";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import {
  devNavigationProgressActive,
  setDevNavigationProgress,
} from "@/core/composables/useNavigationFeedback";
import { useAuthNotice } from "@/features/auth/composables/useAuthNotice";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import PageShell from "./PageShell.vue";

const { t } = useLocale();
const siteConfig = useSiteConfigStore();
const cookieConsent = useCookieConsentStore();
const showAuthNotice = useAuthNotice();
const toast = useToast();

function stackToastWithCookieBar() {
  toast.info("同槽位叠加提示：位于卡片上方不重叠", {
    position: "corner",
    duration: 3000,
  });
}

const bannerTones = [
  { value: "info", label: "Info 信息" },
  { value: "warning", label: "Warning 提醒" },
  { value: "error", label: "Error 故障" },
];

const banner = reactive({
  enabled: false,
  tone: "info",
  dismissible: true,
  reminderId: "preview-0",
  markdown: "今晚 **23:00–23:30** 暂停评论服务。[查看更新日志](/changelog)",
});

const moduleOptions = computed(() => [
  ...TOOLS.map((item) => ({
    id: item.name,
    label: `工具 · ${t(item.titleKey)}`,
    path: `/${item.name}`,
  })),
  ...GAMES.map((item) => ({
    id: item.id,
    label: `桌游 · ${t(item.titleKey)}`,
    path: item.path,
  })),
]);

const maintenance = reactive({
  moduleId: TOOLS[0].name,
  notice: "测试环境模拟：该模块正在升级底层依赖，预计稍后恢复访问。",
  disableInConfig: true,
});

const authFailures = [
  { code: "denied", label: "用户取消授权" },
  { code: "provider_taken", label: "第三方已被占用" },
  { code: "email_exists", label: "邮箱已注册" },
  { code: "disabled", label: "账号已禁用" },
  { code: "link_rate_limited", label: "绑定过于频繁" },
  { code: "state", label: "状态校验过期" },
  { code: "unavailable", label: "认证服务不可用" },
  { code: "unknown", label: "未知会话错误" },
];

const hasActiveOverrides = computed(
  () =>
    banner.enabled ||
    maintenance.disableInConfig ||
    cookieConsent.devForceBanner ||
    devNavigationProgressActive.value,
);

function syncSiteConfigOverride() {
  const patch = {};
  if (banner.enabled) {
    patch.site = {
      topBanner: { ...banner },
    };
  }
  if (maintenance.disableInConfig) {
    patch.modules = {
      [maintenance.moduleId]: {
        enabled: false,
        notice: maintenance.notice,
      },
    };
  }
  if (Object.keys(patch).length) siteConfig.setDevOverride(patch);
  else siteConfig.clearDevOverride();
}

watch(
  () => [
    banner.enabled,
    banner.tone,
    banner.markdown,
    banner.dismissible,
    banner.reminderId,
    maintenance.moduleId,
    maintenance.notice,
    maintenance.disableInConfig,
  ],
  syncSiteConfigOverride,
  { immediate: true },
);

function applyBannerPreset(kind) {
  banner.enabled = true;
  if (kind === "short") {
    banner.markdown = "远方之森已开启本地预览模式。";
  } else {
    banner.markdown =
      "今晚 **23:00–23:30** 暂停评论服务。\n\n维护期间仍可阅读文章和小说。\n\n- 请在维护结束后再提交评论。\n- [查看更新日志](/changelog)";
  }
}

let reopenCount = 0;

function reopenBanner() {
  banner.enabled = true;
  banner.reminderId = "preview-" + ++reopenCount;
}

function triggerMaintenanceModal() {
  maintenance.disableInConfig = true;
  syncSiteConfigOverride();
  const target = moduleOptions.value.find(
    (item) => item.id === maintenance.moduleId,
  );
  siteConfig.notifyModuleMaintenance(
    maintenance.moduleId,
    target?.path || "",
  );
}

function resetAll() {
  banner.enabled = false;
  maintenance.disableInConfig = false;
  siteConfig.clearDevOverride();
  cookieConsent.setDevForceBanner(false);
  setDevNavigationProgress(false);
}

onBeforeUnmount(resetAll);
</script>
