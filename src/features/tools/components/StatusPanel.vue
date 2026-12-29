<template>
  <section class="not-prose w-auto">
    <!-- 搜索栏 -->
    <fieldset
      class="fieldset bg-base-200/60 border-base-300 rounded-box border w-full p-3 sm:p-5 mb-4 sm:mb-6"
    >
      <legend class="fieldset-legend">{{ translate('server.lookupTitle') }}</legend>
      <div class="join">
        <div class="flex-1 grid w-full">
          <label class="input validator w-full join-item [grid-row:1]">
            <i class="ri-server-line"></i>
            <input
              v-model="serverAddress"
              type="text"
              :placeholder="`${defaultServer}`"
              pattern="^(?:[a-zA-Z0-9](?:[a-zA-Z0-9\-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}(?::\d{1,5})?$|^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$"
              :title="translate('server.addressHint')"
              @keydown.enter="fetchInfo"
            />
            <Tooltip placement="bottom" align="start" as="button" trigger-class="inline-flex"
              class="btn btn-ghost btn-xs btn-square -mr-1"
              :text="translate('common.actions.paste')" :aria-label="translate('common.actions.paste')"
              @click.prevent="pasteAndFetch"
            >
              <i class="ri-clipboard-line"></i>
            </Tooltip>
          </label>
          <p class="label label-hint [grid-area:2/1]">
            <i class="ri-information-line"></i>
            <span class="text-rotate">
              <span>
                <span>{{ translate('server.addressRequired') }}</span>
                <span>{{ translate('server.portHint') }}</span>
              </span>
            </span>
          </p>
          <p
            class="validator-hint [grid-area:2/1] mt-0 text-nowrap! inline-flex! gap-1.5! items-center!"
          >
            <i class="ri-error-warning-line"></i>
            <span class="text-rotate">
              <span>
                <span>{{ translate('server.invalidAddress') }}</span>
                <span>{{ translate('server.placeholder') }}</span>
              </span>
            </span>
          </p>
        </div>
        <button
          class="btn btn-primary sm:flex-shrink-0 sm:w-auto join-item"
          @click="fetchInfo"
          :disabled="loading"
        >
          <span class="flex gap-1 items-center">
            <span
              v-if="loading"
              class="loading loading-spinner loading-xs"
            ></span>
            <i v-else class="ri-search-line w-4"></i>{{ translate('server.check') }}
          </span>
        </button>
      </div>
    </fieldset>

    <!-- 服务器信息卡片网格 -->
    <section
      v-if="serverInfo"
      class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
      :aria-label="translate('server.cardLabel')"
    >
      <!-- 卡片：服务器 -->
      <article
        class="rounded-box bg-base-200/60 text-base-content border border-base-300 p-3.5 sm:p-5 flex flex-col items-center gap-2"
      >
        <h3
          class="text-sm text-base-content/75 flex items-center gap-2 self-start"
        >
          <i class="ri-hard-drive-3-line"></i>
          {{ translate('server.server') }}
        </h3>
        <Tooltip
          placement="bottom"
          align="start"
          v-if="serverInfo.logo && !logoFailed"
          :text="translate('server.logo')"
          trigger-class="block"
          class="size-16"
        >
          <img
            :key="logoRenderKey"
            :ref="bindLogoRef"
            v-bind="logoAttrs"
            :alt="translate('server.logoLabel')"
            class="mask mask-squircle size-16 object-cover transition-opacity duration-300 motion-reduce:transition-none"
            :class="logoRevealed ? 'opacity-100' : 'opacity-0'"
          />
        </Tooltip>
        <Tooltip placement="bottom" align="start" as="div"
          v-else
          class="w-16 h-16"
          trigger-class="block"
          :text="serverInfo.logo ? translate('server.logo') : translate('server.offline')"
          :aria-label="serverInfo.logo ? translate('server.logo') : translate('server.offline')"
        >
          <span class="mask mask-squircle size-full bg-base-300 flex items-center justify-center"><i class="ri-server-fill text-3xl text-base-content/40"></i></span>
        </Tooltip>
        <p class="text-sm text-base-content/75">
          <i class="ri-map-pin-line"></i>
          {{ serverInfo.city }}
        </p>
      </article>

      <!-- 卡片：当前状态 -->
      <article
        class="rounded-box bg-base-200/60 text-base-content border border-base-300 p-3.5 sm:p-5 flex flex-col gap-2"
      >
        <h3 class="text-sm text-base-content/75 flex items-center gap-2">
          <div
            v-if="serverInfo.ping === null"
            class="inline-grid *:[grid-area:1/1]"
          >
            <div class="status status-error animate-ping"></div>
            <div class="status status-error"></div>
          </div>
          <div v-else class="inline-grid *:[grid-area:1/1]">
            <div class="status status-success animate-ping"></div>
            <div class="status status-success"></div>
          </div>
          {{ translate('server.status') }}
        </h3>
        <p class="text-2xl font-bold my-1.5 sm:my-3">
          {{ serverInfo.ping === null ? translate('server.offlineOrNotFound') : translate('server.online') }}
        </p>
        <p class="text-rotate text-sm text-base-content/75">
          <span>
            <span>
              <i class="ri-link"></i>
              {{ queriedAddress }}
            </span>
            <span v-if="serverInfo.ping === null">
              <i class="ri-information-line"></i>
              {{ translate('server.offlineHint') }}
            </span>
            <span v-else>
              <i class="ri-information-line"></i>
              {{ serverInfo.version }}
            </span>
          </span>
        </p>
      </article>

      <!-- 卡片：在线人数 -->
      <article
        v-if="serverInfo.ping !== null"
        class="rounded-box bg-base-200/60 text-base-content border border-base-300 p-3.5 sm:p-5 flex flex-col gap-2"
      >
        <h3 class="text-sm text-base-content/75 flex items-center gap-2">
          <i class="ri-user-3-line"></i>
          {{ translate('server.players') }}
        </h3>
        <p class="text-2xl font-bold my-1.5 sm:my-3">
          {{ serverInfo.p }} / {{ serverInfo.mp }}
        </p>
        <p class="text-sm text-base-content/75">
          <span
            class="badge badge-sm badge-error"
            v-if="serverInfo.p / serverInfo.mp >= 0.75"
          >
            {{ translate('server.busy') }}
          </span>
          <span
            class="badge badge-sm badge-warning"
            v-else-if="serverInfo.p / serverInfo.mp >= 0.4"
          >
            {{ translate('server.active') }}
          </span>
          <span class="badge badge-sm badge-success" v-else>{{ translate('server.quiet') }}</span>
        </p>
      </article>

      <!-- 卡片：网络延迟 -->
      <article
        v-if="serverInfo.ping !== null"
        class="rounded-box bg-base-200/60 text-base-content border border-base-300 p-3.5 sm:p-5 flex flex-col gap-2"
      >
        <h3 class="text-sm text-base-content/75 flex items-center gap-2">
          <i class="ri-timer-line"></i>
          {{ translate('server.latency') }}
        </h3>
        <p class="text-2xl font-bold my-1.5 sm:my-3">{{ serverInfo.ping }} ms</p>
        <p class="text-sm text-base-content/75">
          <span
            class="badge badge-sm badge-error"
            v-if="serverInfo.ping > 200 || serverInfo.ping === null"
          >
            {{ translate('server.high') }}
          </span>
          <span
            class="badge badge-sm badge-warning"
            v-else-if="serverInfo.ping > 100"
          >
            {{ translate('server.medium') }}
          </span>
          <span class="badge badge-sm badge-success" v-else>{{ translate('server.low') }}</span>
        </p>
      </article>
    </section>

    <section
      v-else
      class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 motion-reduce:[&_.skeleton]:animate-none"
      role="status"
      aria-busy="true"
      :aria-label="translate('common.navigationStatus.loading')"
    >
      <article
        class="rounded-box bg-base-200/60 border border-base-300 p-3.5 sm:p-5 flex flex-col items-center gap-2"
        aria-hidden="true"
      >
        <span class="skeleton h-4 w-20 self-start"></span>
        <span class="skeleton mask mask-squircle size-16"></span>
        <span class="skeleton h-4 w-24"></span>
      </article>
      <article
        v-for="index in 3"
        :key="index"
        class="rounded-box bg-base-200/60 border border-base-300 p-3.5 sm:p-5 flex flex-col gap-2"
        aria-hidden="true"
      >
        <span class="skeleton h-4 w-24"></span>
        <span class="skeleton h-8 w-28 my-1.5 sm:my-3"></span>
        <span class="skeleton h-4 w-32"></span>
      </article>
    </section>
  </section>
