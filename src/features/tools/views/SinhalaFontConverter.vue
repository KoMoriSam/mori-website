<template>
  <ContentPage
    :title="translate('sinhala.title')"
    :metas-label="translate('tools.info')"
  >
    <template
      v-if="siteConfig.hasModuleNotice('sinhala-font-converter')"
      #header-notice
    >
      <ModuleNotice module-id="sinhala-font-converter" />
    </template>
    <template #meta>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-repeat-2-line" aria-hidden="true"></i>
        {{ translate("sinhala.directions") }}
      </span>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-device-line" aria-hidden="true"></i>
        {{ translate("common.localOnly") }}
      </span>
    </template>
    <template #actions>
      <div role="tablist" class="tabs tabs-box tabs-sm w-fit">
        <button
          type="button"
          role="tab"
          class="tab gap-1"
          :class="{ 'tab-active': inputMode === 'text' }"
          :aria-selected="inputMode === 'text'"
          @click="inputMode = 'text'"
        >
          <i class="ri-t-box-line" aria-hidden="true"></i>
          {{ translate("common.text") }}
        </button>
        <button
          type="button"
          role="tab"
          class="tab gap-1 transition-colors motion-reduce:transition-none"
          :class="{
            'tab-active': inputMode === 'document',
            'bg-primary/15 text-primary ring-1 ring-inset ring-primary/40':
              isTextFileDragActive,
          }"
          :aria-selected="inputMode === 'document'"
          @click="inputMode = 'document'"
        >
          <i
            :class="
              isTextFileDragActive
                ? 'ri-file-transfer-line'
                : 'ri-file-text-line'
            "
            aria-hidden="true"
          ></i>
          {{ translate("common.documents") }}
        </button>
      </div>
    </template>

    <section
      ref="converterSectionRef"
      class="scroll-mt-(--navbar-scroll-offset)"
    >
      <DocumentDropzone
        v-if="inputMode === 'document'"
        ref="documentDropzoneRef"
        v-model:pdf-automatic="documentPdfAutomatic"
        v-model:pdf-selected-format="documentPdfSelectedFormat"
        :is-direction-reversed="isDirectionReversed"
        :document="documentView"
        :dragging="isDocumentFileDragActive"
        @swap="swapPanels"
        @select-file="setDocumentFile"
        @convert="convertUploadedDocument"
      />

      <div
        v-show="inputMode === 'text'"
        ref="textWorkspaceRef"
        class="relative isolate"
      >
        <div
          class="grid grid-cols-1 items-start gap-4 transition-opacity duration-150 motion-reduce:transition-none lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-2"
          :class="{ 'opacity-35': isTextFileDragActive && isDropTargetVisible }"
        >
          <ConversionPane
            ref="unicodePaneRef"
            side="unicode"
            :is-input="!isDirectionReversed"
            :font="unicodeFont"
            :character-count="
              unicodeText.length +
              (unicodeImeComposition?.composedText.length ?? 0)
            "
            :has-text="hasText"
            :clipboard-status="clipboardStatusFor('unicode')"
            :downloading="downloadingField === 'unicode'"
            :encoding-suggestion="encodingSuggestion"
            @select-font="onUnicodeFontSelected"
            @toggle-bold="toggleUnicodeBold"
            @scroll="syncTextScroll('unicode')"
            @clear="clearText"
            @copy="handleCopy('unicode')"
            @paste="handlePaste('unicode')"
            @download="handleDownload('unicode')"
            @apply-suggestion="applyEncodingSuggestion"
          >
            <div
              id="sinhala-unicode-text"
              ref="unicodeInput"
              role="textbox"
              tabindex="0"
              aria-multiline="true"
              :aria-label="translate('sinhala.unicodeText')"
              class="min-h-32 w-full whitespace-pre-wrap wrap-break-word bg-transparent px-3 py-2 font-abhaya text-lg leading-7 outline-none empty:after:pointer-events-none empty:after:font-serif empty:after:text-base-content/40 empty:after:content-[attr(data-placeholder)] lg:min-h-48"
              :class="{
                'before:float-right before:ml-2 before:h-8 before:w-8 before:content-[\'\']':
                  hasText && !isDirectionReversed,
                'cursor-text': !isDirectionReversed,
              }"
              :style="{
                fontFamily: unicodeFont.family,
                fontWeight: unicodeFont.bold ? 700 : 400,
                fontSize: unicodeFont.previewSize,
              }"
              :contenteditable="
                isDirectionReversed ? 'false' : 'plaintext-only'
              "
              :aria-readonly="isDirectionReversed"
              :data-placeholder="
                !isDirectionReversed
                  ? translate('sinhala.unicodePlaceholder')
                  : translate('sinhala.unicodePreview')
              "
              lang="si"
              spellcheck="false"
              v-html="renderedUnicodeHtml"
              v-on="unicodeCombinedHandlers"
            ></div>

            <template #toolbar-extra>
              <ImeToolMenu
                v-if="!isDirectionReversed"
                :mode="unicodeImeMode"
                :fuzzy-enabled="imeFuzzyEnabled"
                @select-mode="handleUnicodeImeModeSelect"
                @toggle-fuzzy="toggleImeFuzzy"
                @open-help="openImeHelp('unicode', $event)"
              />
            </template>
          </ConversionPane>

          <Tooltip
            as="label"
            trigger-class=""
            activation-class="tooltip"
            content-class="max-w-[calc(100vw-3rem)]"
            for="swap-direction"
            class="order-2 justify-self-center self-start md:mt-1.5"
          >
            <button
              id="swap-direction"
              type="button"
              class="btn btn-ghost btn-circle"
              :aria-label="translate('sinhala.swap')"
              @pointerdown.capture="captureControlViewport"
              @keydown.capture="captureControlViewport"
              @click="swapPanels"
            >
              <i
                class="ri-arrow-left-right-line block rotate-90 text-lg lg:rotate-0"
                aria-hidden="true"
              ></i>
            </button>
            <template #tooltip-content>
              <p>{{ translate("sinhala.swapShortcut") }}</p>
              <p class="inline-flex items-center gap-0.5">
                <kbd class="kbd kbd-xs">{{ keys.mod }}</kbd>
                <kbd class="kbd kbd-xs">{{ keys.shift }}</kbd>
                <kbd class="kbd kbd-xs">S</kbd>
              </p>
            </template>
          </Tooltip>

          <ConversionPane
            ref="legacyPaneRef"
            side="legacy"
            :is-input="isDirectionReversed"
            :font="legacyFont"
            :controls-disabled="showLegacySource"
            :character-count="
              fmText.length + (legacyImeComposition?.composedText.length ?? 0)
            "
            :has-text="hasText"
            :clipboard-status="clipboardStatusFor('fm')"
            :downloading="downloadingField === 'legacy'"
            :encoding-suggestion="encodingSuggestion"
            @select-font="onLegacyFontSelected"
            @toggle-bold="toggleLegacyBold"
            @scroll="syncTextScroll('legacy')"
            @clear="clearText"
            @copy="handleCopy('fm')"
            @paste="handlePaste('fm')"
            @download="handleDownload('legacy')"
            @apply-suggestion="applyEncodingSuggestion"
          >
            <div
              id="sinhala-fm-text-preview"
              ref="fmPreviewInput"
              role="textbox"
              :contenteditable="
                isDirectionReversed ? 'plaintext-only' : 'false'
              "
              :aria-readonly="!isDirectionReversed"
              aria-multiline="true"
              aria-labelledby="sinhala-legacy-label"
              :data-placeholder="
                showLegacySource
                  ? isDirectionReversed
                    ? translate('sinhala.sourcePlaceholder')
                    : translate('sinhala.sourcePreview')
                  : isDirectionReversed
                    ? translate('sinhala.legacyPlaceholder')
                    : translate('sinhala.legacyPreview')
              "
              class="min-h-32 w-full whitespace-pre-wrap wrap-break-word bg-transparent px-3 py-2 text-lg leading-7 empty:after:pointer-events-none empty:after:font-serif empty:after:text-base-content/40 empty:after:content-[attr(data-placeholder)] lg:min-h-48"
              :class="{
                'before:float-right before:ml-2 before:h-8 before:w-8 before:content-[\'\']':
                  hasText && isDirectionReversed,
                'cursor-text outline-none': isDirectionReversed,
                'font-mono [font-variant-ligatures:none]': showLegacySource,
                'empty:after:font-bold': legacyFont.bold && !showLegacySource,
              }"
              :style="{
                '--legacy-preview-font': legacyFont.family,
                '--legacy-preview-non-sinhala-font':
                  legacyFont.nonSinhalaFontFamily,
                '--legacy-preview-non-sinhala-weight':
                  legacyFont.bold || legacyFont.nonSinhalaBold ? 700 : 400,
                '--legacy-preview-size': legacyFont.previewSize,
                '--legacy-preview-weight': legacyFont.bold ? 700 : 400,
              }"
              lang="si"
              spellcheck="false"
              v-html="renderedFmPreviewHtml"
              v-on="fmCombinedHandlers"
            ></div>

            <template #toolbar-extra>
              <ImeToolMenu
                v-if="isDirectionReversed"
                :mode="legacyImeMode"
                :disabled="showLegacySource"
                :fuzzy-enabled="imeFuzzyEnabled"
                @select-mode="handleLegacyImeModeSelect"
                @toggle-fuzzy="toggleImeFuzzy"
                @open-help="openImeHelp('legacy', $event)"
              />
              <label
                class="label min-w-0 max-w-full whitespace-normal cursor-pointer gap-1 p-0"
              >
                <input
                  v-model="showLegacySource"
                  type="checkbox"
                  class="toggle toggle-sm"
                  aria-controls="sinhala-fm-text-preview"
                  @change="handleLegacySourceChange"
                />
                <span class="text-xs">{{
                  translate("sinhala.showSource")
                }}</span>
              </label>
            </template>
          </ConversionPane>
        </div>

        <DocumentDropOverlay
          :visible="isTextFileDragActive && isDropTargetVisible"
          :title="translate('sinhala.dropToDocumentMode')"
          :description="translate('sinhala.documentHint')"
        />
      </div>

      <p
        v-if="inputMode === 'text' && sourceTextLength >= LONG_TEXT_THRESHOLD"
        class="mt-3 text-sm text-base-content/70"
      >
        <I18nT keypath="sinhala.longText" tag="span" scope="global">
          <template #count>{{ sourceTextLength }}</template>
          <template #documentMode>
            <button
              type="button"
              class="link link-primary"
              @click="inputMode = 'document'"
            >
              {{ translate("sinhala.documentMode") }}
            </button>
          </template>
        </I18nT>
      </p>

      <ConversionOptions
        :options="conversionOptions"
        :is-direction-reversed="isDirectionReversed"
        :disabled="inputMode === 'document' && documentConverting"
        @change="handleConversionOptionsChange"
        @capture-viewport="captureControlViewport"
      />
    </section>

    <Notes />

    <Info @announcement="liveMessage = $event" />

    <DocumentDropOverlay
      :visible="isFileDragActive && !isDropTargetVisible"
      fullscreen
      :title="
        translate(
          inputMode === 'text'
            ? 'sinhala.dropToDocumentMode'
            : 'common.dropHint',
        )
      "
      :description="translate('sinhala.documentHint')"
    />

    <ImeCandidatePopover
      :overlay="activeImeOverlay"
      :editor-el="activeImeEditorEl"
      :viewport-el="activeImeViewportEl"
      @select="handleImeCandidateSelect"
    />

    <ImeHelpModal
      :visible="showImeHelpModal"
      :mode="imeHelpMode"
      :side="imeHelpSide"
      @close="showImeHelpModal = false"
    />

    <p class="sr-only" aria-live="polite">{{ liveMessage }}</p>
  </ContentPage>
