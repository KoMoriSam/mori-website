<template>
  <div class="divide-y divide-base-300/70">
    <!-- 社交主页 -->
    <div class="grid gap-2.5 pb-4 sm:gap-4 sm:pb-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div class="space-y-1">
        <h3 class="font-serif text-base font-semibold">
          {{ t("admin.socialGroups.profiles") }}
        </h3>
      </div>
      <ul class="list min-w-0 divide-y divide-base-300/60">
        <li
          v-for="key in socialKeys"
          :key="key"
          class="py-2.5 first:pt-0 last:pb-0 sm:py-3.5"
        >
          <div class="flex items-center gap-3">
            <span
              class="grid size-9 shrink-0 place-items-center rounded-field transition-colors"
              :class="
                socials[key].enabled
                  ? 'bg-base-200/80 text-base-content'
                  : 'bg-base-200/40 text-base-content/40'
              "
            >
              <i
                :class="icons[key]"
                class="text-lg leading-none"
                aria-hidden="true"
              ></i>
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="truncate text-sm font-medium"
                  :class="{ 'text-base-content/55': !socials[key].enabled }"
                >
                  {{ labels[key] }}
                </span>
                <span
                  class="badge badge-sm"
                  :class="
                    socials[key].enabled
                      ? 'badge-soft badge-success'
                      : 'badge-ghost'
                  "
                >
                  {{
                    t(
                      socials[key].enabled
                        ? "admin.statusOn"
                        : "admin.statusOff",
                    )
                  }}
                </span>
              </div>
            </div>
            <input
              v-model="socials[key].enabled"
              type="checkbox"
              class="toggle toggle-primary shrink-0"
              :aria-label="labels[key]"
            />
          </div>
          <div
            v-if="socials[key].enabled"
            class="mt-2 flex items-start gap-2 sm:mt-2.5 sm:ps-12"
          >
            <div class="min-w-0 flex-1">
              <label class="input validator w-full">
                <span class="label font-mono">https://</span>
                <input
                  :value="stripHttpsPrefix(socials[key].href)"
                  type="text"
                  inputmode="url"
                  :pattern="HTTPS_HOST_PATTERN"
                  :aria-label="labels[key]"
                  :placeholder="placeholders[key]"
                  maxlength="2048"
                  @input="
                    socials[key].href = applyHttpsPrefix($event.target.value)
                  "
                />
              </label>
              <p class="validator-hint hidden">{{ t("admin.urlHint") }}</p>
            </div>
            <a
              v-if="/^https?:\/\//i.test(socials[key].href)"
              :href="socials[key].href"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-square shrink-0"
              :aria-label="t('admin.openLink') + ' · ' + labels[key]"
              :title="t('admin.openLink')"
            >
              <i class="ri-external-link-line text-base" aria-hidden="true"></i>
            </a>
          </div>
        </li>
      </ul>
    </div>

    <!-- 联系与反馈邮箱 -->
    <div class="grid gap-2.5 py-4 sm:gap-4 sm:py-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div class="space-y-1">
        <h3 class="font-serif text-base font-semibold">
          {{ t("admin.socialGroups.emails") }}
        </h3>
      </div>
      <ul class="list min-w-0 divide-y divide-base-300/60">
        <li
          v-for="key in emailChannelKeys"
          :key="key"
          class="py-2.5 first:pt-0 last:pb-0 sm:py-3.5"
        >
          <div class="flex items-center gap-3">
            <span
              class="grid size-9 shrink-0 place-items-center rounded-field transition-colors"
              :class="
                emails[key].enabled
                  ? 'bg-base-200/80 text-base-content'
                  : 'bg-base-200/40 text-base-content/40'
              "
            >
              <i
                :class="emailIcons[key]"
                class="text-lg leading-none"
                aria-hidden="true"
              ></i>
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="truncate text-sm font-medium"
                  :class="{ 'text-base-content/55': !emails[key].enabled }"
                >
                  {{ emailLabels[key] }}
                </span>
                <span
                  class="badge badge-sm"
                  :class="
                    emails[key].enabled
                      ? 'badge-soft badge-success'
                      : 'badge-ghost'
                  "
                >
                  {{
                    t(
                      emails[key].enabled
                        ? "admin.statusOn"
                        : "admin.statusOff",
                    )
                  }}
                </span>
              </div>
            </div>
            <input
              v-model="emails[key].enabled"
              type="checkbox"
              class="toggle toggle-primary shrink-0"
              :aria-label="emailLabels[key]"
            />
          </div>
          <div
            v-if="emails[key].enabled"
            class="mt-2 sm:mt-2.5 sm:ps-12"
          >
            <label class="input validator w-full">
              <span class="label font-mono">mailto:</span>
              <input
                v-model.trim="emails[key].address"
                type="email"
                :aria-label="emailLabels[key]"
                :placeholder="emailPlaceholders[key]"
                maxlength="320"
              />
            </label>
            <p class="validator-hint hidden">{{ t("admin.emailHint") }}</p>
          </div>
        </li>
      </ul>
    </div>

    <!-- 微信联系 -->
    <div class="grid gap-2.5 pt-4 sm:gap-4 sm:pt-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
      <div class="hidden space-y-1 lg:block">
        <div class="flex items-center gap-2">
          <h3 class="font-serif text-base font-semibold">
            {{ t("admin.wechat") }}
          </h3>
          <span
            class="badge badge-sm"
            :class="wechat.enabled ? 'badge-soft badge-success' : 'badge-ghost'"
          >
            {{ t(wechat.enabled ? "admin.statusOn" : "admin.statusOff") }}
          </span>
        </div>
      </div>
      <div class="min-w-0 space-y-2.5 sm:space-y-3">
        <div class="flex items-center gap-3">
          <span
            class="grid size-9 shrink-0 place-items-center rounded-field transition-colors"
            :class="
              wechat.enabled
                ? 'bg-base-200/80 text-base-content'
                : 'bg-base-200/40 text-base-content/40'
            "
          >
            <i
              class="ri-wechat-line text-lg leading-none"
              aria-hidden="true"
            ></i>
          </span>
          <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span class="truncate text-sm font-medium">{{
              t("admin.wechat")
            }}</span>
            <span
              class="badge badge-sm lg:hidden"
              :class="wechat.enabled ? 'badge-soft badge-success' : 'badge-ghost'"
            >
              {{ t(wechat.enabled ? "admin.statusOn" : "admin.statusOff") }}
            </span>
          </div>
          <input
            v-model="wechat.enabled"
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :aria-label="t('admin.wechat')"
          />
        </div>
        <div v-if="wechat.enabled" class="sm:ps-12">
          <label class="input w-full">
            <span class="label">{{ t("admin.wechatHint") }}</span>
            <input
              v-model.trim="wechat.hint"
              maxlength="200"
              :aria-label="t('admin.wechatHint')"
              :placeholder="t('admin.wechatHintPlaceholder')"
            />
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  stripHttpsPrefix,
} from "@/core/utils/prefix-input";
import { emailChannelKeys, socialKeys } from "../../../../shared/site-config.js";

