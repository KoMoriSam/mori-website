<template>
  <div>
    <p v-if="!projects.length" class="mb-3 text-sm text-base-content/65">
      {{ t("admin.empty") }}
    </p>
    <div v-if="projects.length" class="join join-vertical w-full">
      <details
        v-for="(project, index) in projects"
        :key="project.key"
        :data-project-key="project.key"
        :open="expanded.has(project.key)"
        class="collapse collapse-arrow join-item border border-base-300 bg-base-100"
        @toggle="onToggle(project.key, $event.target.open)"
      >
        <summary class="collapse-title flex items-center gap-3">
          <span
            class="grid size-9 shrink-0 place-items-center rounded-field transition-colors"
            :class="
              project.enabled
                ? 'bg-base-200/80 text-primary'
                : 'bg-base-200/40 text-base-content/40'
            "
          >
            <i
              :class="project.icon"
              class="text-lg leading-none"
              aria-hidden="true"
            ></i>
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-2">
              <span
                class="wrap-anywhere text-sm font-medium"
                :class="{ 'text-base-content/55': !project.enabled }"
              >
                {{ project.name || t("admin.newProject") }}
              </span>
              <span
                v-if="!project.enabled"
                class="badge badge-ghost badge-sm"
                >{{ t("admin.statusHidden") }}</span
              >
              <span
                v-if="targetPreview(project)"
                class="badge badge-soft badge-sm max-w-44 truncate font-mono"
              >
                {{ targetPreview(project) }}
              </span>
            </span>
            <span
              v-if="project.category"
              class="block wrap-anywhere text-xs font-normal text-base-content/60"
            >
              {{ project.category }}
            </span>
          </span>
          <div
            class="flex shrink-0 items-center gap-1"
            @click.stop
            @keydown.stop
          >
            <input
              v-model="project.enabled"
              type="checkbox"
              class="toggle toggle-primary toggle-sm"
              :aria-label="
                t('admin.enabled') +
                ' · ' +
                (project.name || t('admin.newProject'))
              "
              @click.stop
            />
            <Tooltip placement="top" :text="t('admin.up')">
              <button
                type="button"
                class="btn btn-ghost btn-square btn-sm"
                :disabled="index === 0"
                :aria-label="t('admin.up')"
                @click.prevent="move(index, -1)"
              >
                <i class="ri-arrow-up-line text-base" aria-hidden="true"></i>
              </button>
            </Tooltip>
            <Tooltip placement="top" :text="t('admin.down')">
              <button
                type="button"
                class="btn btn-ghost btn-square btn-sm"
                :disabled="index === projects.length - 1"
                :aria-label="t('admin.down')"
                @click.prevent="move(index, 1)"
              >
                <i class="ri-arrow-down-line text-base" aria-hidden="true"></i>
              </button>
            </Tooltip>
          </div>
        </summary>

        <div class="collapse-content">
          <div class="space-y-5 border-t border-base-300/70 pt-4">
            <!-- 1. 迷你卡片实时预览 -->
            <div class="space-y-1.5">
              <p class="text-xs font-medium text-base-content/60">
                {{ t("admin.livePreview") }}
              </p>
              <div
                class="flex items-start gap-3 rounded-box border border-base-300/80 bg-base-200/35 p-3"
              >
                <span
                  class="grid size-11 shrink-0 place-items-center rounded-field bg-base-100 text-2xl text-primary"
                >
                  <i :class="project.icon" aria-hidden="true"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-serif text-sm font-semibold">{{
                      project.name || t("admin.newProject")
                    }}</span>
                    <span
                      v-if="project.meta"
                      class="badge badge-ghost badge-xs"
                      >{{ project.meta }}</span
                    >
                  </div>
                  <p class="mt-0.5 line-clamp-2 text-xs text-base-content/65">
                    {{ project.description || t("admin.projectPreviewEmpty") }}
                  </p>
                </div>
                <i
                  :class="
                    modeOf(project) === 'external'
                      ? 'ri-external-link-line'
                      : 'ri-arrow-right-line'
                  "
                  class="mt-1 shrink-0 text-base text-base-content/45"
                  aria-hidden="true"
                ></i>
              </div>
            </div>

            <!-- 2. 基础外观（核心信息） -->
            <div class="grid gap-3 sm:grid-cols-2">
              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.fields.name") }}
                </legend>
                <input
                  v-model.trim="project.name"
                  data-project-field="name"
                  class="input validator w-full"
                  maxlength="120"
                  required
                  :placeholder="t('admin.projectNamePlaceholder')"
                />
                <p class="validator-hint hidden">
                  {{ t("admin.requiredHint") }}
                </p>
              </fieldset>
              <fieldset class="fieldset">
                <legend class="fieldset-legend">
                  {{ t("admin.fields.category") }}
                </legend>
                <input
                  v-model.trim="project.category"
                  data-project-field="category"
                  class="input w-full"
                  maxlength="80"
                  :placeholder="t('admin.projectCategoryPlaceholder')"
                />
              </fieldset>
              <fieldset class="fieldset sm:col-span-2">
                <legend class="fieldset-legend">
                  {{ t("admin.fields.icon") }}
                </legend>
                <RemixIconPicker
                  v-model="project.icon"
                  :show-label="false"
                  :featured-icons="projectIcons"
                />
              </fieldset>
              <fieldset class="fieldset sm:col-span-2">
                <legend class="fieldset-legend">
                  {{ t("admin.fields.description") }}
                </legend>
                <textarea
                  v-model.trim="project.description"
                  class="textarea w-full"
                  rows="2"
                  maxlength="600"
                  :placeholder="t('admin.projectDescriptionPlaceholder')"
                ></textarea>
              </fieldset>
            </div>

            <!-- 3. 跳转方式（互斥分段切换 + 单一输入框） -->
            <div class="space-y-3 border-t border-base-300/60 pt-4">
              <div
                class="flex flex-wrap items-center justify-between gap-2 min-h-9"
              >
                <span class="text-xs font-semibold text-base-content/80">{{
                  t("admin.projectLinkType")
                }}</span>
                <div
                  class="tabs tabs-box tabs-sm"
                  role="radiogroup"
                  :aria-label="t('admin.projectLinkType')"
                >
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="modeOf(project) === 'internal'"
                    class="tab gap-1"
                    :class="{
                      'tab-active font-medium': modeOf(project) === 'internal',
                    }"
                    @click="setMode(project, 'internal')"
                  >
                    <i class="ri-links-line" aria-hidden="true"></i
                    >{{ t("admin.fields.to") }}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="modeOf(project) === 'external'"
                    class="tab gap-1"
                    :class="{
                      'tab-active font-medium': modeOf(project) === 'external',
                    }"
                    @click="setMode(project, 'external')"
                  >
                    <i class="ri-external-link-line" aria-hidden="true"></i
                    >{{ t("admin.fields.href") }}
                  </button>
                </div>
              </div>
              <div v-if="modeOf(project) === 'internal'" key="internal">
                <label class="input validator w-full">
                  <span class="label font-mono">/</span>
                  <input
                    :value="stripLeadingSlash(project.to)"
                    data-project-field="target"
                    type="text"
                    class="font-mono"
                    maxlength="512"
                    required
                    pattern="(?!/)[^\s\\]*"
                    placeholder="kaiming"
                    :aria-label="t('admin.fields.to')"
                    @input="
                      project.to = applyLeadingSlash($event.target.value);
                      $event.target.setCustomValidity('');
                    "
                  />
                </label>
                <p class="validator-hint hidden">
                  {{ projectPathHint(project) }}
                </p>
              </div>
              <div v-else key="external">
                <label class="input validator w-full">
                  <span class="label font-mono">https://</span>
                  <input
                    :value="stripHttpsPrefix(project.href)"
                    data-project-field="target"
                    type="text"
                    inputmode="url"
                    class="font-mono"
                    maxlength="2048"
                    required
                    :pattern="HTTPS_HOST_PATTERN"
                    placeholder="example.com"
                    :aria-label="t('admin.fields.href')"
                    @input="
                      project.href = applyHttpsPrefix($event.target.value);
                      $event.target.setCustomValidity('');
                    "
                  />
                </label>
                <p class="validator-hint hidden">
                  {{ projectHrefHint(project) }}
                </p>
              </div>
            </div>

            <!-- 4. 次级标识与删除 -->
            <div
              class="grid items-start gap-3 border-t border-base-300/60 pt-4 sm:grid-cols-[1fr_1fr_auto]"
            >
              <fieldset class="fieldset">
                <legend class="fieldset-legend text-base-content/65">
                  {{ t("admin.fields.id") }}
                </legend>
                <input
                  v-model.trim="project.id"
                  data-project-field="id"
                  class="input validator w-full font-mono"
                  maxlength="80"
                  required
                  pattern="[a-z0-9\-]+"
                  placeholder="kaiming"
                  @input="syncProjectIdValidity(project, $event.target)"
                />
                <p class="validator-hint hidden">
                  {{ projectIdHint(project) }}
                </p>
              </fieldset>
              <fieldset class="fieldset">
                <legend class="fieldset-legend text-base-content/65">
                  {{ t("admin.fields.meta") }}
                </legend>
                <input
                  v-model.trim="project.meta"
                  data-project-field="meta"
                  class="input w-full"
                  maxlength="160"
                  :placeholder="t('admin.projectMetaPlaceholder')"
                />
              </fieldset>
              <button
                type="button"
                class="btn btn-ghost text-error sm:mt-7"
                @click="remove(index)"
              >
                <i class="ri-delete-bin-line text-base" aria-hidden="true"></i
                >{{ t("admin.delete") }}
              </button>
            </div>
          </div>
        </div>
      </details>
    </div>
    <button
      type="button"
      class="btn btn-outline btn-sm border-base-300 mt-3"
      :disabled="projects.length >= 60"
      @click="add"
    >
      <i class="ri-add-line text-sm" aria-hidden="true"></i
      >{{ t("admin.newProject") }}
    </button>
  </div>
