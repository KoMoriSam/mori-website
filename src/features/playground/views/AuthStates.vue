<template>
  <PageShell section-id="auth-states">
    <div class="space-y-6">
      <!-- Top simulation status bar -->
      <section
        data-dev-keep-popover
        class="flex flex-wrap items-center justify-between gap-3 rounded-box border px-4 py-3"
        :class="
          hasAnyOverride
            ? 'border-warning/40 bg-warning/10'
            : 'border-base-300 bg-base-200/40'
        "
      >
        <div class="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <span
            class="badge badge-sm"
            :class="hasAnyOverride ? 'badge-warning' : 'badge-ghost'"
          >
            {{ hasAnyOverride ? "模拟冻结中" : "当前为真实会话" }}
          </span>
          <span class="min-w-0 font-medium">
            {{
              activePreset
                ? activePreset.label
                : auth.devOverrideActive.value
                  ? "自定义模拟态"
                  : "未覆盖（实时跟随真实后端会话）"
            }}
          </span>
          <span
            v-if="isPlaying"
            class="badge badge-primary badge-soft badge-sm"
          >
            自动连播中
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="hasAnyOverride ? 'btn-warning' : 'btn-ghost'"
            :disabled="!hasAnyOverride"
            @click="restoreReal"
          >
            <i class="ri-refresh-line" aria-hidden="true"></i>
            恢复真实状态
          </button>
        </div>
      </section>

      <!-- Main simulator control area: clicks here keep the real NavBar AccountControl Popover open -->
      <section
        data-dev-keep-popover
        class="space-y-4 rounded-box border border-base-300 p-4"
        aria-label="全局认证状态控制器"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <p class="text-sm text-base-content/75">
            先点击右上角导航栏头像打开真实的账户中心 Popover，再点击下方按钮或按数字键
            <kbd class="kbd kbd-xs">1</kbd>–<kbd class="kbd kbd-xs">9</kbd> /
            <kbd class="kbd kbd-xs">Space</kbd> / <kbd class="kbd kbd-xs">0</kbd>，Popover
            将保持常开，便于直接对比切换时的布局与高度变化；离开本页自动恢复真实状态。
          </p>
        </div>

        <div class="grid gap-4 lg:grid-cols-3">
          <fieldset
            v-for="group in groupedPresets"
            :key="group.id"
            class="fieldset gap-2 rounded-box border border-base-300/80 p-3"
          >
            <legend class="fieldset-legend">{{ group.label }}</legend>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="preset in group.items"
                :key="preset.id"
                type="button"
                class="btn btn-sm"
                :class="
                  activePresetId === preset.id
                    ? 'btn-primary'
                    : 'btn-outline border-base-300 font-normal'
                "
                @click="selectPreset(preset.id)"
              >
                <kbd
                  v-if="preset.shortcut"
                  class="kbd kbd-xs opacity-70"
                >
                  {{ preset.shortcut }}
                </kbd>
                <span>{{ preset.shortLabel }}</span>
              </button>
            </div>
          </fieldset>
        </div>

        <div
          class="flex flex-wrap items-end gap-3 border-t border-base-300/70 pt-4"
        >
          <label class="grid min-w-52 flex-1 gap-1 text-xs text-base-content/70">
            过渡连播序列（观察闪烁与布局跳动）
            <select
              :value="activeSequenceId"
              class="select select-sm w-full"
              @change="setSequence($event.target.value)"
            >
              <option
                v-for="seq in TRANSITION_SEQUENCES"
                :key="seq.id"
                :value="seq.id"
              >
                {{ seq.label }}
              </option>
            </select>
          </label>
          <label class="grid w-32 gap-1 text-xs text-base-content/70">
            切换间隔
            <select
              :value="intervalMs"
              class="select select-sm w-full"
              @change="setIntervalMs(Number($event.target.value))"
            >
              <option :value="600">0.6 秒</option>
              <option :value="1200">1.2 秒</option>
              <option :value="2500">2.5 秒</option>
            </select>
          </label>
          <button
            type="button"
            class="btn btn-sm"
            :class="isPlaying ? 'btn-secondary' : 'btn-primary'"
            @click="togglePlayback"
          >
            <i
              :class="isPlaying ? 'ri-pause-line' : 'ri-play-line'"
              aria-hidden="true"
            ></i>
            {{ isPlaying ? "暂停连播" : "开始连播" }}
          </button>
          <button type="button" class="btn btn-sm" @click="stepNext">
            <i class="ri-skip-forward-line" aria-hidden="true"></i>
            下一步
          </button>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300/70 pt-4"
        >
          <div class="space-y-1.5">
            <p class="text-xs font-medium text-base-content/70">
              账户中心内公告列表（NoticeCenter）状态
            </p>
            <div
              role="tablist"
              class="tabs tabs-box tabs-sm flex-wrap"
              aria-label="公告中心状态"
            >
              <button
                v-for="mode in NOTICE_CENTER_MODES"
                :key="mode.id"
                type="button"
                role="tab"
                class="tab"
                :class="{ 'tab-active': noticeModeId === mode.id }"
                :aria-selected="noticeModeId === mode.id"
                @click="applyNoticeMode(mode.id)"
              >
                {{ mode.label }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-sm btn-warning btn-soft"
              @click="triggerTemporaryDisabledModal"
            >
              <i class="ri-time-line" aria-hidden="true"></i>
              触发临时封禁弹窗
            </button>
            <button
              type="button"
              class="btn btn-sm btn-error btn-soft"
              @click="triggerPermanentDisabledModal"
            >
              <i class="ri-spam-2-line" aria-hidden="true"></i>
              触发永久封禁弹窗
            </button>
          </div>
        </div>
      </section>

      <!-- Real component preview tabs -->
      <div class="space-y-4">
        <div
          role="tablist"
          class="tabs tabs-box tabs-sm flex-wrap"
          aria-label="组件实时预览分组"
        >
          <button
            v-for="tab in previewTabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': activeTab === tab.id }"
            :aria-selected="activeTab === tab.id"
            @click="activeTab = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Tab 1: Session snapshot -->
        <section v-if="activeTab === 'popover'" class="space-y-4">
          <p v-if="activePreset" class="text-sm text-base-content/75">
            {{ activePreset.description }}
          </p>
          <div class="overflow-x-auto rounded-box border border-base-300">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>状态字段</th>
                  <th>当前生效值</th>
                </tr>
              </thead>
              <tbody class="font-mono text-xs">
                <tr v-for="row in sessionRows" :key="row.key">
                  <td class="text-base-content/65">{{ row.key }}</td>
                  <td class="wrap-anywhere">{{ row.value }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Tab 2: Novel LoginGate & ReadingGate -->
        <section v-else-if="activeTab === 'novel-gate'" class="space-y-5">
          <div class="flex flex-wrap items-center gap-3">
            <div role="tablist" class="tabs tabs-box tabs-sm">
              <button
                type="button"
                role="tab"
                class="tab"
                :class="{ 'tab-active': novelGateMode === 'card' }"
                :aria-selected="novelGateMode === 'card'"
                @click="novelGateMode = 'card'"
              >
                LoginGate 卡片
              </button>
              <button
                type="button"
                role="tab"
                class="tab"
                :class="{ 'tab-active': novelGateMode === 'full' }"
                :aria-selected="novelGateMode === 'full'"
                @click="novelGateMode = 'full'"
              >
                ReadingGate（含背景骨架屏）
              </button>
            </div>
            <span class="text-xs text-base-content/60">
              随上方全局认证预设实时切换：可测试确认中、游客、普通用户无权限、临时禁用与报错态。
            </span>
          </div>

          <div
            v-if="novelGateMode === 'card'"
            class="flex justify-center rounded-box border border-base-300 bg-base-200/30 p-6"
          >
            <LoginGate class="w-full max-w-md" />
          </div>
          <div
            v-else
            class="relative isolate h-128 overflow-hidden rounded-box border border-base-300 transform-gpu [&>main]:h-full [&>main]:min-h-0"
          >
            <ReadingGate />
          </div>
        </section>

        <!-- Tab 3: Admin Gate -->
        <section v-else-if="activeTab === 'admin-gate'" class="space-y-3">
          <p class="text-xs text-base-content/65">
            切换上方预设（如「确认登录态」「网络错误」「临时禁用」「未验邮管理员」「普通用户」「站长」）即可遍历后台门禁的全部 6 个状态分支。
          </p>
          <div
            class="relative isolate max-h-144 overflow-y-auto rounded-box border border-base-300 transform-gpu [&>main]:min-h-112"
          >
            <AdminGate>
              <div
                class="flex min-h-64 flex-col items-center justify-center gap-2 p-8 text-center"
              >
                <span class="badge badge-success badge-soft badge-sm">
                  已通过后台门禁
                </span>
                <p class="text-sm text-base-content/75">
                  当前模拟身份拥有管理员权限且满足邮箱验证要求，真实访问 `/admin` 时将进入管理后台壳子。
                </p>
              </div>
            </AdminGate>
          </div>
        </section>

        <!-- Tab 4: AccountDisabledNotice & SecurityNotices -->
        <section v-else class="space-y-6">
          <div class="space-y-3">
            <h2 class="font-serif text-lg font-semibold">
              AccountDisabledNotice 封禁详情组件
            </h2>
            <div class="flex flex-wrap items-center gap-3">
              <div role="tablist" class="tabs tabs-box tabs-sm">
                <button
                  type="button"
                  role="tab"
                  class="tab"
                  :class="{ 'tab-active': disabledOptions.temporary }"
                  @click="disabledOptions.temporary = true"
                >
                  临时禁用
                </button>
                <button
                  type="button"
                  role="tab"
                  class="tab"
                  :class="{ 'tab-active': !disabledOptions.temporary }"
                  @click="disabledOptions.temporary = false"
                >
                  永久禁用
                </button>
              </div>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="disabledOptions.compact"
                  type="checkbox"
                  class="checkbox checkbox-sm"
                />
                紧凑条（compact）
              </label>
              <select
                v-model="disabledOptions.context"
                class="select select-sm w-36"
                aria-label="上下文"
              >
                <option value="session">会话内（session）</option>
                <option value="login">登录拦截（login）</option>
              </select>
              <select
                v-model="disabledOptions.scope"
                class="select select-sm w-36"
                aria-label="作用域"
              >
                <option value="">默认全局</option>
                <option value="account">account</option>
                <option value="novel">novel</option>
                <option value="admin">admin</option>
              </select>
            </div>
            <div class="rounded-box border border-base-300 bg-base-100 p-4">
              <AccountDisabledNotice
                :compact="disabledOptions.compact"
                :context="disabledOptions.context"
                :scope="disabledOptions.scope"
                :account="disabledPreviewAccount"
                :disabled-at="disabledPreviewTimes.disabledAt"
                :disabled-until="disabledPreviewTimes.disabledUntil"
                reason="测试环境模拟：支持多行说明文案与实时倒计时徽标显示验证。"
                show-appeal-hint
              />
            </div>
          </div>

          <div class="space-y-3 border-t border-base-300/70 pt-5">
            <h2 class="font-serif text-lg font-semibold">
              SecurityNotices 账户安全提示
            </h2>
            <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              <label
                v-for="item in securityFlagOptions"
                :key="item.key"
                class="flex items-center gap-2"
              >
                <input
                  v-model="securityFlags[item.key]"
                  type="checkbox"
                  class="checkbox checkbox-sm"
                />
                {{ item.label }}
              </label>
            </div>
            <div
              class="relative isolate min-h-36 overflow-hidden rounded-box border border-base-300 bg-base-200/25 p-4 transform-gpu"
            >
              <SecurityNotices
                v-if="simulatedSecurityGroups.length"
                :groups="simulatedSecurityGroups"
                :security="simulatedSecurity"
                @action="handleSecurityAction"
              />
              <p v-else class="py-6 text-center text-sm text-base-content/55">
                当前勾选组合无安全待办提示。
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  </PageShell>
</template>

<script setup>
import { computed, reactive, ref } from "vue";
import LoginGate from "@/features/auth/components/LoginGate.vue";
import ReadingGate from "@/features/novel/components/ReadingGate.vue";
import AdminGate from "@/features/admin/components/Gate.vue";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import SecurityNotices from "@/features/account/components/SecurityNotices.vue";
import { accountSecurityNotices } from "@/features/account/utils/security-notices";
import { useToast } from "@/core/composables/useToast";
import {
  AUTH_STATE_GROUPS,
  AUTH_STATE_PRESETS,
  NOTICE_CENTER_MODES,
  TRANSITION_SEQUENCES,
} from "../fixtures/auth-state-presets";
import { useAuthStateSimulator } from "../composables/useAuthStateSimulator";
import PageShell from "./PageShell.vue";

const toast = useToast({ duration: 2500 });
const {
  auth,
  activePresetId,
  activePreset,
  activeSequenceId,
  intervalMs,
  isPlaying,
  noticeModeId,
  hasAnyOverride,
  selectPreset,
  togglePlayback,
  stepNext,
  setSequence,
  setIntervalMs,
  applyNoticeMode,
  triggerPermanentDisabledModal,
  triggerTemporaryDisabledModal,
  restoreReal,
} = useAuthStateSimulator();

const groupedPresets = AUTH_STATE_GROUPS.map((group) => ({
  ...group,
  items: AUTH_STATE_PRESETS.map((preset, index) => ({
    ...preset,
    shortcut: index < 9 ? String(index + 1) : "",
  })).filter((preset) => preset.group === group.id),
}));

const previewTabs = [
  { id: "popover", label: "账户中心状态快照" },
  { id: "novel-gate", label: "小说阅读门禁" },
  { id: "admin-gate", label: "管理后台门禁" },
  { id: "notices", label: "封禁与安全提示" },
];
const activeTab = ref("popover");
const novelGateMode = ref("card");

const sessionRows = computed(() => {
  const s = auth.state;
  return [
    { key: "checking", value: String(s.checking) },
    { key: "authenticated", value: String(s.authenticated) },
    { key: "status / error", value: `${s.status} / ${s.error || "(none)"}` },
    { key: "role / isAdmin / canReadNovel", value: `${s.role} / ${s.isAdmin} / ${s.canReadNovel}` },
    {
      key: "profile",
      value: s.profile
        ? `${s.profile.name || "(no name)"} · @${s.profile.username || s.profile.login || "-"} · ${s.profile.email || "-"}`
        : "null",
    },
    {
      key: "restriction",
      value: s.restriction
        ? `until ${new Date(s.restriction.disabledUntil).toLocaleTimeString()}`
        : "null",
    },
  ];
});

const disabledOptions = reactive({
  temporary: true,
  compact: false,
  context: "session",
  scope: "",
});
const disabledPreviewAccount = {
  id: "dev-notice-account",
  uid: 52,
  name: "测试用户",
  username: "preview_user",
  login: "preview-user",
  email: "preview@example.com",
  avatarUrl: "",
};
const disabledPreviewTimes = computed(() => {
  const now = Date.now();
  return {
    disabledAt: now - 45 * 60 * 1000,
    disabledUntil: disabledOptions.temporary ? now + 25 * 60 * 1000 : null,
  };
});

const securityFlags = reactive({
  adminEmailRequired: false,
  missingEmail: false,
  unverifiedEmail: true,
  pendingEmail: false,
  emailDeliveryPaused: false,
  noPassword: true,
  noPasskey: true,
  expiredGithub: true,
});
const securityFlagOptions = [
  { key: "adminEmailRequired", label: "管理员必须验证邮箱" },
  { key: "missingEmail", label: "未绑定邮箱" },
  { key: "unverifiedEmail", label: "邮箱未验证" },
  { key: "pendingEmail", label: "有待验证新邮箱" },
  { key: "emailDeliveryPaused", label: "发信额度暂停" },
  { key: "noPassword", label: "未设置密码" },
  { key: "noPasskey", label: "未添加 Passkey" },
  { key: "expiredGithub", label: "GitHub 授权已过期" },
];

const simulatedSecurity = computed(() => ({
  email: securityFlags.missingEmail ? null : "preview@example.com",
  emailVerifiedAt:
    securityFlags.missingEmail || securityFlags.unverifiedEmail
      ? null
      : Date.now() - 86400000,
  pendingEmail: securityFlags.pendingEmail ? "new-mail@example.com" : null,
  hasPassword: !securityFlags.noPassword,
  emailDeliveryAvailable: !securityFlags.emailDeliveryPaused,
  emailQuotaPaused: securityFlags.emailDeliveryPaused,
  authMethodCount: (securityFlags.noPassword ? 0 : 1) + (securityFlags.noPasskey ? 0 : 1) + 1,
}));
const simulatedSecurityGroups = computed(() =>
  accountSecurityNotices({
    security: simulatedSecurity.value,
    passkeys: securityFlags.noPasskey ? [] : [{ id: "pk-1" }],
    identities: [
      {
        provider: "github",
        linked: true,
        refreshExpires: true,
        authorized: !securityFlags.expiredGithub,
      },
    ],
    adminEmailRequired: securityFlags.adminEmailRequired,
  }),
);

function handleSecurityAction(action) {
  toast.info(`安全提示操作回调：${action}`);
}
</script>
