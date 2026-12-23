<template>
  <div v-if="activeTab === 'basics'" class="space-y-6">
    <section class="space-y-2">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h4 class="font-serif text-base font-bold">
          {{ translate("sinhala.ime.help.singlishVowels") }}
        </h4>
        <span class="text-xs text-base-content/55">
          {{ translate("sinhala.ime.help.singlishStandard") }}
        </span>
      </div>
      <ScrollableContainer>
        <div class="overflow-x-auto scrollbar-thin">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ translate("sinhala.ime.help.spelling") }}</th>
                <th>{{ translate("sinhala.ime.help.aliases") }}</th>
                <th>{{ translate("sinhala.ime.help.result") }}</th>
                <th>{{ translate("sinhala.ime.help.example") }}</th>
                <th v-if="showFmCode">
                  {{ translate("sinhala.ime.help.fmCode") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in VOWEL_ROWS" :key="row.primary">
                <td class="whitespace-nowrap font-mono text-xs font-semibold">
                  {{ row.primary }}
                </td>
                <td class="whitespace-nowrap font-mono text-xs text-base-content/65">
                  {{ row.aliases.length ? row.aliases.join(" / ") : "—" }}
                </td>
                <td class="font-abhaya text-lg" lang="si">
                  {{ row.independent }}
                </td>
                <td class="whitespace-nowrap">
                  <span class="font-mono text-xs text-base-content/75">
                    {{ row.exampleKey }}
                  </span>
                  <span class="mx-1 text-xs text-base-content/45">→</span>
                  <span class="font-abhaya text-lg" lang="si">
                    {{ row.example }}
                  </span>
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
        {{ translate("sinhala.ime.help.singlishConsonants") }}
      </h4>
      <ScrollableContainer>
        <div class="overflow-x-auto scrollbar-thin">
          <table class="table table-sm">
            <thead>
              <tr>
                <th class="w-28">{{ translate("sinhala.ime.help.group") }}</th>
                <th>{{ translate("sinhala.ime.help.mappings") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="group in SINGLISH_CONSONANT_HELP_GROUPS" :key="group.id">
                <td class="whitespace-nowrap text-xs font-medium text-base-content/75">
                  {{ translate(`sinhala.ime.help.consonantGroups.${group.id}`) }}
                </td>
                <td>
                  <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                    <span
                      v-for="item in group.items"
                      :key="item.glyph"
                      class="inline-flex items-baseline gap-1 whitespace-nowrap"
                    >
                      <span class="font-mono text-xs text-base-content/75">
                        {{ item.keys.join("/") }}
                      </span>
                      <span class="font-abhaya text-lg" lang="si">
                        {{ item.glyph }}
                      </span>
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ScrollableContainer>
    </section>
  </div>

  <div v-else class="space-y-6">
    <section class="space-y-2">
      <h4 class="font-serif text-base font-bold">
        {{ translate("sinhala.ime.help.singlishCombinations") }}
      </h4>
      <ScrollableContainer>
        <div class="overflow-x-auto scrollbar-thin">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ translate("sinhala.ime.help.spelling") }}</th>
                <th>{{ translate("sinhala.ime.help.result") }}</th>
                <th v-if="showFmCode">
                  {{ translate("sinhala.ime.help.fmCode") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in COMBINATION_ROWS" :key="row.result">
                <td class="whitespace-nowrap font-mono text-xs">
                  {{ row.keys.join(" · ") }}
                </td>
                <td class="font-abhaya text-lg" lang="si">{{ row.result }}</td>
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
        {{ translate("sinhala.commonConjuncts") }}
      </h4>
      <ScrollableContainer>
        <div class="overflow-x-auto scrollbar-thin">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ translate("sinhala.ime.help.spelling") }}</th>
                <th>{{ translate("sinhala.ime.help.result") }}</th>
                <th v-if="showFmCode">
                  {{ translate("sinhala.ime.help.fmCode") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in COMMON_CONJUNCT_ROWS" :key="row.unicode">
                <td class="whitespace-nowrap font-mono text-xs">
                  {{ row.spelling }}
                </td>
                <td class="font-abhaya text-lg" lang="si">{{ row.unicode }}</td>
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
                <th>{{ translate("sinhala.ime.help.spelling") }}</th>
                <th>{{ translate("sinhala.ime.help.result") }}</th>
                <th v-if="showFmCode">
                  {{ translate("sinhala.ime.help.fmCode") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in RARE_CONJUNCT_ROWS" :key="row.unicode">
                <td class="whitespace-nowrap font-mono text-xs">
                  {{ row.spelling }}
                </td>
                <td class="font-abhaya text-lg" lang="si">{{ row.unicode }}</td>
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
          <kbd class="kbd kbd-xs">\</kbd>
          <span>{{ translate("sinhala.ime.help.singlishJoinDesc") }}</span>
        </li>
        <li class="flex flex-wrap items-center gap-2">
          <kbd class="kbd kbd-xs">\\</kbd>
          <span>{{ translate("sinhala.ime.help.singlishBreakDesc") }}</span>
        </li>
        <li class="flex flex-wrap items-center gap-2">
          <kbd class="kbd kbd-xs">{{ keys.esc }}</kbd>
          <span>{{ translate("sinhala.ime.help.cancelPendingDesc") }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { usePlatformKeys } from "@/core/composables/usePlatformKeys";
import { useLocale } from "@/i18n";
import { SINHALA_CONJUNCT_CATEGORIES } from "@/features/tools/sinhala/utils/conjuncts";
import { unicodeToFm } from "@/features/tools/sinhala/utils/converter";
import {
  SINGLISH_COMBINATION_EXAMPLES,
  SINGLISH_CONSONANT_HELP_GROUPS,
  SINGLISH_CONSONANT_LABELS,
  SINGLISH_VOWEL_HELP_ROWS,
} from "@/features/tools/sinhala/utils/singlish-keymap";

defineProps({
  activeTab: {
    type: String,
    required: true,
    validator: (value) => value === "basics" || value === "combinations",
  },
  showFmCode: { type: Boolean, default: false },
});

const { t: translate } = useLocale();
const { keys } = usePlatformKeys();

const VOWEL_ROWS = SINGLISH_VOWEL_HELP_ROWS.map((row) => ({
  ...row,
  fm: unicodeToFm(row.example),
}));

const COMBINATION_ROWS = SINGLISH_COMBINATION_EXAMPLES.map((row) => ({
  ...row,
  fm: row.result
    .split(" · ")
    .map((part) => unicodeToFm(part))
    .join(" · "),
}));

function buildConjunctRows(pairs) {
  return pairs.map((pair) => {
    const [first, , , second] = Array.from(pair.joined);
    const firstKey = SINGLISH_CONSONANT_LABELS[first] ?? first;
    const secondKey = SINGLISH_CONSONANT_LABELS[second] ?? second;
    return {
      unicode: pair.joined,
      fm: pair.legacy,
      spelling: `${firstKey}\\${secondKey}a`,
    };
  });
}

const COMMON_CONJUNCT_ROWS = buildConjunctRows(
  SINHALA_CONJUNCT_CATEGORIES.common,
);
const RARE_CONJUNCT_ROWS = buildConjunctRows(SINHALA_CONJUNCT_CATEGORIES.rare);
</script>