</template>

<script setup>
import "@/assets/font/sinhala-converter.css";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import { Translation as I18nT } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import Tooltip from "@/ui/display/Tooltip.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import ModuleNotice from "@/features/site/components/ModuleNotice.vue";
import ConversionOptions from "@/features/tools/sinhala/components/ConversionOptions.vue";
import ConversionPane from "@/features/tools/sinhala/components/ConversionPane.vue";
import DocumentDropOverlay from "@/features/tools/sinhala/components/DocumentDropOverlay.vue";
import DocumentDropzone from "@/features/tools/sinhala/components/DocumentDropzone.vue";
import ImeCandidatePopover from "@/features/tools/sinhala/components/ImeCandidatePopover.vue";
import ImeHelpModal from "@/features/tools/sinhala/components/ImeHelpModal.vue";
import ImeToolMenu from "@/features/tools/sinhala/components/ImeToolMenu.vue";
import Info from "@/features/tools/sinhala/components/Info.vue";
import Notes from "@/features/tools/sinhala/components/Notes.vue";
import {
  hasPrimaryModifier,
  usePlatformKeys,
} from "@/core/composables/usePlatformKeys";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useClipboardActions } from "@/features/tools/sinhala/composables/useClipboardActions";
import { useContentEditableHistory } from "@/features/tools/sinhala/composables/useContentEditableHistory";
import { useDocumentConversion } from "@/features/tools/sinhala/composables/useDocumentConversion";
import { useFileDrop } from "@/features/tools/sinhala/composables/useFileDrop";
import { useSinhalaFonts } from "@/features/tools/sinhala/composables/useSinhalaFonts";
import { useSinhalaIme } from "@/features/tools/sinhala/composables/useSinhalaIme";
import { useTextPaneLayout } from "@/features/tools/sinhala/composables/useTextPaneLayout";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
import {
  buildConjunctOptions,
  buildUnicodeToFmOptions,
  createDefaultConversionOptions,
} from "@/features/tools/sinhala/utils/conversion-options";
import {
  unicodeToFmPreservingNonSinhala,
  unicodeToFmSegments,
} from "@/features/tools/sinhala/utils/converter";
import { detectSinhalaEncoding } from "@/features/tools/sinhala/utils/detect-encoding";
import {
  escapePreviewHtml,
  restoreEditableSelection,
} from "@/features/tools/sinhala/utils/editor";
import {
  applyCompositionOverlay,
  convertFmWithImeComposition,
  segmentFmWithImeComposition,
} from "@/features/tools/sinhala/utils/ime-shared";