</template>

<script setup>
import { reactive, ref } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import RemixIconPicker from "@/ui/controls/RemixIconPicker.vue";
import { useLocale } from "@/i18n";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  applyLeadingSlash,
  stripHttpsPrefix,
  stripLeadingSlash,
} from "@/core/utils/prefix-input";

const projects = defineModel({ type: Array, required: true });
const { t } = useLocale();
const expanded = ref(new Set());
const linkModes = reactive({});
const projectIcons = [
  "ri-folder-line",
  "ri-global-line",
  "ri-code-s-slash-line",
  "ri-font-size",
  "ri-terminal-box-line",
  "ri-book-open-line",
  "ri-tools-line",
  "ri-gamepad-line",
  "ri-sparkling-2-line",
  "ri-compass-3-line",
  "ri-apps-2-line",
  "ri-rocket-line",
];

function isDuplicateProjectId(project) {
  const id = project.id.trim();
  return Boolean(
    id &&
    projects.value.some(
      (item) => item.key !== project.key && item.id.trim() === id,
    ),
  );
}

function syncProjectIdValidity(project, input) {
  input.setCustomValidity(
    isDuplicateProjectId(project) ? t("admin.projectIdDuplicateHint") : "",
  );
}

function projectPathHint(project) {
  return stripLeadingSlash(project.to)
    ? t("admin.projectPathHint")
    : t("admin.requiredHint");
}

