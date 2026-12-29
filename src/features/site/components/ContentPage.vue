<template>
  <main
    ref="mainElement"
    class="mx-auto w-full max-w-7xl flex-1 md:px-12 md:pt-4 md:pb-8 lg:px-16 xl:px-20"
    :class="[
      showHeader ? 'px-4 pt-2 pb-4 sm:px-6 sm:pt-3 sm:pb-6' : 'px-6 pt-3 pb-6',
      fillHeight
        ? 'flex h-full min-h-0 flex-col overflow-hidden max-lg:pb-0 max-sm:px-4'
        : '',
      viewportSection ? 'viewport-section' : '',
    ]"
    :aria-labelledby="showHeader ? titleId : undefined"
  >
    <nav
      v-if="showHeader && crumbs.length && !compactHeader && !hideNav"
      class="flex min-w-0 items-center gap-1.5"
      :aria-label="translate('common.page.breadcrumb')"
    >
      <Tooltip v-if="parent" :text="translate('common.page.backToParent')">
        <button
          type="button"
          class="btn btn-ghost btn-xs btn-circle shrink-0"
          @click="goToParent"
          :aria-label="translate('common.page.backToParent')"
        >
          <i class="ri-arrow-left-line text-base" aria-hidden="true"></i>
        </button>
      </Tooltip>
      <div class="breadcrumbs min-w-0 flex-1 py-1 text-xs md:py-2 md:text-sm">
        <ul>
          <li v-for="(crumb, index) in crumbs" :key="crumb.path">
            <router-link v-if="crumb.to" :to="crumb.to">
              {{ crumb.label }}
            </router-link>
            <span
              v-else
              class="text-base-content/50 italic font-light"
              :aria-current="index === crumbs.length - 1 ? 'page' : undefined"
            >
              {{ crumb.label }}
            </span>
          </li>
        </ul>
      </div>
    </nav>
    <header
      v-if="showHeader"
      :class="[
        compactHeader ? 'mb-2 lg:mb-3' : 'mb-3.5 md:mb-6',
        fillHeight ? 'shrink-0' : '',
      ]"
    >
      <section
        class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 md:flex-nowrap md:gap-4"
        :class="
          compactHeader ? 'max-lg:flex-nowrap max-lg:gap-2' : 'md:items-end'
        "
      >
        <hgroup
          class="min-w-0 md:max-w-3xl md:flex-1"
          :class="compactHeader ? 'flex-1' : 'max-md:contents'"
        >
          <div
            class="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 md:gap-x-3 md:gap-y-1"
            :class="
              compactHeader ? 'sr-only' : 'order-1 w-full md:order-0 md:w-auto'
            "
          >
            <h1
              :id="titleId"
              class="min-w-0 font-serif text-2xl leading-tight font-bold md:text-4xl text-balance wrap-anywhere"
              :class="{ 'w-full': $slots.title }"
            >
              <slot name="title">{{ title }}</slot>
            </h1>

            <span
              v-if="$slots.eyebrow || (showMeta && eyebrow)"
              class="text-xs font-medium tracking-wide text-base-content/45"
            >
              <slot name="eyebrow">{{ eyebrow }}</slot>
            </span>
          </div>

          <div
            v-if="$slots.meta"
            class="flex max-w-full flex-wrap items-center text-xs text-base-content/60 md:text-sm"
            :class="
              compactHeader
                ? 'min-w-0 flex-1 shrink gap-x-3 gap-y-1'
                : [
                    actionsFirst
                      ? 'order-3 w-full'
                      : actionsEnd
                        ? 'order-2'
                        : 'order-2 w-full',
                    'min-w-0 gap-x-3 gap-y-1 md:order-0 md:mt-3 md:w-auto md:gap-x-5 md:gap-y-2',
                  ]
            "
            :aria-label="metasLabel || undefined"
          >
            <slot name="meta"></slot>
          </div>

          <p
            v-if="$slots.description || (showMeta && description)"
            class="w-full text-sm leading-relaxed text-pretty text-base-content/70 md:mt-3 md:w-auto md:text-base"
            :class="compactHeader ? 'hidden' : 'order-4 md:order-0'"
          >
            <slot name="description">{{ description }}</slot>
          </p>
        </hgroup>

        <aside
          v-if="$slots.actions"
          class="flex max-w-full shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 md:shrink md:gap-x-5 md:gap-y-2"
          :class="[
            actionsEnd ? 'ml-auto justify-end' : '',
            compactHeader
              ? 'max-lg:flex-nowrap max-lg:shrink-0 max-lg:gap-1'
              : actionsFirst
                ? 'order-2 w-full md:order-0 md:w-auto'
                : 'order-3 md:order-0',
          ]"
          :aria-label="translate('common.page.actions')"
        >
          <slot name="actions"></slot>
        </aside>
      </section>
      <div v-if="$slots['header-notice']" class="mt-2">
        <slot name="header-notice"></slot>
      </div>
    </header>

    <slot></slot>
  </main>
  <Footer v-if="showFooter" :class="hideMobileFooter ? 'hidden lg:grid' : ''" />