const LONG_TEXT_THRESHOLD = 5000;
const UNICODE_IME_STORAGE_KEY = "mori:sinhala-unicode-ime";
const LEGACY_IME_STORAGE_KEY = "mori:sinhala-legacy-ime";
const IME_FUZZY_STORAGE_KEY = "mori:sinhala-ime-fuzzy";

const { t: translate } = useLocale();
const { keys } = usePlatformKeys();
const siteConfig = useSiteConfigStore();
const route = useRoute();
const router = useRouter();
const { storage: rawImeFuzzy } = useHydratedStorage(
  IME_FUZZY_STORAGE_KEY,
  true,
);
const imeFuzzyEnabled = computed(() => rawImeFuzzy.value !== false);

const unicodeText = ref("");
const fmText = ref("");
const showLegacySource = ref(false);
const showImeHelpModal = ref(false);
const imeHelpMode = ref("wijesekara");
const imeHelpSide = ref("legacy");
// Retain source-script provenance while a generated Unicode/Legacy pair only
// changes position, so sequences such as `ys` remain associated with `හි`.
const fmTextDerivedFromUnicode = ref(false);
const textDirectionReversed = ref(false);
const liveMessage = ref("");
const conversionOptions = reactive(createDefaultConversionOptions());

const converterSectionRef = ref(null);
const documentDropzoneRef = ref(null);
const textWorkspaceRef = ref(null);
const unicodePaneRef = ref(null);
const legacyPaneRef = ref(null);
const unicodeInput = ref(null);
const fmPreviewInput = ref(null);