function projectHrefHint(project) {
  return stripHttpsPrefix(project.href)
    ? t("admin.urlHint")
    : t("admin.requiredHint");
}

function projectIdHint(project) {
  if (!project.id.trim()) return t("admin.requiredHint");
  if (isDuplicateProjectId(project)) return t("admin.projectIdDuplicateHint");
  return t("admin.slugIdHint");
}

function modeOf(project) {
  if (linkModes[project.key]) return linkModes[project.key];
  return project.href && !project.to ? "external" : "internal";
}

function setMode(project, nextMode) {
  linkModes[project.key] = nextMode;
  if (nextMode === "internal") project.href = "";
  else project.to = "";
}

function targetPreview(project) {
  if (project.to) return project.to;
  if (project.href) {
    try {
      return new URL(project.href).hostname;
    } catch {
      return project.href;
    }
  }
  return "";
}

function onToggle(key, open) {
  if (open) expanded.value.add(key);
  else expanded.value.delete(key);
}

function remove(index) {
  const [item] = projects.value.splice(index, 1);
  expanded.value.delete(item.key);
  delete linkModes[item.key];
}

function reveal(field) {
  expanded.value.add(field.closest("[data-project-key]").dataset.projectKey);
}

defineExpose({ reveal });

function move(index, offset) {
  const [item] = projects.value.splice(index, 1);
  projects.value.splice(index + offset, 0, item);
}

function add() {
  const key = crypto.randomUUID();
  expanded.value.add(key);
  linkModes[key] = "internal";
  projects.value.push({
    key,
    id: "",
    name: "",
    category: "",
    description: "",
    icon: "ri-folder-line",
    meta: "",
    to: "",
    href: "",
    enabled: true,
  });
}
</script>