const { t } = useLocale();
const socials = defineModel({ type: Object, required: true });
const emails = defineModel("emails", { type: Object, required: true });
const wechat = defineModel("wechat", { type: Object, required: true });
const icons = {
  github: "ri-github-fill",
  bilibili: "ri-bilibili-line",
  weibo: "ri-weibo-fill",
  qq: "ri-qq-line",
};
const placeholders = {
  github: "github.com/username",
  bilibili: "space.bilibili.com/...",
  weibo: "weibo.com/u/...",
  qq: "qm.qq.com/...",
};
const labels = computed(() => ({
  github: "GitHub",
  bilibili: "Bilibili",
  weibo: t("admin.weibo"),
  qq: "QQ",
}));
const emailIcons = {
  contact: "ri-mail-line",
  feedback: "ri-feedback-line",
  issue: "ri-bug-line",
  security: "ri-shield-keyhole-line",
  copyright: "ri-copyright-line",
};
const emailPlaceholders = {
  contact: "contact@komori.cc",
  feedback: "feedback@komori.cc",
  issue: "issue@komori.cc",
  security: "security@komori.cc",
  copyright: "copyright@komori.cc",
};
const emailLabels = computed(() => ({
  contact: t("admin.emailChannels.contact"),
  feedback: t("admin.emailChannels.feedback"),
  issue: t("admin.emailChannels.issue"),
  security: t("admin.emailChannels.security"),
  copyright: t("admin.emailChannels.copyright"),
}));
</script>