const announce = (message) => {
  liveMessage.value = message;
};

const inputMode = computed({
  get: () => (route.query.mode === "document" ? "document" : "text"),
  set: (mode) => {
    if (route.query.mode === mode) return;
    void router.replace({ query: { ...route.query, mode } });
  },
});

const {
  resizeAllTextareas,
  scheduleTextareaResize,
  cancelScheduledTextareaResize,
  syncTextScroll,
  captureControlViewport,
  stabilizeControlViewport,
} = useTextPaneLayout({
  inputMode,
  getPaneElements: () => ({
    unicodeField: unicodePaneRef.value?.fieldEl,
    unicodeViewport: unicodePaneRef.value?.viewportEl,
    fmField: legacyPaneRef.value?.fieldEl,
    fmViewport: legacyPaneRef.value?.viewportEl,
  }),
});

const {
  unicodeFont,
  legacyFont,
  onUnicodeFontSelected,
  onLegacyFontSelected,
  toggleUnicodeBold,
  toggleLegacyBold,
  resolveLegacyDocumentFontPair,
} = useSinhalaFonts({
  unicodePaneRef,
  legacyPaneRef,
  unicodeText,
  fmText,
  onLayoutChange: scheduleTextareaResize,
  announce,
});

const {
  documentView,
  pdfAutomatic: documentPdfAutomatic,
  pdfSelectedFormat: documentPdfSelectedFormat,
  directionReversed: documentDirectionReversed,
  directionManual: documentDirectionManual,
  busy: documentBusy,
  converting: documentConverting,
  downloadingField,
  setDocumentFile,
  convertUploadedDocument,
  downloadTextAsDocx,
} = useDocumentConversion({
  options: conversionOptions,
  legacyFont,
  resolveLegacyDocumentFontPair,
  announce,
});

function handleDroppedFile(file, { targetVisible }) {
  if (inputMode.value !== "document") {
    inputMode.value = "document";
  }
  void setDocumentFile(file);
  if (!targetVisible) {
    nextTick(() => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)")
        .matches
        ? "auto"
        : "smooth";
      converterSectionRef.value?.scrollIntoView({ behavior, block: "start" });
    });
  }
}

const { isDragging: isFileDragActive, isTargetVisible: isDropTargetVisible } =
  useFileDrop({
    disabled: documentBusy,
    getTargetElement: () =>
      inputMode.value === "document"
        ? documentDropzoneRef.value?.dropzoneEl
        : textWorkspaceRef.value,
    onDropFile: handleDroppedFile,
  });

const isTextFileDragActive = computed(
  () => isFileDragActive.value && inputMode.value === "text",
);
const isDocumentFileDragActive = computed(
  () => isFileDragActive.value && inputMode.value === "document",
);

