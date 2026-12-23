<template>
  <Modal
    :visible="visible"
    :title="modalTitle"
    button-mode="close"
    scroll-content
    panel-class="w-11/12 max-w-4xl"
    @close="emit('close')"
  >
    <template #header-details>
      <div
        v-if="mode === 'singlish'"
        role="tablist"
        class="tabs tabs-box tabs-sm mt-3 w-fit"
      >
        <button
          v-for="tab in SINGLISH_TABS"
          :key="tab.id"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'tab-active': singlishTab === tab.id }"
          :aria-selected="singlishTab === tab.id"
          @click="singlishTab = tab.id"
        >
          {{ translate(tab.labelKey) }}
        </button>
      </div>

      <div v-else role="tablist" class="tabs tabs-box tabs-sm mt-3 w-fit">
        <button
          v-for="tab in WIJ_TABS"
          :key="tab.id"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'tab-active': wijTab === tab.id }"
          :aria-selected="wijTab === tab.id"
          @click="wijTab = tab.id"
        >
          {{ translate(tab.labelKey) }}
        </button>
      </div>
    </template>

    <template #description>
      <SinglishReference
        v-if="mode === 'singlish'"
        :active-tab="singlishTab"
        :show-fm-code="showFmCode"
      />

      <WijesekaraKeyboard
        v-else-if="wijTab === 'layout'"
        :show-unicode-only="!showFmCode"
      />

      <div v-else-if="wijTab === 'combinations'" class="space-y-6">
        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.ime.help.zwjSection") }}
          </h4>
          <ScrollableContainer>
            <div class="overflow-x-auto scrollbar-thin">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ translate("sinhala.ime.help.keys") }}</th>
                    <th>{{ translate("sinhala.ime.help.result") }}</th>
                    <th v-if="showFmCode">
                      {{ translate("sinhala.ime.help.fmCode") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in ZWJ_EXAMPLES" :key="row.result">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex flex-wrap items-center gap-1">
                        <template
                          v-for="(seq, seqIndex) in row.sequences"
                          :key="seqIndex"
                        >
                          <span
                            v-if="seqIndex > 0"
                            class="text-xs text-base-content/50"
                          >
                            /
                          </span>
                          <kbd
                            v-for="(keyText, keyIndex) in seq"
                            :key="keyIndex"
                            class="kbd kbd-xs"
                          >
                            {{ keyText }}
                          </kbd>
                        </template>
                      </span>
                    </td>
                    <td class="font-abhaya text-lg" lang="si">
                      {{ row.result }}
                    </td>
                    <td
                      v-if="showFmCode"
                      class="font-mono text-xs text-base-content/75"
                    >
                      {{ row.fm }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ScrollableContainer>
        </section>

        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.ime.help.sanyakaSection") }}
          </h4>
          <ScrollableContainer>
            <div class="overflow-x-auto scrollbar-thin">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ translate("sinhala.ime.help.keys") }}</th>
                    <th>{{ translate("sinhala.ime.help.result") }}</th>
                    <th v-if="showFmCode">
                      {{ translate("sinhala.ime.help.fmCode") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in SANYAKA_EXAMPLES" :key="row.result">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex flex-wrap items-center gap-1">
                        <kbd class="kbd kbd-xs">{{ keys.altGr }}</kbd>
                        <span class="text-xs text-base-content/50">+</span>
                        <kbd class="kbd kbd-xs">{{ row.key }}</kbd>
                        <span class="text-xs text-base-content/50">/</span>
                        <kbd class="kbd kbd-xs">|</kbd>
                        <kbd class="kbd kbd-xs">{{ row.key }}</kbd>
                      </span>
                    </td>
                    <td class="font-abhaya text-lg" lang="si">
                      {{ row.result }}
                    </td>
                    <td
                      v-if="showFmCode"
                      class="font-mono text-xs text-base-content/75"
                    >
                      {{ row.fm }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ScrollableContainer>
        </section>

        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.ime.help.vowelSection") }}
          </h4>
          <ScrollableContainer>
            <div class="overflow-x-auto scrollbar-thin">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ translate("sinhala.ime.help.keys") }}</th>
                    <th>{{ translate("sinhala.ime.help.result") }}</th>
                    <th v-if="showFmCode">
                      {{ translate("sinhala.ime.help.fmCode") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in VOWEL_EXAMPLES" :key="row.result">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex flex-wrap items-center gap-1">
                        <kbd
                          v-for="(keyText, keyIndex) in row.keys"
                          :key="keyIndex"
                          class="kbd kbd-xs"
                        >
                          {{ keyText }}
                        </kbd>
                      </span>
                    </td>
                    <td class="font-abhaya text-lg" lang="si">
                      {{ row.result }}
                    </td>
                    <td
                      v-if="showFmCode"
                      class="font-mono text-xs text-base-content/75"
                    >
                      {{ row.fm }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ScrollableContainer>
        </section>

        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.ime.help.shortcutsSection") }}
          </h4>
          <ul class="space-y-2 text-sm text-base-content/80">
            <li class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1">
                <kbd class="kbd kbd-xs">{{ keys.mod }}</kbd>
                <kbd class="kbd kbd-xs">{{ keys.shift }}</kbd>
                <kbd class="kbd kbd-xs">{{ keys.space }}</kbd>
              </span>
              <span>{{ translate("sinhala.ime.help.toggleShortcutDesc") }}</span>
            </li>
            <li class="flex flex-wrap items-center gap-2">
              <kbd class="kbd kbd-xs">{{ keys.enter }}</kbd>
              <span>{{ translate("sinhala.ime.help.commitCompositionDesc") }}</span>
            </li>
            <li class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1">
                <kbd class="kbd kbd-xs">{{ keys.shift }}</kbd>
                <kbd class="kbd kbd-xs">\</kbd>
              </span>
              <span>{{ translate("sinhala.ime.help.altGrPrefixDesc") }}</span>
            </li>
            <li class="flex flex-wrap items-center gap-2">
              <kbd class="kbd kbd-xs">{{ keys.esc }}</kbd>
              <span>{{ translate("sinhala.ime.help.cancelPendingDesc") }}</span>
            </li>
          </ul>
        </section>
      </div>

      <div v-else class="space-y-6">
        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.commonConjuncts") }}
          </h4>
          <ScrollableContainer>
            <div class="overflow-x-auto scrollbar-thin">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ translate("sinhala.ime.help.keys") }}</th>
                    <th>{{ translate("sinhala.ime.help.result") }}</th>
                    <th v-if="showFmCode">
                      {{ translate("sinhala.ime.help.fmCode") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in COMMON_CONJUNCT_ROWS" :key="row.unicode">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex flex-wrap items-center gap-1">
                        <kbd
                          v-for="(keyText, keyIndex) in row.keys"
                          :key="keyIndex"
                          class="kbd kbd-xs"
                        >
                          {{ keyText }}
                        </kbd>
                      </span>
                    </td>
                    <td class="font-abhaya text-lg" lang="si">
                      {{ row.unicode }}
                    </td>
                    <td
                      v-if="showFmCode"
                      class="font-mono text-xs text-base-content/75"
                    >
                      {{ row.fm }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ScrollableContainer>
        </section>

        <section class="space-y-2">
          <h4 class="font-serif text-base font-bold">
            {{ translate("sinhala.rareConjuncts") }}
          </h4>
          <ScrollableContainer>
            <div class="overflow-x-auto scrollbar-thin">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ translate("sinhala.ime.help.keys") }}</th>
                    <th>{{ translate("sinhala.ime.help.result") }}</th>
                    <th v-if="showFmCode">
                      {{ translate("sinhala.ime.help.fmCode") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in RARE_CONJUNCT_ROWS" :key="row.unicode">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex flex-wrap items-center gap-1">
                        <kbd
                          v-for="(keyText, keyIndex) in row.keys"
                          :key="keyIndex"
                          class="kbd kbd-xs"
                        >
                          {{ keyText }}
                        </kbd>
                      </span>
                    </td>
                    <td class="font-abhaya text-lg" lang="si">
                      {{ row.unicode }}
                    </td>
                    <td
                      v-if="showFmCode"
                      class="font-mono text-xs text-base-content/75"
                    >
                      {{ row.fm }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </ScrollableContainer>
        </section>
      </div>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import SinglishReference from "@/features/tools/sinhala/components/SinglishReference.vue";
import WijesekaraKeyboard from "@/features/tools/sinhala/components/WijesekaraKeyboard.vue";
import { usePlatformKeys } from "@/core/composables/usePlatformKeys";
import { useLocale } from "@/i18n";
import { SINHALA_CONJUNCT_CATEGORIES } from "@/features/tools/sinhala/utils/conjuncts";
import { unicodeToFm } from "@/features/tools/sinhala/utils/converter";
import { CONSONANT_KEY_LABELS } from "@/features/tools/sinhala/utils/wijesekara-keymap";

const props = defineProps({
  visible: { type: Boolean, default: false },
  mode: {
    type: String,
    default: "wijesekara",
    validator: (value) => value === "wijesekara" || value === "singlish",
  },
  side: {
    type: String,
    default: "legacy",
    validator: (value) => value === "unicode" || value === "legacy",
  },
});

const emit = defineEmits(["close"]);

const { t: translate } = useLocale();
const { keys } = usePlatformKeys();
const wijTab = ref("layout");
const singlishTab = ref("basics");
const showFmCode = computed(() => props.side === "legacy");
const modalTitle = computed(() =>
  props.mode === "singlish"
    ? translate("sinhala.ime.singlishHelpTitle")
    : translate("sinhala.ime.wijesekaraHelpTitle"),
);

const SINGLISH_TABS = [
  { id: "basics", labelKey: "sinhala.ime.help.tabSinglishBasics" },
  { id: "combinations", labelKey: "sinhala.ime.help.tabSinglishCombinations" },
];

const WIJ_TABS = [
  { id: "layout", labelKey: "sinhala.ime.help.tabLayout" },
  { id: "combinations", labelKey: "sinhala.ime.help.tabCombinations" },
  { id: "conjuncts", labelKey: "sinhala.ime.help.tabConjuncts" },
];

const ZWJ_EXAMPLES = [
  { sequences: [["l", "`"], ["l", "\\", "r"]], result: "ක්‍ර", fm: unicodeToFm("ක්‍ර") },
  { sequences: [["o", "`"], ["o", "\\", "r"]], result: "ද්‍ර", fm: unicodeToFm("ද්‍ර") },
  { sequences: [["Y", "`", "S"]], result: "ශ්‍රී", fm: unicodeToFm("ශ්‍රී") },
  { sequences: [["l", "H"], ["l", "\\", "h"]], result: "ක්‍ය", fm: unicodeToFm("ක්‍ය") },
  { sequences: [["~", "l"], ["r", "\\", "l"]], result: "ර්‍ක", fm: unicodeToFm("ර්‍ක") },
  { sequences: [["~", "u"], ["r", "\\", "u"]], result: "ර්‍ම", fm: unicodeToFm("ර්‍ම") },
  { sequences: [["~", "K"]], result: "ර්‍ණ", fm: unicodeToFm("ර්‍ණ") },
  { sequences: [["~", "h"]], result: "ර්‍ය", fm: unicodeToFm("ර්‍ය") },
  { sequences: [["l", "\\", "I"], ["l", "a", "\\", "I"]], result: "ක්‍ෂ", fm: unicodeToFm("ක්‍ෂ") },
  { sequences: [["o", "\\", "j"]], result: "ද්‍ව", fm: unicodeToFm("ද්‍ව") },
  { sequences: [["o", "\\", "O"]], result: "ද්‍ධ", fm: unicodeToFm("ද්‍ධ") },
];

const SANYAKA_EXAMPLES = [
  { key: "o", result: "ඳ", fm: unicodeToFm("ඳ") },
  { key: ".", result: "ඟ", fm: unicodeToFm("ඟ") },
  { key: "v", result: "ඬ", fm: unicodeToFm("ඬ") },
  { key: "c", result: "ඦ", fm: unicodeToFm("ඦ") },
  { key: ",", result: "ඏ", fm: unicodeToFm("ඏ") },
  { key: "b", result: "ඐ", fm: unicodeToFm("ඐ") },
];

const VOWEL_EXAMPLES = [
  { keys: ["o", "s"], result: "දි", fm: unicodeToFm("දි") },
  { keys: ["o", "q"], result: "දු", fm: unicodeToFm("දු") },
  { keys: ["l", "q"], result: "කු", fm: unicodeToFm("කු") },
  { keys: [",", "q"], result: "ලු", fm: unicodeToFm("ලු") },
  { keys: ["r", "q"], result: "රු", fm: unicodeToFm("රු") },
  { keys: ["r", "e"], result: "රැ", fm: unicodeToFm("රැ") },
  { keys: ["u", "a"], result: "ම්", fm: unicodeToFm("ම්") },
  { keys: ["T", "a"], result: "ඕ", fm: unicodeToFm("ඕ") },
  { keys: ["f", "u", "a"], result: "මේ", fm: unicodeToFm("මේ") },
  { keys: ["f", "g", "`", "a"], result: "ට්‍රේ", fm: unicodeToFm("ට්‍රේ") },
  { keys: ["f", "o", "`", "d", "a"], result: "ද්‍රෝ", fm: unicodeToFm("ද්‍රෝ") },
];

function formatKeyCombo(parts) {
  return parts.length === 2 ? `${parts[0]}+${parts[1]}` : parts[0];
}

function buildConjunctRows(pairs) {
  return pairs.map((pair) => {
    const [first, , , second] = Array.from(pair.joined);
    const firstKey = CONSONANT_KEY_LABELS[first] ?? [first];
    const secondKey = CONSONANT_KEY_LABELS[second] ?? [second];
    return {
      unicode: pair.joined,
      fm: pair.legacy,
      keys: [formatKeyCombo(firstKey), "\\", formatKeyCombo(secondKey)],
    };
  });
}

const COMMON_CONJUNCT_ROWS = buildConjunctRows(
  SINHALA_CONJUNCT_CATEGORIES.common,
);
const RARE_CONJUNCT_ROWS = buildConjunctRows(SINHALA_CONJUNCT_CATEGORIES.rare);
</script>