</template>

<script setup>
import { useLocale } from "@/i18n";
const { t: translate } = useLocale();

import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import Tooltip from "@/ui/display/Tooltip.vue";
import Footer from "@/features/site/components/Footer.vue";

const mainElement = ref(null);
defineExpose({ mainElement });

const route = useRoute();
const router = useRouter();

defineProps({
  fillHeight: {
    type: Boolean,
    default: false,
  },
  eyebrow: {
    type: String,
    default: "",
  },
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    default: "",
  },
  showMeta: {
    type: Boolean,
    default: false,
  },
  titleId: {
    type: String,
    default: "page-title",
  },
  showHeader: {
    type: Boolean,
    default: true,
  },
  viewportSection: {
    type: Boolean,
    default: false,
  },
  showFooter: {
    type: Boolean,
    default: true,
  },
  compactHeader: {
    type: Boolean,
    default: false,
  },
  hideNav: {
    type: Boolean,
    default: false,
  },
  hideMobileFooter: {
    type: Boolean,
    default: false,
  },
  actionsFirst: {
    type: Boolean,
    default: false,
  },
  actionsEnd: {
    type: Boolean,
    default: false,
  },
  metasLabel: {
    type: String,
    required: false,
    default: "",
  },
});

function sameRouteParam(current, candidate) {
  if (!candidate || (Array.isArray(candidate) && candidate.length === 0)) {
    return true;
  }
  if (Array.isArray(candidate)) {
    return (
      Array.isArray(current) &&
      current.length === candidate.length &&
      candidate.every((item, index) => current[index] === item)
    );
  }
  return current === candidate;
}

/**
 * 根据当前路由自动生成面包屑。
 *
 * 规则：
 * - 首页（/）不显示面包屑；
 * - 面包屑始终以「主页」开头；
 * - 每个层级通过 router.resolve 按路径前缀匹配到对应路由记录，
 *   显示实际路径段，仅当命中的动态参数与当前路由一致时才生成可点击链接；
 * - 最后一层为当前页，不可点击。
 */
const crumbs = computed(() => {
  if (route.path === "/") return [];

  const segments = route.path.split("/").filter(Boolean);
  const result = [{ path: "/", label: "home", to: { name: "home" } }];

  let cumulativePath = "";
  segments.forEach((segment, index) => {
    cumulativePath += `/${segment}`;
    const isLeaf = index === segments.length - 1;

    const resolved = router.resolve(cumulativePath);
    const paramEntries = Object.entries(resolved.params);
    const hasMatchingParams = paramEntries.every(([key, value]) =>
      sameRouteParam(route.params[key], value),
    );
    const isRealRoute =
      Boolean(resolved.name) &&
      resolved.name !== "NotFound" &&
      hasMatchingParams;

    const label = decodeURIComponent(segment);

    result.push({
      path: cumulativePath,
      label,
      to:
        isLeaf || !isRealRoute
          ? undefined
          : {
              name: resolved.name,
              ...(paramEntries.length > 0 && { params: resolved.params }),
              ...(route.meta.blogList && { query: route.query }),
            },
    });
  });

  return result;
});

const parent = computed(() => {
  if (crumbs.value.length < 2) return null;
  if (route.meta.sectionNav && crumbs.value.length > 2) return null;
  if (route.meta.blogList) return crumbs.value[0].to;
  for (let index = crumbs.value.length - 2; index >= 0; index--) {
    if (crumbs.value[index].to) return crumbs.value[index].to;
  }
  return null;
});

function goToParent() {
  const target = parent.value;
  if (!target) return;
  const previous = router.options.history.state?.back;
  if (typeof previous === "string") {
    const resolved = router.resolve(previous);
    const targetResolved = router.resolve(target);
    if (resolved.path === targetResolved.path && resolved.path !== route.path) {
      router.back();
      return;
    }
  }
  void router.push(target);
}
</script>