const isDirectionReversed = computed({
  get: () =>
    inputMode.value === "document"
      ? documentDirectionReversed.value
      : textDirectionReversed.value,
  set: (reversed) => {
    if (inputMode.value === "document") {
      documentDirectionManual.value = true;
      documentDirectionReversed.value = reversed;
    } else {
      textDirectionReversed.value = reversed;
    }
  },
});

const isUnicodeEditable = computed(() => !isDirectionReversed.value);

const hasText = computed(() =>
  Boolean(
    unicodeText.value ||
    fmText.value ||
    unicodeImeComposition.value ||
    legacyImeComposition.value,
  ),
);

const sourceTextLength = computed(() =>
  isDirectionReversed.value
    ? fmText.value.length +
      (legacyImeComposition.value?.composedText.length ?? 0)
    : unicodeText.value.length +
      (unicodeImeComposition.value?.composedText.length ?? 0),
);

const effectiveUnicodeText = computed(() =>
  applyCompositionOverlay(unicodeText.value, unicodeImeComposition.value),
);

const fmPreviewSegments = computed(() => {
  if (isDirectionReversed.value && !fmTextDerivedFromUnicode.value) {
    return segmentFmWithImeComposition(
      fmText.value,
      legacyImeComposition.value,
      buildConjunctOptions(conversionOptions),
    ).map(({ source, useLegacyFont, isComposing }) => ({
      text: source,
      useLegacyFont,
      isComposing,
    }));
  }

  return unicodeToFmSegments(
    effectiveUnicodeText.value,
    buildUnicodeToFmOptions(conversionOptions),
  );
});

const encodingSuggestion = computed(() => {
  const sourceText = isDirectionReversed.value
    ? fmText.value
    : unicodeText.value;
  if (!sourceText.trim()) return null;

  const detectedEncoding = detectSinhalaEncoding(sourceText);
  const expectedEncoding = isDirectionReversed.value ? "legacy" : "unicode";
  if (!detectedEncoding || detectedEncoding === expectedEncoding) return null;

  return {
    message: translate("sinhala.sourceLabel"),
    actionLabel: isDirectionReversed.value ? "Unicode" : "Legacy",
  };
});

const {
  clipboardStatusFor,
  resetCopyStatus,
  copyToClipboard,
  pasteFromClipboard,
} = useClipboardActions({ announce });

function renderUnicodeHtml() {
  const text = unicodeText.value;
  const comp = unicodeImeComposition.value;
  if (
    !comp ||
    !comp.composedText ||
    comp.anchor < 0 ||
    comp.anchor > text.length
  ) {
    return escapePreviewHtml(text);
  }
  const before = text.slice(0, comp.anchor);
  const after = text.slice(comp.anchor);
  return `${escapePreviewHtml(before)}<span data-ime-composing class="underline decoration-dashed decoration-1 underline-offset-4 decoration-primary/70 [text-decoration-skip-ink:none]">${escapePreviewHtml(comp.composedText)}</span>${escapePreviewHtml(after)}`;
}

function renderFmHtml() {
  if (showLegacySource.value) return escapePreviewHtml(fmText.value);
  return fmPreviewSegments.value
    .map(
      ({ text, useLegacyFont, isComposing }) =>
        `<span${isComposing ? " data-ime-composing" : ""} class="leading-none${isComposing ? " underline decoration-dashed decoration-1 underline-offset-4 decoration-primary/70 [text-decoration-skip-ink:none]" : ""}" style="${useLegacyFont ? "font-family:var(--legacy-preview-font);font-size:var(--legacy-preview-size);font-weight:var(--legacy-preview-weight)" : "font-family:var(--legacy-preview-non-sinhala-font);font-weight:var(--legacy-preview-non-sinhala-weight)"}">${escapePreviewHtml(text)}</span>`,
    )
    .join("");
}

function convertUnicodeToFm() {
  fmText.value = unicodeToFmPreservingNonSinhala(
    effectiveUnicodeText.value,
    buildUnicodeToFmOptions(conversionOptions),
  );
  fmTextDerivedFromUnicode.value = true;
  refreshFmPreview();
}

function convertFmToUnicode() {
  unicodeText.value = convertFmWithImeComposition(
    fmText.value,
    legacyImeComposition.value,
    buildConjunctOptions(conversionOptions),
  );
  refreshUnicodePreview();
}

let handleUnicodeExternalImeMutation = () => false;
let handleUnicodeBeforeDomEdit = (selection) => ({
  committed: false,
  selection,
});

