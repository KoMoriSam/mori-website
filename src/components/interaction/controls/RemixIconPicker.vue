<template>
  <div class="min-w-0">
    <span v-if="showLabel" class="label">{{ label || translate("common.iconPicker.label") }}</span>
    <button
      class="select max-sm:select-sm w-full justify-start font-normal"
      :popovertarget="popoverId"
      :style="{ anchorName }"
      type="button"
      :disabled="disabled"
    >
      <i :class="selectedIcon" class="text-lg" aria-hidden="true"></i>
      <span class="truncate">{{ selectedIcon }}</span>
    </button>
    <div
      :id="popoverId"
      ref="iconPicker"
      popover
      class="dropdown dropdown-end z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
      :style="{ positionAnchor: anchorName }"
      @keydown.esc="closeIconPicker"
    >
      <div class="mb-2 grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
        <input
          v-model.trim="iconSearch"
          class="input input-sm w-full"
          type="search"
          :placeholder="translate('common.iconPicker.search')"
          :aria-label="translate('common.iconPicker.searchLabel')"
        />
        <select
          v-model="remixIconCategory"
          class="select select-sm w-full"
          :aria-label="translate('common.iconPicker.categories')"
        >
          <option value="all">
            {{ translate("common.iconPicker.allCategories") }}
          </option>
          <option
            v-for="category in remixIconCategories"
            :key="category.value"
            :value="category.value"
          >
            {{ category.label }}
          </option>
        </select>
      </div>
      <ScrollableContainer v-if="filteredRemixIcons.length">
        <div
          class="grid max-h-52 grid-cols-6 gap-1 overflow-x-hidden overflow-y-auto overscroll-contain"
          role="listbox"
          :aria-label="translate('common.iconPicker.icons')"
        >
          <Tooltip
            v-for="(icon, index) in filteredRemixIcons"
            :key="icon"
            as="button"
            trigger-class="inline-flex"
            adaptive
            placement="top"
            content-class="max-w-48 sm:max-w-80"
            :text="icon"
            :align="
              index % 6 === 0 ? 'start' : index % 6 === 5 ? 'end' : 'center'
            "
            class="btn btn-ghost btn-square btn-sm"
            :class="selectedIcon === icon ? 'btn-active' : ''"
            type="button"
            role="option"
            :aria-selected="selectedIcon === icon"
            :aria-label="icon"
            @click="selectRemixIcon(icon)"
          >
            <i :class="icon" class="text-lg" aria-hidden="true"></i>
          </Tooltip>
        </div>
      </ScrollableContainer>
      <p v-else class="py-4 text-center text-sm text-base-content/55">
        {{ translate("common.iconPicker.noMatches") }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, useId } from "vue";
import Tooltip from "@/components/display/Tooltip.vue";
import ScrollableContainer from "@/components/layout/ScrollableContainer.vue";
import remixIconTags from "@/data/remixicon-tags.json";
import { useLocale } from "@/i18n";
import { walkDocumentStyleRules } from "@/utils/dom/stylesheets";

const DEFAULT_FEATURED_ICONS = [
  "ri-image-line",
  "ri-copyright-line",
  "ri-leaf-line",
  "ri-sparkling-2-line",
  "ri-star-line",
  "ri-heart-line",
  "ri-camera-line",
  "ri-brush-line",
  "ri-pencil-line",
  "ri-at-line",
  "ri-global-line",
  "ri-shield-check-line",
];

const REMIX_ICON_CATEGORY_META = {
  Arrows: "common.iconPicker.groups.arrows",
  Buildings: "common.iconPicker.groups.buildings",
  Business: "common.iconPicker.groups.business",
  Communication: "common.iconPicker.groups.communication",
  Design: "common.iconPicker.groups.design",
  Development: "common.iconPicker.groups.development",
  Device: "common.iconPicker.groups.devices",
  Document: "common.documents",
  Editor: "common.iconPicker.groups.editing",
  Finance: "common.iconPicker.groups.finance",
  Food: "common.iconPicker.groups.foodDrink",
  "Game & Sports": "common.iconPicker.groups.gamesSports",
  "Health & Medical": "common.iconPicker.groups.healthMedical",
  Logos: "common.iconPicker.groups.brandLogos",
  Map: "common.iconPicker.groups.maps",
  Media: "common.iconPicker.groups.media",
  System: "common.iconPicker.groups.system",
  "User & Faces": "common.iconPicker.groups.usersEmoji",
  Weather: "common.iconPicker.groups.weather",
  Others: "common.iconPicker.groups.other",
};

const REMIX_ICON_TAG_INDEX = new Map();
for (const [category, icons] of Object.entries(remixIconTags)) {
  for (const [name, keywords] of Object.entries(icons)) {
    REMIX_ICON_TAG_INDEX.set(name, {
      category,
      keywords: keywords.toLocaleLowerCase(),
    });
  }
}

const selectedIcon = defineModel({ type: String, required: true });

const props = defineProps({
  disabled: { type: Boolean, default: false },
  showLabel: { type: Boolean, default: true },
  label: { type: String, default: "" },
  featuredIcons: { type: Array, default: null },
});

const { t: translate } = useLocale();
const componentId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const popoverId = `remix-icon-picker-${componentId}`;
const anchorName = `--${popoverId}`;

const iconPicker = ref(null);
const iconSearch = ref("");
const remixIconCategory = ref("all");
const featuredList = computed(() => props.featuredIcons?.length ? props.featuredIcons : DEFAULT_FEATURED_ICONS);
const remixIcons = ref([...featuredList.value]);

const remixIconCategories = computed(() =>
  Object.keys(remixIconTags).map((value) => ({
    value,
    label: REMIX_ICON_CATEGORY_META[value]
      ? translate(REMIX_ICON_CATEGORY_META[value])
      : value,
  })),
);

const remixIconCatalog = computed(() =>
  remixIcons.value.map((icon) => {
    const name = icon.slice(3);
    const baseName = name.replace(/-(?:line|fill)$/, "");
    const metadata = REMIX_ICON_TAG_INDEX.get(baseName);
    return {
      icon,
      category: metadata?.category || "Others",
      searchText: `${name},${baseName},${metadata?.keywords || ""}`,
    };
  }),
);

const filteredRemixIcons = computed(() => {
  const query = iconSearch.value
    .toLocaleLowerCase()
    .replace(/^ri-/, "")
    .trim();
  if (!query && remixIconCategory.value === "all") return featuredList.value;
  const terms = query.split(/\s+/).filter(Boolean);
  return remixIconCatalog.value
    .filter(
      ({ category, searchText }) =>
        (remixIconCategory.value === "all" ||
          category === remixIconCategory.value) &&
        terms.every((term) => searchText.includes(term)),
    )
    .map(({ icon }) => icon)
    .slice(0, 72);
});

function collectRemixIcons() {
  const names = new Set([...DEFAULT_FEATURED_ICONS, ...featuredList.value]);
  walkDocumentStyleRules((rule) => {
    for (const match of (rule.selectorText || "").matchAll(
      /\.ri-([\w-]+):{1,2}before/g,
    )) {
      names.add(`ri-${match[1]}`);
    }
  });
  remixIcons.value = [...names].sort((a, b) => a.localeCompare(b));
}

function closeIconPicker() {
  if (iconPicker.value?.matches(":popover-open")) {
    iconPicker.value.hidePopover();
  }
}

function selectRemixIcon(icon) {
  selectedIcon.value = icon;
  iconSearch.value = "";
  closeIconPicker();
}

onMounted(() => {
  collectRemixIcons();
});
</script>