</template>

<script setup>
import Tooltip from "@/ui/display/Tooltip.vue";

import { useLocale } from '@/i18n';
const { t: translate } = useLocale();

import { computed, ref, onMounted } from "vue";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useServerApi } from "@/features/tools/composables/useServerApi";
import { useToast } from "@/core/composables/useToast";
import { useImageLoad } from "@/core/composables/useImageLoad";
const { getServerInfo, defaultServer } = useServerApi();
const siteConfig = useSiteConfigStore();
const toast = useToast();

const serverAddress = ref("");
const queriedAddress = ref("");
const serverInfo = ref(null);
const loading = ref(false);
const serverLogoSrc = computed(() => serverInfo.value?.logo || "");
const {
  isError: logoFailed,
  revealed: logoRevealed,
  imageAttrs: logoAttrs,
  bindImageRef: bindLogoRef,
  renderKey: logoRenderKey,
} = useImageLoad(serverLogoSrc, {
  responsive: false,
  retryable: false,
});

const pasteFromClipboard = async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      serverAddress.value = text.trim();
    } else {
      toast.info(translate('server.clipboardEmpty'));
    }
  } catch (e) {
    console.error("无法读取剪贴板:", e);
    toast.error(translate('server.pasteFailed'));
  }
};

const pasteAndFetch = async () => {
  await pasteFromClipboard();
  if (!serverAddress.value) return;
  fetchInfo();
};

const fetchInfo = async () => {
  const address = serverAddress.value || defaultServer.value;
  if (!address) return;
  loading.value = true;
  try {
    const data = await getServerInfo(address);
    if (!data || Array.isArray(data) || !("ping" in data)) {
      toast.error(translate('server.noData'));
      return;
    }
    if (data.error) {
      toast.error(data.error);
      return;
    }
    queriedAddress.value = address;
    serverInfo.value = data;
  } catch (e) {
    console.error(e);
    toast.error(translate('server.lookupFailed'));
  } finally {
    loading.value = false;
  }
};

onMounted(async () => {
  const isPrerenderBot = /HeadlessChrome|Prerender/i.test(navigator.userAgent);
  if (isPrerenderBot) return;
  await siteConfig.load();
  if (!loading.value && !serverInfo.value && defaultServer.value) void fetchInfo();
});
</script>