const {
  isEditing: isUnicodeEditing,
  renderedHtml: renderedUnicodeHtml,
  getSelection: getUnicodeSelection,
  applyTextEdit: applyUnicodeTextEdit,
  refreshPreview: refreshUnicodePreview,
  resetHistory: resetUnicodeHistory,
  cancelPendingConversion: cancelPendingUnicodeConversion,
  clearTransientState: clearUnicodeTransientState,
  flushConversion: flushUnicodeConversion,
  handlers: unicodeEditorHandlers,
} = useContentEditableHistory({
  elementRef: unicodeInput,
  text: unicodeText,
  isEditable: isUnicodeEditable,
  renderHtml: renderUnicodeHtml,
  onConvert: convertUnicodeToFm,
  onResetCopyStatus: resetCopyStatus,
  onLayoutChange: scheduleTextareaResize,
  onExternalMutation: (reason) => handleUnicodeExternalImeMutation(reason),
  onBeforeDomEdit: (selection) => handleUnicodeBeforeDomEdit(selection),
});

const {
  mode: unicodeImeMode,
  setMode: setUnicodeImeMode,
  overlay: unicodeImeOverlay,
  composition: unicodeImeComposition,
  clearPending: clearUnicodeImePending,
  commitComposition: commitUnicodeImeComposition,
  selectCandidate: selectUnicodeImeCandidate,
  handleShortcutKeydown: handleUnicodeImeShortcut,
  handlers: unicodeImeHandlers,
} = useSinhalaIme({
  target: "unicode",
  storageKey: UNICODE_IME_STORAGE_KEY,
  defaultMode: "off",
  text: unicodeText,
  isEditable: isUnicodeEditable,
  fuzzyEnabled: imeFuzzyEnabled,
  getSelection: getUnicodeSelection,
  getConversionOptions: () => buildConjunctOptions(conversionOptions),
  applyTextEdit: applyUnicodeTextEdit,
  onCompositionUpdate: (caret) => {
    cancelPendingUnicodeConversion();
    resetCopyStatus();
    refreshUnicodePreview({ selection: { start: caret, end: caret } });
    convertUnicodeToFm();
    scheduleTextareaResize();
  },
  onCompositionCancel: (anchor) => {
    cancelPendingUnicodeConversion();
    refreshUnicodePreview({ selection: { start: anchor, end: anchor } });
    convertUnicodeToFm();
    scheduleTextareaResize();
  },
  announce,
});
handleUnicodeExternalImeMutation = (reason) =>
  reason === "commit"
    ? commitUnicodeImeComposition({ force: true }).committed
    : clearUnicodeImePending();
handleUnicodeBeforeDomEdit = (selection) =>
  commitUnicodeImeComposition({ mapSelection: selection });

const unicodeCombinedHandlers = {
  ...unicodeEditorHandlers,
  keydown(event) {
    unicodeImeHandlers.keydown(event);
    if (!event.defaultPrevented) {
      unicodeEditorHandlers.keydown(event);
    }
  },
  keyup: unicodeImeHandlers.keyup,
  beforeinput(event) {
    unicodeImeHandlers.beforeinput(event);
    if (!event.defaultPrevented) {
      unicodeEditorHandlers.beforeinput(event);
    }
  },
  pointerdown: unicodeImeHandlers.pointerdown,
};

let handleLegacyExternalImeMutation = () => false;
let handleLegacyBeforeDomEdit = (selection) => ({
  committed: false,
  selection,
});

const {
  isEditing: isFmPreviewEditing,
  renderedHtml: renderedFmPreviewHtml,
  getSelection: getFmSelection,
  applyTextEdit: applyFmTextEdit,
  refreshPreview: refreshFmPreview,
  resetHistory: resetFmHistory,
  cancelPendingConversion: cancelPendingFmConversion,
  clearTransientState: clearFmTransientState,
  flushConversion: flushFmPreviewConversion,
  handlers: fmEditorHandlers,
} = useContentEditableHistory({
  elementRef: fmPreviewInput,
  text: fmText,
  isEditable: isDirectionReversed,
  renderHtml: renderFmHtml,
  onConvert: convertFmToUnicode,
  onResetCopyStatus: resetCopyStatus,
  onBeforeSync: () => {
    fmTextDerivedFromUnicode.value = false;
  },
  onLayoutChange: scheduleTextareaResize,
  onExternalMutation: (reason) => handleLegacyExternalImeMutation(reason),
  onBeforeDomEdit: (selection) => handleLegacyBeforeDomEdit(selection),
});

const {
  mode: legacyImeMode,
  setMode: setLegacyImeMode,
  overlay: legacyImeOverlay,
  composition: legacyImeComposition,
  clearPending: clearLegacyImePending,
  commitComposition: commitLegacyImeComposition,
  selectCandidate: selectLegacyImeCandidate,
  handleShortcutKeydown: handleLegacyImeShortcut,
  handlers: legacyImeHandlers,
} = useSinhalaIme({
  target: "legacy",
  storageKey: LEGACY_IME_STORAGE_KEY,
  defaultMode: "wijesekara",
  text: fmText,
  isEditable: isDirectionReversed,
  disabled: showLegacySource,
  fuzzyEnabled: imeFuzzyEnabled,
  getSelection: getFmSelection,
  getConversionOptions: () => buildConjunctOptions(conversionOptions),
  applyTextEdit: applyFmTextEdit,
  onCompositionUpdate: (caret) => {
    cancelPendingFmConversion();
    resetCopyStatus();
    fmTextDerivedFromUnicode.value = false;
    refreshFmPreview({ selection: { start: caret, end: caret } });
    convertFmToUnicode();
    scheduleTextareaResize();
  },
  onCompositionCancel: (anchor) => {
    cancelPendingFmConversion();
    refreshFmPreview({ selection: { start: anchor, end: anchor } });
    convertFmToUnicode();
    scheduleTextareaResize();
  },
  announce,
});
handleLegacyExternalImeMutation = (reason) =>
  reason === "commit"
    ? commitLegacyImeComposition({ force: true }).committed
    : clearLegacyImePending();
handleLegacyBeforeDomEdit = (selection) =>
  commitLegacyImeComposition({ mapSelection: selection });

const fmCombinedHandlers = {
  ...fmEditorHandlers,
  keydown(event) {
    legacyImeHandlers.keydown(event);
    if (!event.defaultPrevented) {
      fmEditorHandlers.keydown(event);
    }
  },
  keyup: legacyImeHandlers.keyup,
  beforeinput(event) {
    legacyImeHandlers.beforeinput(event);
    if (!event.defaultPrevented) {
      fmEditorHandlers.beforeinput(event);
    }
  },
  pointerdown: legacyImeHandlers.pointerdown,
};

function commitActiveImeComposition(options) {
  if (isDirectionReversed.value) {
    commitLegacyImeComposition(options);
  } else {
    commitUnicodeImeComposition(options);
  }
}

function flushActiveEditorConversion() {
  if (isDirectionReversed.value) {
    flushFmPreviewConversion();
  } else {
    flushUnicodeConversion();
  }
}

const activeImeOverlay = computed(() => {
  if (inputMode.value !== "text") return null;
  return isDirectionReversed.value
    ? legacyImeOverlay.value
    : unicodeImeOverlay.value;
});

const activeImeEditorEl = computed(() =>
  isDirectionReversed.value ? fmPreviewInput.value : unicodeInput.value,
);

const activeImeViewportEl = computed(() =>
  isDirectionReversed.value
    ? (legacyPaneRef.value?.viewportEl ?? null)
    : (unicodePaneRef.value?.viewportEl ?? null),
);

function handleImeCandidateSelect(index) {
  if (isDirectionReversed.value) {
    selectLegacyImeCandidate(index);
  } else {
    selectUnicodeImeCandidate(index);
  }
}

function toggleImeFuzzy() {
  const next = !imeFuzzyEnabled.value;
  rawImeFuzzy.value = next;
  announce(
    translate(
      next
        ? "sinhala.ime.fuzzyEnabledAnnouncement"
        : "sinhala.ime.fuzzyDisabledAnnouncement",
    ),
  );
  (isDirectionReversed.value
    ? fmPreviewInput.value
    : unicodeInput.value
  )?.focus({ preventScroll: true });
}

function openImeHelp(side, mode) {
  imeHelpSide.value = side;
  imeHelpMode.value = mode === "singlish" ? "singlish" : "wijesekara";
  showImeHelpModal.value = true;
}

function handleUnicodeImeModeSelect(nextMode) {
  setUnicodeImeMode(nextMode);
  unicodeInput.value?.focus({ preventScroll: true });
}

function handleLegacyImeModeSelect(nextMode) {
  setLegacyImeMode(nextMode);
  fmPreviewInput.value?.focus({ preventScroll: true });
}

watch(inputMode, (mode) => {
  if (mode === "text") {
    handleConversionOptionsChange();
    scheduleTextareaResize();
  } else {
    cancelScheduledTextareaResize();
  }
});

function handleUnicodeInput() {
  cancelPendingUnicodeConversion();
  clearUnicodeImePending();
  resetCopyStatus();
  resetUnicodeHistory();
  refreshUnicodePreview();
  convertUnicodeToFm();
  resetFmHistory();
  scheduleTextareaResize();
}

function handleFmInput() {
  cancelPendingFmConversion();
  clearLegacyImePending();
  resetCopyStatus();
  fmTextDerivedFromUnicode.value = false;
  resetFmHistory();
  refreshFmPreview();
  convertFmToUnicode();
  resetUnicodeHistory();
  scheduleTextareaResize();
}

function handleLegacySourceChange() {
  commitLegacyImeComposition({ force: true });
  flushFmPreviewConversion();
  if (isDirectionReversed.value) {
    convertFmToUnicode();
  }
  refreshFmPreview();
  announce(
    showLegacySource.value
      ? translate("sinhala.sourceVisible")
      : translate("sinhala.glyphsVisible"),
  );
  scheduleTextareaResize();
}

function handleConversionOptionsChange(event) {
  if (inputMode.value === "document") {
    announce(translate("sinhala.optionsUpdated"));
    stabilizeControlViewport(event);
    return;
  }
  cancelScheduledTextareaResize();
  commitActiveImeComposition({ force: true });
  flushActiveEditorConversion();
  resetCopyStatus();
  if (isDirectionReversed.value) {
    fmTextDerivedFromUnicode.value = false;
    convertFmToUnicode();
    refreshFmPreview({ preserveSelection: isFmPreviewEditing.value });
  } else {
    convertUnicodeToFm();
    refreshUnicodePreview({ preserveSelection: isUnicodeEditing.value });
  }
  announce(translate("sinhala.optionsUpdated"));
  stabilizeControlViewport(event);
}

function swapPanels(event) {
  if (inputMode.value === "document") {
    if (documentBusy.value) return;
    isDirectionReversed.value = !isDirectionReversed.value;
    announce(translate("sinhala.encodingsSwapped"));
    stabilizeControlViewport(event);
    return;
  }
  cancelScheduledTextareaResize();
  commitActiveImeComposition({ force: true });
  flushActiveEditorConversion();
  isDirectionReversed.value = !isDirectionReversed.value;
  resetUnicodeHistory();
  resetFmHistory();
  refreshUnicodePreview();
  refreshFmPreview();
  announce(translate("sinhala.encodingsSwapped"));
  stabilizeControlViewport(event);
}

function handleGlobalKeydown(event) {
  if (inputMode.value === "text") {
    const handledImeShortcut = isDirectionReversed.value
      ? handleLegacyImeShortcut(event)
      : handleUnicodeImeShortcut(event);
    if (handledImeShortcut) return;
  }
  if (
    event.repeat ||
    !hasPrimaryModifier(event) ||
    !event.shiftKey ||
    event.altKey ||
    event.key.toLowerCase() !== "s"
  ) {
    return;
  }

  event.preventDefault();
  swapPanels();
}

function applyEncodingSuggestion() {
  commitActiveImeComposition({ force: true });
  flushActiveEditorConversion();
  resetCopyStatus();
  if (isDirectionReversed.value) {
    const sourceText = fmText.value;
    isDirectionReversed.value = false;
    unicodeText.value = sourceText;
    convertUnicodeToFm();
  } else {
    const sourceText = unicodeText.value;
    isDirectionReversed.value = true;
    fmText.value = sourceText;
    fmTextDerivedFromUnicode.value = false;
    convertFmToUnicode();
  }
  resetUnicodeHistory();
  resetFmHistory();
  refreshUnicodePreview();
  refreshFmPreview();
  announce(translate("sinhala.directionSwapped"));
  scheduleTextareaResize();
}

async function clearText() {
  clearUnicodeTransientState();
  clearFmTransientState();
  unicodeText.value = "";
  fmText.value = "";
  fmTextDerivedFromUnicode.value = false;
  resetUnicodeHistory();
  resetFmHistory();
  refreshUnicodePreview();
  refreshFmPreview();
  resetCopyStatus();
  announce(translate("sinhala.contentCleared"));
  await nextTick();
  resizeAllTextareas();
  if (isDirectionReversed.value) {
    fmPreviewInput.value?.focus();
  } else {
    unicodeInput.value?.focus();
  }
}

function handleCopy(field) {
  commitActiveImeComposition({ force: true });
  flushActiveEditorConversion();
  const text = field === "unicode" ? unicodeText.value : fmText.value;
  void copyToClipboard(field, text);
}

function handlePaste(field) {
  void pasteFromClipboard(field, {
    onApply: (text) => {
      if (field === "unicode") {
        unicodeText.value = text;
        handleUnicodeInput();
      } else {
        fmText.value = text;
        handleFmInput();
      }
    },
    onAfterPaste: (text) => {
      const target =
        field === "unicode" ? unicodeInput.value : fmPreviewInput.value;
      target?.focus();
      restoreEditableSelection(target, {
        start: text.length,
        end: text.length,
      });
    },
  });
}

function handleDownload(field) {
  void downloadTextAsDocx(field, {
    unicodeText,
    fmText,
    beforeDownload: () => {
      commitActiveImeComposition({ force: true });
      flushActiveEditorConversion();
    },
  });
}

onMounted(() => {
  refreshUnicodePreview();
  refreshFmPreview();
  resizeAllTextareas();
  unicodeInput.value?.focus({ preventScroll: true });
  window.addEventListener("keydown", handleGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleGlobalKeydown);
});
</script>
