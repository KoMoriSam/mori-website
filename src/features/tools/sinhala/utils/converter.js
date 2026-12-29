import {
  FM_ABHAYA_LEGACY_ALIASES,
  FM_ABHAYA_MAPPINGS,
  FM_ABHAYA_UNICODE_ALIASES,
} from "./fm-map.js";
import {
  hasEnglishWordForm as hasEnglishLexeme,
  hasSinhalaLexeme,
} from "./lexicon.js";
import { SINHALA_CONJUNCT_CATEGORIES } from "./conjuncts.js";
import {
  SINHALA_BLOCK_RE,
  SINHALA_CONSONANT_RE,
  SINHALA_DEPENDENT_VOWEL_RE,
  SINHALA_INDEPENDENT_VOWEL_RE,
  SINHALA_LEXEME_RE,
  SINHALA_MODIFIER_RE,
  decodeDottedCircleFmSign,
  isAsciiAssignmentToken,
  isDottedTechOrDomainToken,
  isNonSinhalaNumericOrCodeToken,
  isOrthographicallyValidFmCore,
  isSlashJoinedLatinToken,
  isSnakeCaseToken,
  isStrictSinhalaWord,
  isUrlOrEmailToken,
  splitLatinCamelParts,
} from "./legacy-orthography.js";

// Conversion is performed with longest-match tries.  It is a single pass: text
// emitted by one mapping can never be consumed by a later mapping.

const SINHALA_VIRAMA = "්";
const ZERO_WIDTH_JOINER = "\u200d";
const SINHALA_PREBASE_SIGNS = new Set(["ෙ"]);
const SINHALA_JOINERS = new Set(["\u200c", "\u200d"]);
const COMPACT_DA_FORMS = new Map([
  ["දා", "Þ"],
  ["දැ", "±"],
  ["ඤා", "Ø"],
  ["ඥා", "×"],
  ["ඳා", "\\"],
  ["ඳැ", "ƒ"],
  ["න්‍ද", "‡"],
  ["න්‍දා", "ˆ"],
  ["ද්‍ය", "µ"],
]);
const NONCOMPACT_DA_BASES = [
  { unicode: "ඳ", legacy: "|" },
  { unicode: "න්‍ද", legacy: "Jo" },
];
const COMPACT_DA_BASES = [
  { unicode: "ඳ", legacy: "|" },
  { unicode: "න්‍ද", legacy: "‡" },
];
const FM_STACKED_VOWEL_FORMS = [
  ["ා", "", "d", "", "ා"],
  ["ැ", "", "e", "", "ැ"],
  ["ෑ", "", "E", "", "ෑ"],
  ["ි", "", "s", "", "ි"],
  ["ී", "", "S", "", "ී"],
  ["ු", "", "q", "", "ු"],
  ["ූ", "", "Q", "", "ූ"],
  ["ෘ", "", "D", "", "ෘ"],
  ["ෲ", "", "DD", "", "ෲ"],
  ["ෙ", "f", "", "ෙ", ""],
  ["ේ", "f", "a", "ෙ", "්"],
  ["ෛ", "ff", "", "ෛ", ""],
  ["ො", "f", "d", "ෙ", "ා"],
  ["ෝ", "f", "da", "ෙ", "ා්"],
  ["ෞ", "f", "!", "ෙ", "ෟ"],
  ["ෟ", "", "!", "", "ෟ"],
];
const SINHALA_DEPENDENT_SIGNS = new Set([
  "ං",
  "ඃ",
  "ා",
  "ැ",
  "ෑ",
  "ි",
  "ී",
  "ු",
  "ූ",
  "ෘ",
  "ෲ",
  "ෙ",
  "ේ",
  "ෛ",
  "ො",
  "ෝ",
  "ෞ",
  "ෟ",
]);
const MAX_DERIVED_LEGACY_SEQUENCE = 8;
const SINHALA_RAKAR = "්‍ර";
const SINHALA_REPAYA = "ර්‍";
const LEGACY_REPAYA_MARKER = "\u{f0000}";
const DEDICATED_REPAYA_BASES = new Set(["ණ", "ය"]);
// In both Libre source families these consonants rise above the ordinary
// consonant height, so the raised FM reph slot is needed after them.
const TALL_REPAYA_BASES = new Set(Array.from("ඛචඡජඣටඨඩඪණඬථධඵබමඹරව"));
const REORDERED_RAKAR_SUFFIXES = [
  ["%s", "s%"],
  ["%S", "S%"],
];
const ALWAYS_DEDICATED_NDA_SIGNS = new Set(["ි", "ී", "ු", "ූ"]);
const COMPACT_DA_SUFFIX_SIGNS = new Set([
  "ා",
  "ැ",
  "ෑ",
  "ෘ",
  "ෲ",
  "ෙ",
  "ේ",
  "ෛ",
  "ො",
  "ෝ",
  "ෞ",
  "ෟ",
]);
const FM_DA_U_ENDINGS = new Map([
  ["ු", "ÿ"],
  ["ූ", "¥"],
]);

function combineLegacyModifier(
  baseLegacy,
  baseTarget,
  modifierLegacy,
  modifierTarget,
) {
  const dedicatedEnding = FM_DA_U_ENDINGS.get(modifierTarget);
  if (dedicatedEnding && baseTarget.endsWith("ද") && baseLegacy.endsWith("o")) {
    return baseLegacy.slice(0, -1) + dedicatedEnding;
  }

  return SINHALA_PREBASE_SIGNS.has(modifierTarget)
    ? modifierLegacy + baseLegacy
    : baseLegacy + modifierLegacy;
}

function combineStackedVowel(baseLegacy, baseTarget, sign, prefix, suffix) {
  const dedicatedEnding = FM_DA_U_ENDINGS.get(sign);
  if (dedicatedEnding && baseTarget.endsWith("ද") && baseLegacy.endsWith("o")) {
    return baseLegacy.slice(0, -1) + dedicatedEnding;
  }

  return prefix + baseLegacy + suffix;
}

function isSinhalaConsonant(character) {
  const cp = character?.codePointAt(0) ?? 0;
  return cp >= 0x0d9a && cp <= 0x0dc6;
}

function isSinhalaBaseCluster(target) {
  const chars = Array.from(target);
  if (!chars.length || !isSinhalaConsonant(chars[0])) return false;
  if (!isSinhalaConsonant(chars.at(-1))) return false;
  return chars.every(
    (character) =>
      isSinhalaConsonant(character) ||
      character === SINHALA_VIRAMA ||
      SINHALA_JOINERS.has(character),
  );
}

function isSinhalaModifier(target) {
  const first = Array.from(target)[0];
  return first === SINHALA_VIRAMA || SINHALA_DEPENDENT_SIGNS.has(first);
}

function deriveSemanticMappings(seedMappings) {
  const byLegacy = new Map(
    seedMappings.map(({ legacy, unicode }) => [legacy, unicode]),
  );
  const originalLegacy = new Set(byLegacy.keys());
  const modifiers = [...byLegacy].filter(([, target]) =>
    isSinhalaModifier(target),
  );

  let changed = true;
  while (changed) {
    changed = false;
    const bases = [...byLegacy].filter(([, target]) =>
      isSinhalaBaseCluster(target),
    );

    for (const [baseLegacy, baseTarget] of bases) {
      for (const [modifierLegacy, modifierTarget] of modifiers) {
        // A yansaya/rakar cluster may take a vowel sign, but recursively adding
        // another virama-led yansaya/rakar would create implausible chains.
        if (
          modifierTarget.startsWith(SINHALA_VIRAMA) &&
          (baseTarget.endsWith("ය") || baseTarget.endsWith("ර"))
        ) {
          continue;
        }

        // Rakar u/uu use the shared ae/aae slots at text-encoding time.
        // Do not derive the unusable generic %q/%Q glyph sequences.
        if (
          baseTarget.endsWith("ර") &&
          (modifierTarget === "ු" || modifierTarget === "ූ")
        ) {
          continue;
        }

        const legacy = combineLegacyModifier(
          baseLegacy,
          baseTarget,
          modifierLegacy,
          modifierTarget,
        );
        if (
          legacy.length > MAX_DERIVED_LEGACY_SEQUENCE ||
          byLegacy.has(legacy)
        ) {
          continue;
        }

        byLegacy.set(legacy, baseTarget + modifierTarget);
        changed = true;
      }
    }
  }

  return [...byLegacy]
    .filter(([legacy]) => !originalLegacy.has(legacy))
    .map(([legacy, unicode]) => ({ legacy, unicode }));
}

function deriveVisualVowelMappings(baseMappings, seedMappings) {
  const byLegacy = new Map(
    seedMappings.map(({ legacy, unicode }) => [legacy, unicode]),
  );
  const derived = [];

  for (const { legacy: baseLegacy, unicode: baseUnicode } of baseMappings) {
    for (const [sign, prefix, suffix] of FM_STACKED_VOWEL_FORMS) {
      const legacy = prefix + baseLegacy + suffix;
      if (byLegacy.has(legacy)) continue;

      const unicode = baseUnicode + sign;
      byLegacy.set(legacy, unicode);
      derived.push({ legacy, unicode });
    }
  }

  return derived;
}

function deriveBraidedGlyphAliases(baseMappings, glyphMappings) {
  const singleGlyphTargets = new Map(
    FM_ABHAYA_MAPPINGS.filter(
      ({ legacy }) => Array.from(legacy).length === 1,
    ).map(({ legacy, unicode }) => [legacy, unicode]),
  );
  const vowelForms = new Map(
    FM_STACKED_VOWEL_FORMS.map((form) => [form[0], form]),
  );
  const aliases = [];
  for (const { legacy: braidedCore, unicode: braidedTarget } of baseMappings) {
    const endingSlot = Array.from(braidedCore).at(-1);
    const plainTarget = singleGlyphTargets.get(endingSlot);
    if (!plainTarget || !isSinhalaConsonant(plainTarget)) continue;
    // A multi-piece base such as `Co keeps C and substitutes only the final
    // Da piece. The braid changes the complete base, not just its last letter.
    const leadingPieces = braidedCore.slice(0, -endingSlot.length);
    for (const { legacy, unicode } of glyphMappings) {
      if (legacy.includes("`") || !unicode.startsWith(plainTarget)) continue;
      const sign = unicode.slice(plainTarget.length).normalize("NFC");
      if (sign !== SINHALA_VIRAMA && !SINHALA_DEPENDENT_SIGNS.has(sign))
        continue;
      const [, prefix = "", suffix = "a"] = vowelForms.get(sign) ?? [];
      // Ordinary letters + marks already follow the generic composition rule.
      // Only dedicated alternates (e.g. Ñ/Ê/ä/ÿ/Þ) need another glyph alias.
      if (legacy === prefix + endingSlot + suffix || !legacy.startsWith(prefix))
        continue;
      aliases.push([
        prefix + leadingPieces + legacy.slice(prefix.length),
        braidedTarget + sign,
      ]);
    }
  }
  return aliases;
}

function deriveSpecialVowelCombinations(seedMappings, legacyAliases) {
  const byLegacy = new Map(
    seedMappings.map(({ legacy, unicode }) => [legacy, unicode]),
  );
  for (const [legacy, unicode] of legacyAliases) {
    if (!byLegacy.has(legacy)) byLegacy.set(legacy, unicode);
  }
  const bases = seedMappings.filter(({ unicode }) => {
    const chars = Array.from(unicode);
    return chars.length === 1 && isSinhalaConsonant(chars[0]);
  });
  const baseLegacyByUnicode = new Map(
    bases.map(({ legacy, unicode }) => [unicode, legacy]),
  );
  const formBySign = new Map(
    FM_STACKED_VOWEL_FORMS.map((form) => [form[0], form]),
  );
  const sourceEntries = [
    ...FM_ABHAYA_MAPPINGS.map((entry, index) => ({
      ...entry,
      sourceRank: 0,
      sourceIndex: index,
    })),
    ...[...legacyAliases].map(([legacy, unicode], index) => ({
      legacy,
      unicode,
      sourceRank: 1,
      sourceIndex: index,
    })),
  ];
  const specialEndings = sourceEntries
    .map(({ legacy, unicode, ...source }) => {
      const [baseUnicode, finalSign, ...rest] = Array.from(unicode);
      const baseLegacy = baseLegacyByUnicode.get(baseUnicode);
      const form = formBySign.get(finalSign);
      if (!baseLegacy || !form || rest.length) return null;

      const [, prefix, suffix] = form;
      const genericLegacy = prefix + baseLegacy + suffix;
      // The historical ඟෙ/ඟෝ cores also seed deliberately stacked vowel
      // signs, even though their spelling now uses the ordinary Õ base slot.
      const isContextualNgaEnding = unicode === "ඟෙ" || unicode === "ඟෝ";
      if (legacy === genericLegacy && !isContextualNgaEnding) return null;

      return {
        legacy,
        unicode,
        ...source,
        combinationLegacy: legacy,
      };
    })
    .filter(Boolean)
    // A visually ordered FM sequence can represent more than one unusual
    // Unicode mark order. Prefer the longest known core when resolving it.
    .sort(
      (left, right) =>
        right.legacy.length - left.legacy.length ||
        left.sourceRank - right.sourceRank ||
        left.sourceIndex - right.sourceIndex,
    );
  const derived = [];

  for (const specialEnding of specialEndings) {
    const [baseUnicode, finalSign] = Array.from(specialEnding.unicode);

    for (const [
      leadingSign,
      prefix,
      suffix,
      shapePrefix,
      shapeSuffix,
    ] of FM_STACKED_VOWEL_FORMS) {
      if (["ු", "ූ"].includes(finalSign) && ["ු", "ූ"].includes(leadingSign)) {
        continue;
      }
      const legacy = prefix + specialEnding.combinationLegacy + suffix;
      const unicode = baseUnicode + shapePrefix + finalSign + shapeSuffix;
      if (legacy.length > MAX_DERIVED_LEGACY_SEQUENCE) continue;

      const existing = byLegacy.get(legacy);
      if (existing !== undefined) continue;

      byLegacy.set(legacy, unicode);
      derived.push({
        legacy,
        unicode,
        shapeTargets: [
          shapePrefix,
          baseUnicode + finalSign,
          shapeSuffix,
        ].filter(Boolean),
      });
    }
  }

  return derived;
}

function addNoncanonicalRakarMappings(byLegacy) {
  const canonicalEntries = [...byLegacy];

  // Add complete aliases so a shorter base-plus-vowel match cannot consume the
  // input before the reordered rakar sequence is considered.
  for (const [
    canonicalSuffix,
    noncanonicalSuffix,
  ] of REORDERED_RAKAR_SUFFIXES) {
    for (const [legacy, unicode] of canonicalEntries) {
      if (!legacy.endsWith(canonicalSuffix)) continue;

      const alias =
        legacy.slice(0, -canonicalSuffix.length) + noncanonicalSuffix;
      const existing = byLegacy.get(alias);
      if (existing !== undefined && existing !== unicode) {
        throw new Error(
          `FM Abhaya reordered rakar collision for ${JSON.stringify(alias)}: ` +
            `${JSON.stringify(existing)} vs ${JSON.stringify(unicode)}`,
        );
      }
      byLegacy.set(alias, unicode);
    }
  }

  // Scope a/A aliases to valid base clusters. A global a% swap would corrupt
  // canonical long-vowel forms such as fla% and f;a%.
  for (const [legacy, unicode] of canonicalEntries) {
    if (!isSinhalaBaseCluster(unicode)) continue;
    if (unicode.endsWith("ය") || unicode.endsWith("ර")) continue;

    const target = unicode + SINHALA_RAKAR + SINHALA_VIRAMA;
    for (const virama of ["a", "A"]) {
      const alias = legacy + virama + "%";
      const existing = byLegacy.get(alias);
      if (existing !== undefined && existing !== target) {
        throw new Error(
          `FM Abhaya reordered rakar collision for ${JSON.stringify(alias)}: ` +
            `${JSON.stringify(existing)} vs ${JSON.stringify(target)}`,
        );
      }
      byLegacy.set(alias, target);
    }
  }
}

function preserveInvalidPostRakarUSequences(legacyMap) {
  const rakarBases = [...legacyMap].filter(([, unicode]) =>
    unicode.endsWith(SINHALA_RAKAR),
  );

  for (const [legacy] of rakarBases) {
    for (const suffix of ["q", "Q"]) {
      const legacySequence = legacy + suffix;
      legacyMap.set(legacySequence, legacySequence);
    }
  }
}

function buildTrie(entries) {
  const root = { next: new Map(), value: undefined };

  for (const [source, target] of entries) {
    if (!source) continue;
    let node = root;
    for (const character of source) {
      let child = node.next.get(character);
      if (!child) {
        child = { next: new Map(), value: undefined };
        node.next.set(character, child);
      }
      node = child;
    }
    node.value = target;
  }

  return root;
}

function convertLongest(input, trie, omitUnmappedSinhalaJoiners = false, onMatch) {
  const characters = Array.from(input);
  let output = "";

  for (let index = 0; index < characters.length; ) {
    let node = trie;
    let cursor = index;
    let matchedValue;
    let matchedEnd = index;

    while (cursor < characters.length) {
      node = node.next.get(characters[cursor]);
      if (!node) break;
      cursor += 1;
      if (node.value !== undefined) {
        matchedValue = node.value;
        matchedEnd = cursor;
      }
    }

    if (matchedValue !== undefined) {
      onMatch?.(characters.slice(index, matchedEnd).join(""), matchedValue);
      output += matchedValue;
      index = matchedEnd;
    } else {
      onMatch?.(characters[index], characters[index]);
      if (
        !omitUnmappedSinhalaJoiners ||
        characters[index] !== ZERO_WIDTH_JOINER ||
        characters[index - 1] !== SINHALA_VIRAMA ||
        (!isSinhalaConsonant(characters[index - 2]) &&
          !isSinhalaConsonant(characters[index + 1]))
      ) {
        output += characters[index];
      }
      index += 1;
    }
  }

  return output;
}

function decomposeSinhalaConjuncts(input) {
  const characters = Array.from(input);

  return characters
    .filter((character, index) => {
      if (
        character !== ZERO_WIDTH_JOINER ||
        characters[index - 1] !== SINHALA_VIRAMA
      ) {
        return true;
      }

      const precedingConsonant = characters[index - 2];
      const followingConsonant = characters[index + 1];
      return (
        precedingConsonant === "ර" ||
        followingConsonant === "ය" ||
        followingConsonant === "ර" ||
        followingConsonant === undefined
      );
    })
    .join("");
}

function decomposeSinhalaTouchingLetters(input) {
  // Unicode writes touching letters as C + ZWJ + virama + C. FM has no
  // separate touching-letter slots, so retain the letters and virama only.
  return input.replace(
    /([\u0d9a-\u0dc6])\u200d(?=්[\u0d9a-\u0dc6])/gu,
    "$1",
  );
}

function applyPaliSpellingOptions(input, options) {
  let output = input;
  if (options.touchingConjuncts) {
    // A lookahead keeps the next consonant available for overlapping chains.
    // Already joined/reduced forms contain ZWJ after virama and are untouched.
    output = output.replace(
      /([\u0d9a-\u0dc6])[\u200c\u200d]?්\u200c?(?=[\u0d9a-\u0dc6])/gu,
      "$1‍්",
    );
  }
  if (options.removePaliHalForms) {
    const vowels = {
      ඒ: "එ",
      ඕ: "ඔ",
      "ේ": "ෙ",
      "ෝ": "ො",
      "ෝ": "ො",
      "ේ": "ෙ",
    };
    output = output.replace(/ඒ|ඕ|ේ|ෝ|ෝ|ේ/gu, (sign) => vowels[sign]);
  }
  return output;
}

function applyReducedFormOptions(input, options) {
  let output = input;
  if (options.normalizeReducedForms) {
    if (options.preserveRepaya !== false) {
      output = output.replace(
        /ර[\u200c\u200d]?්[\u200c\u200d]?(?=[ක-ෆ])/gu,
        SINHALA_REPAYA,
      );
    }
    if (options.preserveYansaya !== false) {
      output = output.replace(
        /(?<=[ක-ෆ])[\u200c\u200d]?්[\u200c\u200d]?(?=ය)/gu,
        "්‍",
      );
    }
    if (options.preserveRakaransaya !== false) {
      output = output.replace(
        /(?<=[ක-ෆ])[\u200c\u200d]?්[\u200c\u200d]?(?=ර)/gu,
        "්‍",
      );
    }
  }
  if (options.preserveRepaya === false) {
    output = output.replaceAll(SINHALA_REPAYA, "ර්");
  }
  if (options.preserveYansaya === false) {
    const yansaya = options.preserveRepaya === false ? /්‍ය/gu : /(?<!ර)්‍ය/gu;
    output = output.replace(yansaya, "්ය");
  }
  if (options.preserveRakaransaya === false) {
    const rakaransaya =
      options.preserveRepaya === false ? /්‍ර/gu : /(?<!ර)්‍ර/gu;
    output = output.replace(rakaransaya, "්ර");
  }
  return output;
}

function encodeRakarUVowels(input) {
  // FM reuses rakar + ae/aae for rakar + u/uu. The reverse reading stays
  // ae/aae because legacy bytes cannot preserve this vowel distinction.
  const characters = Array.from(input);
  let inRakarSigns = false;
  return characters
    .map((character, index) => {
      if (
        character === "ර" &&
        characters[index - 1] === ZERO_WIDTH_JOINER &&
        characters[index - 2] === SINHALA_VIRAMA
      ) {
        inRakarSigns = true;
      } else if (!isSinhalaStackedSign(character)) {
        inRakarSigns = false;
      }
      if (inRakarSigns && character === "ු") return "ැ";
      if (inRakarSigns && character === "ූ") return "ෑ";
      return character;
    })
    .join("");
}

function composeRakarUForms(input) {
  // Still accept separated sequences from older documents, even though new
  // Unicode input now uses the shared %e/%E convention.
  const characters = Array.from(input);
  return characters
    .map((character, index) => {
      if (
        character === SINHALA_VIRAMA &&
        characters[index + 1] === "ර" &&
        hasRakarUFormTail(characters, index + 2)
      ) {
        return character + ZERO_WIDTH_JOINER;
      }
      return character;
    })
    .join("");
}

function hasRakarUFormTail(characters, startIndex) {
  for (let index = startIndex; index < characters.length; index += 1) {
    const character = characters[index];
    if (!isSinhalaStackedSign(character)) return false;
    if (character === "ු" || character === "ූ") return true;
  }
  return false;
}

function isSinhalaStackedSign(character) {
  return character === SINHALA_VIRAMA || SINHALA_DEPENDENT_SIGNS.has(character);
}

function decomposeStackedSinhalaVowelSigns(input) {
  const characters = Array.from(input);
  return characters
    .map((character, index) => {
      if (
        !["ේ", "ො", "ෝ", "ෞ"].includes(character) ||
        !hasUOrUuInDependentSignRun(characters, index) ||
        (!isSinhalaStackedSign(characters[index - 1]) &&
          !isSinhalaStackedSign(characters[index + 1]))
      ) {
        return character;
      }
      return character.normalize("NFD");
    })
    .join("");
}

function hasUOrUuInDependentSignRun(characters, index) {
  let start = index;
  while (isSinhalaStackedSign(characters[start - 1])) start -= 1;
  for (
    let cursor = start;
    isSinhalaStackedSign(characters[cursor]);
    cursor += 1
  ) {
    if (characters[cursor] === "ු" || characters[cursor] === "ූ") return true;
  }
  return false;
}

function restoreLogicalRepayaFromLegacy(input) {
  const characters = Array.from(input);
  const output = [];
  for (const character of characters) {
    if (character !== LEGACY_REPAYA_MARKER) {
      output.push(character);
      continue;
    }

    let baseIndex = output.length - 1;
    while (isSinhalaStackedSign(output[baseIndex])) baseIndex -= 1;
    if (
      output[baseIndex] === "ය" &&
      output[baseIndex - 1] === ZERO_WIDTH_JOINER &&
      output[baseIndex - 2] === SINHALA_VIRAMA
    ) {
      baseIndex -= 3;
    }
    if (isSinhalaConsonant(output[baseIndex])) {
      output.splice(baseIndex, 0, ...SINHALA_REPAYA);
    } else {
      output.push(...SINHALA_REPAYA);
    }
  }
  return output.join("");
}

const backtickBaseMappings = [...FM_ABHAYA_LEGACY_ALIASES]
  .filter(
    ([legacy, unicode]) =>
      legacy.startsWith("`") && isSinhalaBaseCluster(unicode),
  )
  .map(([legacy, unicode]) => ({ legacy, unicode }));

const braidedGlyphAliases = deriveBraidedGlyphAliases(backtickBaseMappings, [
  ...FM_ABHAYA_MAPPINGS,
  ...[...FM_ABHAYA_LEGACY_ALIASES].map(([legacy, unicode]) => ({
    legacy,
    unicode,
  })),
]);
const legacyAliases = new Map(FM_ABHAYA_LEGACY_ALIASES);
for (const [legacy, unicode] of braidedGlyphAliases) {
  const existing = legacyAliases.get(legacy);
  if (existing !== undefined && existing !== unicode) {
    throw new Error(
      `Conflicting braided FM glyph alias: ${JSON.stringify(legacy)}`,
    );
  }
  legacyAliases.set(legacy, unicode);
}
const braidedVowelMappings = braidedGlyphAliases.map(([legacy, unicode]) => ({
  legacy,
  unicode,
}));

const contextualBaseMappings = [
  ...FM_ABHAYA_MAPPINGS.filter(({ unicode }) => ["ඟ", "ඳ"].includes(unicode)),
  ...backtickBaseMappings,
];

const visualVowelMappings = deriveVisualVowelMappings(contextualBaseMappings, [
  ...FM_ABHAYA_MAPPINGS,
  ...backtickBaseMappings,
  ...braidedVowelMappings,
]);

const semanticMappings = deriveSemanticMappings([
  ...FM_ABHAYA_MAPPINGS,
  ...backtickBaseMappings,
  ...braidedVowelMappings,
  ...visualVowelMappings,
]);

export const FM_ABHAYA_DERIVED_MAPPINGS = [
  ...visualVowelMappings,
  ...semanticMappings,
  ...deriveSpecialVowelCombinations(
    [...FM_ABHAYA_MAPPINGS, ...visualVowelMappings, ...semanticMappings],
    legacyAliases,
  ),
].map((entry) => ({
  ...entry,
  unicode: decomposeStackedSinhalaVowelSigns(entry.unicode),
}));

const legacyToUnicodeMap = new Map(
  FM_ABHAYA_MAPPINGS.map(({ unicode, legacy }) => [legacy, unicode]),
);
for (const { legacy, unicode } of FM_ABHAYA_DERIVED_MAPPINGS) {
  if (!legacyToUnicodeMap.has(legacy)) legacyToUnicodeMap.set(legacy, unicode);
}
for (const [legacy, unicode] of legacyAliases) {
  const existing = legacyToUnicodeMap.get(legacy);
  if (existing !== undefined && existing !== unicode) {
    throw new Error(
      `FM Abhaya legacy alias collision for ${JSON.stringify(legacy)}: ` +
        `${JSON.stringify(existing)} vs ${JSON.stringify(unicode)}`,
    );
  }
  legacyToUnicodeMap.set(legacy, unicode);
}
for (const pair of SINHALA_CONJUNCT_CATEGORIES.rare) {
  if (!legacyToUnicodeMap.has(pair.legacy)) {
    legacyToUnicodeMap.set(pair.legacy, pair.unicode);
  }
}
addNoncanonicalRakarMappings(legacyToUnicodeMap);

const unicodeToLegacyMap = new Map(
  FM_ABHAYA_MAPPINGS.map(({ unicode, legacy }) => [unicode, legacy]),
);
const explicitUnicodeToLegacyMap = new Map(unicodeToLegacyMap);
// Derived mappings fill combinations absent from the explicit source table.
// Explicit mappings keep priority, preserving special glyph sequences such as
// .= for ගු instead of the generic .q decomposition.
for (const { legacy, unicode } of FM_ABHAYA_DERIVED_MAPPINGS) {
  const dedicatedBase = explicitUnicodeToLegacyMap.get(Array.from(unicode)[0]);
  if (legacy.includes("`") && dedicatedBase && !dedicatedBase.includes("`")) {
    // Input-only visual aliases must not outrank the original base slot and
    // its compositional vowels, including forms absent from the explicit map.
    continue;
  }
  const existing = unicodeToLegacyMap.get(unicode);
  if (
    existing === undefined ||
    (!explicitUnicodeToLegacyMap.has(unicode) &&
      existing.includes("`") &&
      !legacy.includes("`"))
  ) {
    // Braided spelling is accepted input, not a reason to replace an existing
    // dedicated base slot (e.g. [d must remain preferred over `Cod).
    unicodeToLegacyMap.set(unicode, legacy);
  }
}
for (const [unicode, legacy] of FM_ABHAYA_UNICODE_ALIASES) {
  unicodeToLegacyMap.set(unicode, legacy);
}
for (const [legacy, unicode] of legacyAliases) {
  if (isSinhalaBaseCluster(unicode) && !unicodeToLegacyMap.has(unicode)) {
    unicodeToLegacyMap.set(unicode, legacy);
  }
}
for (const pair of SINHALA_CONJUNCT_CATEGORIES.rare) {
  unicodeToLegacyMap.set(pair.unicode, pair.legacy);
}
// Compose missing vowels around a complete mapped consonant cluster, keeping
// dedicated spellings first. These text-only fallbacks add no font ligatures.
const compositionalVowelMappings = new Map();
// Reuse each consonant's dedicated i/ii/ee core before H/% instead of
// putting a generic vowel on its ordinary form. These are text mappings,
// not new font ligatures; explicit cluster spellings keep their priority.
for (const { unicode: base, legacy: baseLegacy } of FM_ABHAYA_MAPPINGS) {
  // Initial ra belongs to the independent reph-ordering rules, not this
  // post-base yansaya/rakar vowel placement rule.
  if (
    base === "ර" ||
    Array.from(base).length !== 1 ||
    !isSinhalaConsonant(base)
  )
    continue;
  for (const [
    sign,
    prefix,
    suffix,
    shapePrefix,
    shapeSuffix,
  ] of FM_STACKED_VOWEL_FORMS) {
    if (!["ි", "ී", "ේ"].includes(sign)) continue;
    const core = explicitUnicodeToLegacyMap.get(base + sign);
    if (!core || core === prefix + baseLegacy + suffix) continue;
    for (const [reduced, ending] of [
      ["්‍ය", "H"],
      [SINHALA_RAKAR, "%"],
    ]) {
      const target = base + reduced + sign;
      const legacy = core + ending;
      if (explicitUnicodeToLegacyMap.has(target)) {
        // Dedicated cluster cores govern new output; keep the previous
        // vowel-core + reduced suffix spelling readable in older documents.
        if (!legacyToUnicodeMap.has(legacy)) {
          compositionalVowelMappings.set(legacy, target);
        }
        continue;
      }
      const existing = legacyToUnicodeMap.get(legacy);
      if (existing !== undefined && existing.normalize("NFC") !== target)
        continue;
      unicodeToLegacyMap.set(target, legacy);
      unicodeToLegacyMap.set(
        base + reduced + shapePrefix + shapeSuffix,
        legacy,
      );
      compositionalVowelMappings.set(legacy, target);
      for (const alias of [
        prefix + baseLegacy + suffix + ending,
        prefix + baseLegacy + ending + suffix,
      ]) {
        if (
          !legacyToUnicodeMap.has(alias) &&
          !compositionalVowelMappings.has(alias)
        ) {
          compositionalVowelMappings.set(alias, target);
        }
      }
    }
  }
}
for (const { unicode: base, legacy: baseLegacy } of FM_ABHAYA_MAPPINGS) {
  if (Array.from(base).length !== 1 || !isSinhalaConsonant(base)) continue;
  for (const [reduced, suffix] of [
    ["්‍ය", "H"],
    [SINHALA_RAKAR, "%"],
  ]) {
    const target = base + reduced;
    const legacy = baseLegacy + suffix;
    if (unicodeToLegacyMap.has(target) || legacyToUnicodeMap.has(legacy))
      continue;
    unicodeToLegacyMap.set(target, legacy);
    compositionalVowelMappings.set(legacy, target);
  }
}
for (const [base, baseLegacy] of [...unicodeToLegacyMap]) {
  if (!isSinhalaBaseCluster(base)) continue;
  for (const [sign, prefix, suffix] of FM_STACKED_VOWEL_FORMS) {
    const target = base + sign;
    if (unicodeToLegacyMap.has(target)) continue;
    if (base.endsWith(SINHALA_RAKAR) && ["ු", "ූ"].includes(sign)) continue;
    const legacy = combineStackedVowel(baseLegacy, base, sign, prefix, suffix);
    const existing =
      legacyToUnicodeMap.get(legacy) ?? compositionalVowelMappings.get(legacy);
    const sharedGlyph = SINHALA_CONJUNCT_CATEGORIES.rare.some(
      (pair) => pair.sharedUnicode && pair.unicode === base,
    );
    if (
      existing !== undefined &&
      existing.normalize("NFC") !== target &&
      !sharedGlyph
    )
      continue;
    unicodeToLegacyMap.set(target, legacy);
    if (existing === undefined) compositionalVowelMappings.set(legacy, target);
  }
}

const shapeTargetsByLegacy = new Map(
  FM_ABHAYA_DERIVED_MAPPINGS.filter(({ shapeTargets }) => shapeTargets).map(
    ({ legacy, shapeTargets }) => [legacy, shapeTargets],
  ),
);

export const FM_ABHAYA_LEGACY_MAPPINGS = [...legacyToUnicodeMap].map(
  ([legacy, unicode]) => {
    const shapeTargets = shapeTargetsByLegacy.get(legacy);
    return {
      legacy,
      unicode,
      ...(shapeTargets ? { shapeTargets } : {}),
    };
  },
);

const nonCompactDaUnicodeToLegacyMap = new Map(unicodeToLegacyMap);
for (const base of NONCOMPACT_DA_BASES) {
  nonCompactDaUnicodeToLegacyMap.set(base.unicode, base.legacy);
  for (const [sign, prefix, suffix] of FM_STACKED_VOWEL_FORMS) {
    const unicode = base.unicode + sign;
    const dedicatedNdaEnding =
      base.unicode === "ඳ" && ALWAYS_DEDICATED_NDA_SIGNS.has(sign)
        ? explicitUnicodeToLegacyMap.get(unicode)
        : undefined;
    nonCompactDaUnicodeToLegacyMap.set(
      unicode,
      dedicatedNdaEnding ??
        combineStackedVowel(base.legacy, base.unicode, sign, prefix, suffix),
    );
  }
}
const compactDaUnicodeToLegacyMap = new Map(nonCompactDaUnicodeToLegacyMap);
for (const base of COMPACT_DA_BASES) {
  compactDaUnicodeToLegacyMap.set(base.unicode, base.legacy);
  for (const [sign, prefix, suffix] of FM_STACKED_VOWEL_FORMS) {
    if (!COMPACT_DA_SUFFIX_SIGNS.has(sign)) continue;
    const unicode = base.unicode + sign;
    compactDaUnicodeToLegacyMap.set(
      unicode,
      explicitUnicodeToLegacyMap.get(unicode) ?? prefix + base.legacy + suffix,
    );
  }
}
for (const [unicode, legacy] of COMPACT_DA_FORMS) {
  compactDaUnicodeToLegacyMap.set(unicode, legacy);
}
for (const [unicode, compactLegacy] of COMPACT_DA_FORMS) {
  const characters = Array.from(unicode);
  const finalSign = characters.at(-1);
  if (!SINHALA_DEPENDENT_SIGNS.has(finalSign)) continue;

  const baseUnicode = characters.slice(0, -1).join("");
  const nonCompactLegacy = nonCompactDaUnicodeToLegacyMap.get(unicode);
  if (!nonCompactLegacy) continue;

  const stackedUnicode = baseUnicode + "ෙ" + finalSign;
  nonCompactDaUnicodeToLegacyMap.set(stackedUnicode, "f" + nonCompactLegacy);
  compactDaUnicodeToLegacyMap.set(stackedUnicode, "f" + compactLegacy);

  if (finalSign === "ා") {
    nonCompactDaUnicodeToLegacyMap.set(
      baseUnicode + "ෝ",
      "f" + nonCompactLegacy + "a",
    );
    compactDaUnicodeToLegacyMap.set(
      baseUnicode + "ෝ",
      "f" + compactLegacy + "a",
    );
    nonCompactDaUnicodeToLegacyMap.set(
      baseUnicode + "ො",
      "f" + nonCompactLegacy,
    );
    nonCompactDaUnicodeToLegacyMap.set(
      baseUnicode + "ෝ",
      "f" + nonCompactLegacy + "a",
    );
    compactDaUnicodeToLegacyMap.set(baseUnicode + "ො", "f" + compactLegacy);
    compactDaUnicodeToLegacyMap.set(
      baseUnicode + "ෝ",
      "f" + compactLegacy + "a",
    );
  }
}
preserveInvalidPostRakarUSequences(legacyToUnicodeMap);
const legacyDecodeMap = new Map(legacyToUnicodeMap);
legacyDecodeMap.set("_", LEGACY_REPAYA_MARKER);
legacyDecodeMap.set("–", LEGACY_REPAYA_MARKER);
legacyDecodeMap.set("œ", "්‍ය" + LEGACY_REPAYA_MARKER);
for (const [legacy, target] of compositionalVowelMappings) {
  legacyDecodeMap.set(legacy, target);
}
for (const [unicode, legacy] of compactDaUnicodeToLegacyMap) {
  if (!legacyDecodeMap.has(legacy) && !/ො/u.test(unicode)) {
    legacyDecodeMap.set(legacy, unicode);
  }
}
let legacyTrie = buildTrie([...legacyDecodeMap]);

function addSeparatedSpecialUEndingAliases(unicodeMap) {
  const baseLegacyByUnicode = new Map(
    FM_ABHAYA_MAPPINGS.filter(
      ({ unicode }) =>
        Array.from(unicode).length === 1 && isSinhalaConsonant(unicode),
    ).map(({ unicode, legacy }) => [unicode, legacy]),
  );

  for (const { unicode, legacy } of FM_ABHAYA_MAPPINGS) {
    const [base, finalSign, ...rest] = Array.from(unicode);
    if (rest.length || !["ු", "ූ"].includes(finalSign)) continue;
    const baseLegacy = baseLegacyByUnicode.get(base);
    if (!baseLegacy || !legacy.startsWith(baseLegacy)) continue;
    const specialEnding = legacy.slice(baseLegacy.length);
    if (specialEnding !== "=" && specialEnding !== "+") continue;

    for (const [
      leadingSign,
      prefix,
      suffix,
      shapePrefix,
      shapeSuffix,
    ] of FM_STACKED_VOWEL_FORMS) {
      if (["ු", "ූ"].includes(leadingSign)) continue;
      const target =
        base + shapePrefix + SINHALA_VIRAMA + finalSign + shapeSuffix;
      const source = prefix + baseLegacy + "a" + specialEnding + suffix;
      if (fmToUnicode(source) === target) unicodeMap.set(target, source);
    }
    const target = base + SINHALA_VIRAMA + finalSign;
    const source = baseLegacy + "a" + specialEnding;
    if (fmToUnicode(source) === target) unicodeMap.set(target, source);
  }
}

addSeparatedSpecialUEndingAliases(nonCompactDaUnicodeToLegacyMap);
addSeparatedSpecialUEndingAliases(compactDaUnicodeToLegacyMap);

function addRepayaVowelMappings(unicodeMap) {
  const baseLegacyByUnicode = new Map(
    [...unicodeMap].filter(
      ([unicode]) =>
        isSinhalaBaseCluster(unicode) && !unicode.startsWith(SINHALA_REPAYA),
    ),
  );

  for (const [base, baseLegacy] of baseLegacyByUnicode) {
    const dedicatedLegacy =
      DEDICATED_REPAYA_BASES.has(base) || base.length > 1
        ? unicodeMap.get(SINHALA_REPAYA + base)
        : undefined;
    const mark = Array.from(base).some((letter) =>
      TALL_REPAYA_BASES.has(letter),
    )
      ? "–"
      : "_";

    for (const [sign, prefix, suffix] of [
      ["", "", ""],
      ...FM_STACKED_VOWEL_FORMS,
    ]) {
      const target = SINHALA_REPAYA + base + sign;
      const genericLegacy = prefix + baseLegacy + suffix;
      const syllableLegacy = unicodeMap.get(base + sign) ?? genericLegacy;
      const source = dedicatedLegacy
        ? prefix + dedicatedLegacy + suffix
        : syllableLegacy === genericLegacy
          ? prefix + baseLegacy + mark + suffix
          : syllableLegacy + mark;
      const existing = legacyDecodeMap.get(source);
      if (existing !== undefined && existing !== target) continue;
      unicodeMap.set(target, source);
      legacyDecodeMap.set(source, target);
    }
  }
}

for (const { unicode: base, legacy } of FM_ABHAYA_MAPPINGS) {
  if (Array.from(base).length !== 1 || !isSinhalaConsonant(base)) continue;
  const target = SINHALA_REPAYA + base + "්‍ය";
  nonCompactDaUnicodeToLegacyMap.set(target, legacy + "œ");
  compactDaUnicodeToLegacyMap.set(target, legacy + "œ");
}
addRepayaVowelMappings(nonCompactDaUnicodeToLegacyMap);
addRepayaVowelMappings(compactDaUnicodeToLegacyMap);
legacyTrie = buildTrie([...legacyDecodeMap]);
function buildUnicodeTrie(mappings) {
  // C/F/J describe open conjunct components for decoding and font shaping.
  // Only complete clusters may select them when encoding Unicode text.
  // A bare consonant + halant + ZWJ must fall back to its normal halant form.
  return buildTrie(
    [...mappings].filter(
      ([unicode]) => !/^[\u0d9a-\u0dc6]්\u200d$/u.test(unicode),
    ),
  );
}
const unicodeTrie = buildUnicodeTrie(nonCompactDaUnicodeToLegacyMap);
const compactDaUnicodeTrie = buildUnicodeTrie(compactDaUnicodeToLegacyMap);
const conjunctNormalizationMap = new Map();
const conjunctCandidates = [
  ...FM_ABHAYA_MAPPINGS.map(({ unicode }) => unicode),
  ...FM_ABHAYA_DERIVED_MAPPINGS.map(({ unicode }) => unicode),
  ...[...legacyAliases].map(([, unicode]) => unicode),
];
for (const unicode of conjunctCandidates) {
  if (!isSinhalaBaseCluster(unicode)) continue;

  const decomposed = decomposeSinhalaConjuncts(unicode);
  if (decomposed === unicode || conjunctNormalizationMap.has(decomposed)) {
    continue;
  }
  conjunctNormalizationMap.set(decomposed, unicode);
}
for (const pairs of Object.values(SINHALA_CONJUNCT_CATEGORIES)) {
  for (const pair of pairs) {
    for (const source of [
      pair.plain,
      pair.touching,
      pair.blocked,
      pair.joined,
    ]) {
      if (source !== pair.unicode)
        conjunctNormalizationMap.set(source, pair.unicode);
    }
  }
}
const conjunctNormalizationTrie = buildTrie([...conjunctNormalizationMap]);
const classifiedConjunctTries = Object.fromEntries(
  Object.entries(SINHALA_CONJUNCT_CATEGORIES).map(([category, pairs]) => [
    category,
    buildTrie(
      pairs.flatMap((pair) =>
        [pair.plain, pair.touching, pair.blocked, pair.joined]
          .filter((source) => source !== pair.unicode)
          .map((source) => [source, pair.unicode]),
      ),
    ),
  ]),
);
const sharedRareReadings = new Map(
  SINHALA_CONJUNCT_CATEGORIES.rare
    .filter((pair) => pair.sharedUnicode)
    .map((pair) => [pair.sharedUnicode, pair.unicode]),
);
const rareLegacyTrie = buildTrie(
  [...legacyDecodeMap].map(([legacy, unicode]) => [
    legacy,
    Array.from(unicode)
      .map((letter) => sharedRareReadings.get(letter) ?? letter)
      .join(""),
  ]),
);

function normalizesConjunctCategory(options, category) {
  return options.conjunctForms
    ? options.conjunctForms[category] === "normalize"
    : Boolean(options.normalizeConjuncts);
}

function hasConjunctNormalization(options) {
  return Object.keys(SINHALA_CONJUNCT_CATEGORIES).some((category) =>
    normalizesConjunctCategory(options, category),
  );
}

function normalizeSinhalaConjuncts(input, options) {
  const tries = options.conjunctForms
    ? Object.entries(classifiedConjunctTries)
        .filter(([category]) => normalizesConjunctCategory(options, category))
        .map(([, trie]) => trie)
    : [conjunctNormalizationTrie];
  let output = input;
  for (;;) {
    const normalized = tries.reduce(
      (text, trie) => convertLongest(text, trie),
      output,
    );
    if (normalized === output) return output;
    output = normalized;
  }
}

export function unicodeToFm(input = "", options = {}) {
  let source = String(input ?? "");
  if (options.preserveConjuncts === false || options.conjunctForms) {
    source = decomposeSinhalaTouchingLetters(decomposeSinhalaConjuncts(source));
  }
  if (hasConjunctNormalization(options)) {
    source = normalizeSinhalaConjuncts(source, options);
  }
  source = applyPaliSpellingOptions(source, options);
  source = applyReducedFormOptions(source, options);
  source = decomposeSinhalaTouchingLetters(source);
  source = encodeRakarUVowels(source);
  const trie = options.compactDaForms ? compactDaUnicodeTrie : unicodeTrie;
  return convertLongest(source, trie, true);
}

function composeSimpleSinhalaVowels(input) {
  return input.replace(
    /(?<=[\u0d9a-\u0dc6])(?:ෝ?|ේ)(?![්\u0dcf-\u0ddf\u0df2-\u0df3])/gu,
    (signs) => signs.normalize("NFC"),
  );
}

export function fmToUnicode(input = "", options = {}) {
  const source = String(input ?? "");
  const trie = normalizesConjunctCategory(options, "rare")
    ? rareLegacyTrie
    : legacyTrie;
  let output = decomposeStackedSinhalaVowelSigns(
    composeSimpleSinhalaVowels(convertLongest(source, trie)),
  );
  output = composeRakarUForms(output);
  output = restoreLogicalRepayaFromLegacy(output);
  if (options.preserveConjuncts === false || options.conjunctForms) {
    output = decomposeSinhalaTouchingLetters(decomposeSinhalaConjuncts(output));
  }
  output = hasConjunctNormalization(options)
    ? normalizeSinhalaConjuncts(output, options)
    : output;
  output = applyPaliSpellingOptions(output, options);
  return applyReducedFormOptions(output, options);
}

// Document runs may end inside a visually ordered FM syllable. Keep each trie
// match and the combining marks/reph attached to it in one formatting run.
export function splitFmSourceClusters(input = "", options = {}) {
  const matches = [];
  const trie = normalizesConjunctCategory(options, "rare")
    ? rareLegacyTrie
    : legacyTrie;
  convertLongest(String(input ?? ""), trie, false, (source, text) => {
    matches.push({ source, text });
  });
  const clusters = [];
  let previous = "";
  for (const { source, text } of matches) {
    if (
      clusters.length &&
      (/^[\p{M}\u200c\u200d]/u.test(text) ||
        text.includes(LEGACY_REPAYA_MARKER) ||
        /[්\u200c\u200d]$/u.test(previous))
    ) {
      clusters[clusters.length - 1] += source;
    } else clusters.push(source);
    previous = text;
  }
  return clusters;
}

const FM_OPEN_CONJUNCT_KEYS = new Set(["C", "F", "J"]);
const ATOMIC_STACKED_CLUSTER_RE =
  /^(?:ර්‍)?(?:[\u0d9a-\u0dc6](?:්\u200d)?)*[\u0d9a-\u0dc6][\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]{2,}$/u;
const WESTERN_EUROPEAN_LOWER_WORD_RE =
  /^[a-zàâäáçéèêëíîïñóôöúùûüß]+$/u;

function decodeFmWithTrace(input = "") {
  const source = String(input ?? "");
  const isWesternLowerWord = WESTERN_EUROPEAN_LOWER_WORD_RE.test(source);
  let hasUnattachedPrebase = false;
  let hasUnattachedOpenConjunct = false;
  let hasUnconsumedBraid = false;
  let hasUnmappedAscii = false;
  let rawDecoded = "";
  let normalizedRaw = "";
  let prevWasPrebaseConsonant = false;
  let prevWasSpecialStackedU = false;

  convertLongest(source, legacyTrie, false, (matchedSource, matchedTarget) => {
    if (matchedSource === "f" && matchedTarget === "ෙ") {
      hasUnattachedPrebase = true;
    }
    if (
      FM_OPEN_CONJUNCT_KEYS.has(matchedSource) &&
      matchedTarget.endsWith("\u0dca\u200d")
    ) {
      hasUnattachedOpenConjunct = true;
    }
    if (matchedSource === "`" && matchedTarget === "`") {
      hasUnconsumedBraid = true;
    }
    if (matchedSource === matchedTarget && /[A-Za-z]/u.test(matchedSource)) {
      hasUnmappedAscii = true;
    }

    rawDecoded += matchedTarget;

    if (
      !isWesternLowerWord &&
      matchedSource.length >= 2 &&
      ATOMIC_STACKED_CLUSTER_RE.test(matchedTarget)
    ) {
      normalizedRaw += matchedTarget.replace(
        /[\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]{2,}$/u,
        "ා",
      );
      prevWasPrebaseConsonant = matchedSource.startsWith("f");
      prevWasSpecialStackedU = false;
    } else if (
      prevWasPrebaseConsonant &&
      (matchedSource === "=" || matchedSource === "+")
    ) {
      prevWasSpecialStackedU = true;
    } else if (
      prevWasSpecialStackedU &&
      (matchedSource === "d" || matchedSource === "a" || matchedSource === "da")
    ) {
      // Absorb trailing stacked vowel pieces (e.g. `f.a=da`).
    } else {
      normalizedRaw += matchedTarget;
      prevWasPrebaseConsonant =
        matchedSource.length >= 2 &&
        matchedSource.startsWith("f") &&
        /^[\u0d9a-\u0dc6]/u.test(matchedTarget);
      prevWasSpecialStackedU = false;
    }
  });

  let hasUnattachedRepaya = false;
  const restoreTrackedRepaya = (text) => {
    const characters = Array.from(text);
    const output = [];
    for (const character of characters) {
      if (character !== LEGACY_REPAYA_MARKER) {
        output.push(character);
        continue;
      }
      let baseIndex = output.length - 1;
      while (isSinhalaStackedSign(output[baseIndex])) baseIndex -= 1;
      if (
        output[baseIndex] === "ය" &&
        output[baseIndex - 1] === ZERO_WIDTH_JOINER &&
        output[baseIndex - 2] === SINHALA_VIRAMA
      ) {
        baseIndex -= 3;
      }
      if (isSinhalaConsonant(output[baseIndex])) {
        output.splice(baseIndex, 0, ...SINHALA_REPAYA);
      } else {
        hasUnattachedRepaya = true;
        output.push(...SINHALA_REPAYA);
      }
    }
    return output.join("");
  };

  let decoded = decomposeStackedSinhalaVowelSigns(
    composeSimpleSinhalaVowels(rawDecoded),
  );
  decoded = composeRakarUForms(decoded);
  decoded = restoreTrackedRepaya(decoded);

  let normalizedForOrthography = composeRakarUForms(
    composeSimpleSinhalaVowels(normalizedRaw),
  );
  normalizedForOrthography = restoreLogicalRepayaFromLegacy(
    normalizedForOrthography,
  );

  return {
    decoded,
    normalizedForOrthography,
    hasUnattachedPrebase,
    hasUnattachedOpenConjunct,
    hasUnattachedRepaya,
    hasUnconsumedBraid,
    hasUnmappedAscii,
  };
}

const UNICODE_LETTER_RE = /\p{L}/u;
const LATIN_LEXEME_RE = /\p{Script=Latin}+(?:['’.-]\p{Script=Latin}+)*/gu;
const LATIN_WORD_RE = /\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*/gu;
const COMMON_SHORT_LATIN_WORDS = new Set([
  "a",
  "i",
  "am",
  "an",
  "as",
  "at",
  "be",
  "by",
  "do",
  "go",
  "he",
  "hi",
  "if",
  "in",
  "is",
  "it",
  "me",
  "my",
  "no",
  "of",
  "oh",
  "ok",
  "on",
  "or",
  "re",
  "so",
  "to",
  "up",
  "us",
  "vs",
  "we",
]);
const LEGACY_LATIN_WRAPPER_PAIRS = [
  ["^", "&"],
  ["z", "Z"],
  ["—", "˜"],
];
const LEGACY_TERMINAL_PUNCTUATION = new Set([
  "'",
  '"',
  "æ",
  "@",
  "¦",
  "(",
  "&",
  "Z",
  "˜",
]);
const LEADING_FM_NUMERIC_PREFIX_RE = /^\d+(?:'\d+)?\]?(?=\S)/u;
const FM_STRUCTURAL_SIGNAL_RE = /[`%_=+\\|;<>]/u;
const FM_POSITIONAL_PUNCTUATION_LETTER_RE = /(?:^,|\.(?=.))/u;
const FM_STRUCTURAL_ASCII_SEQUENCES = new Set([
  "Cj",
  "CI",
  "Cè",
  "F:",
  "Fj",
  "J:",
  "Jo",
  "JO",
  "Jj",
]);
const FM_OPEN_CONJUNCT_ASCII_PAIR_RE = /(?:CI|Cj|Fj|Jo|JO|Jj)/u;
const SINHALA_WEAK_INFLECTION_CONSONANTS = new Set(
  Array.from("කගටතදනමයලවසහ"),
);
const SINHALA_WEAK_INFLECTION_SIGNS = new Set(
  Array.from("ාැෑිීුූෙේොෝ්ං"),
);
const FM_STANDALONE_LEGACY_SYMBOLS = new Set([
  ")",
  "Ÿ",
  "¤",
  "¡",
  "¶",
  "·",
  "∙",
  "»",
  "¼",
  "½",
  "¸",
  "¹",
  "º",
  "Ã",
  "”",
  "•",
]);
const FM_CANONICAL_PUNCTUATION_SLOTS = new Set([
  ...FM_ABHAYA_MAPPINGS.filter(({ unicode }) =>
    /^[\p{P}\p{S}]+$/u.test(unicode),
  ).map(({ legacy }) => legacy),
  ...FM_STANDALONE_LEGACY_SYMBOLS,
]);
const CONTEXTUAL_TYPOGRAPHIC_SYMBOLS = new Set(["—", "…", "·", "•"]);

function containsSinhala(text) {
  return SINHALA_BLOCK_RE.test(text);
}

function isNonSinhalaLetter(character) {
  return UNICODE_LETTER_RE.test(character) && !SINHALA_BLOCK_RE.test(character);
}

function isDistinctiveLegacyCharacter(character) {
  const target = legacyToUnicodeMap.get(character);
  return (
    target !== undefined &&
    character.codePointAt(0) > 0x7f &&
    target !== character
  );
}

function hasDistinctiveLegacyCharacter(input) {
  return Array.from(input).some(isDistinctiveLegacyCharacter);
}

function hasLegacyTerminalPunctuation(input) {
  const terminal = Array.from(input).at(-1);
  return Boolean(terminal && LEGACY_TERMINAL_PUNCTUATION.has(terminal));
}

function extractFmWordCore(token) {
  let core = token.replace(/^[\u200c\u200d]+|[\u200c\u200d]+$/gu, "");
  while (hasLegacyTerminalPunctuation(core)) core = core.slice(0, -1);
  if (
    token.startsWith("Z") &&
    token.endsWith("Z") &&
    core.startsWith("Z") &&
    core.length > 1
  ) {
    core = core.slice(1);
  }
  while (core.startsWith("^") || core.startsWith("—")) {
    core = core.slice(1);
  }
  let hadLeadingNumericPrefix = false;
  if (/\d/u.test(core)) {
    const stripped = core.replace(LEADING_FM_NUMERIC_PREFIX_RE, "");
    if (stripped && stripped !== core && !/\d/u.test(stripped)) {
      core = stripped;
      hadLeadingNumericPrefix = true;
    }
  }
  return { core, hadLeadingNumericPrefix };
}

function hasFmOnlyCoreMarker(core, trace) {
  if (hasDistinctiveLegacyCharacter(core)) return true;
  if (
    FM_STRUCTURAL_SIGNAL_RE.test(core) &&
    !isSnakeCaseToken(core) &&
    !trace.hasUnattachedRepaya &&
    !trace.hasUnconsumedBraid
  ) {
    return true;
  }
  return Array.from(core).some((character) => {
    const target = legacyToUnicodeMap.get(character);
    const first = Array.from(target ?? "")[0];
    return /^[\p{P}\p{S}]$/u.test(character) && isSinhalaConsonant(first);
  });
}

function isValidFmCore(core, trace = decodeFmWithTrace(core)) {
  if (!core) return false;
  if (core.includes("-") && !core.startsWith("-") && !core.endsWith("-")) {
    const parts = core.split("-");
    if (parts.length > 1 && parts.every(Boolean)) {
      return parts.every((part) => isValidFmCore(part));
    }
  }
  return isOrthographicallyValidFmCore(trace, {
    hasFmOnlyMarker: hasFmOnlyCoreMarker(core, trace),
    classifyLexeme: classifySinhalaLexeme,
  });
}

function isPureCanonicalFmPunctuationOrDigits(token) {
  if (!token) return false;
  let hasFmPunct = false;
  for (const character of Array.from(token)) {
    if (FM_CANONICAL_PUNCTUATION_SLOTS.has(character)) {
      hasFmPunct = true;
      continue;
    }
    if (character >= "0" && character <= "9") continue;
    return false;
  }
  return hasFmPunct && fmToUnicode(token) !== token;
}

function isHyphenatedNonSinhalaToken(token) {
  if (!token.includes("-") || token === "-") return false;
  if (/^[A-Z]-$/u.test(token)) return true;
  if (token.startsWith("-") || token.endsWith("-")) return false;
  const parts = token.split("-");
  if (parts.some((part) => !part)) return false;
  if (hasDistinctiveLegacyCharacter(token)) return false;
  if (parts.some((part) => isNonSinhalaNumericOrCodeToken(part))) return true;
  return parts.every(
    (part) =>
      hasEnglishLexeme(part) ||
      /^[A-Z]{2,}$/u.test(part) ||
      /^\d+$/u.test(part),
  );
}

function hasLatinWordEvidence(word) {
  if (hasEnglishLexeme(word)) return true;
  if (!/^\p{Script=Latin}+$/u.test(word)) return false;
  // Casing may locate compound boundaries, but each component still needs
  // dictionary evidence. An arbitrary FM capital is not an English word.
  const parts = splitLatinCamelParts(word);
  const isWordPart = (part) =>
    hasEnglishLexeme(part) &&
    (part.length >= 3 ||
      COMMON_SHORT_LATIN_WORDS.has(part.toLocaleLowerCase("en")) ||
      /^\p{Lu}{2,}$/u.test(part));
  const hasShortKnownPrefix =
    parts.length >= 2 &&
    parts[0].length === 2 &&
    hasEnglishLexeme(parts[0]) &&
    (/^\p{Lu}{2,}$/u.test(parts[1]) ||
      (parts[1].length >= 4 && hasEnglishLexeme(parts[1])));
  const hasWordPrefix =
    hasShortKnownPrefix ||
    ((parts[0].length > 2 ||
      COMMON_SHORT_LATIN_WORDS.has(parts[0].toLocaleLowerCase("en"))) &&
      parts.slice(0, -1).every(isWordPart));
  if (
    parts.length > 1 &&
    hasWordPrefix &&
    parts.every(
      (part, index) =>
        (index === 0 && hasShortKnownPrefix) ||
        isWordPart(part) ||
        (index === parts.length - 1 &&
          /^\p{Lu}+$/u.test(part) &&
          parts.slice(0, -1).some((prefix) => prefix.length >= 3)),
    )
  )
    return true;
  // A title-case name that cannot form a valid FM word is another independent
  // signal. Valid unknown FM words remain legacy regardless of their casing.
  return (
    /^\p{Lu}\p{Ll}{2,}$/u.test(word) &&
    !hasDistinctiveLegacyCharacter(word) &&
    !isValidFmCore(word)
  );
}

function isMixedCaseLatinAcronymInFm(word, decodedClass, trace) {
  if (!/^[A-Za-z]+$/u.test(word)) return false;
  if (decodedClass === "exact" || decodedClass === "inflected") return false;
  if (FM_STRUCTURAL_ASCII_SEQUENCES.has(word)) return false;
  if (
    trace &&
    FM_OPEN_CONJUNCT_ASCII_PAIR_RE.test(word) &&
    trace.decoded.includes(ZERO_WIDTH_JOINER)
  ) {
    return false;
  }
  if (trace && word.includes("f") && /[ෙේෛොෝෞ]/u.test(trace.decoded)) {
    return false;
  }

  const upperCount = (word.match(/[A-Z]/gu) ?? []).length;
  if (upperCount < 2 || upperCount === word.length) return false;

  // Lowercase-initial FM words using a single capital consonant + yansaya `H`
  // (e.g. `uqLH`, `udOHg`, `wjYHh`) carry genuine reduced-form structure.
  if (
    /^[a-z]/u.test(word) &&
    upperCount === 2 &&
    word.includes("H") &&
    trace?.decoded.includes("්‍ය")
  ) {
    return false;
  }

  // Uppercase `A` is a noncanonical FM virama alias unused in real FM words;
  // in mixed-case tokens (e.g. `cDNA`, `PoA`, `LoRA`) it signals a Latin acronym.
  if (word.includes("A") && !(trace && hasSinhalaLexeme(trace.decoded))) {
    return true;
  }

  // 3+ consecutive uppercase letters (e.g. `cDNA`, `vLLM`, `LLMs`, `GPUs`, `RMSNorm`).
  if (/[A-Z]{3,}/u.test(word)) return true;

  // 2+ leading capitals followed by lowercase (e.g. `BSc`, `MSc`, `MPhil`, `BMus`,
  // `MPa`, `MLOps`, `UIs`, `TVs`, `IPs`), preserving `W` (උ) weak inflections (`WKd`).
  if (/^[A-Z]{2,}[a-z]/u.test(word)) {
    return !(word.startsWith("W") && decodedClass === "weakly-inflected");
  }

  // Title-initial followed by an uppercase acronym run (e.g. `GoSL`, `VoIP`, `GeLU`, `NaOH`).
  if (/^[A-Z][a-z]+[A-Z]{2,}[a-z]*$/u.test(word)) return true;

  // Short mixed-case acronym framed by capitals with optional plural `-s`
  // (e.g. `PhD`, `PhDs`, `PgD`, `ThD`, `ThM`, `MoU`, `MoUs`, `ToS`, `GeV`, `MgO`, `SaaS`).
  if (/^[A-Z][a-z]{1,2}[A-Z]s?$/u.test(word)) return true;

  return false;
}

function isSinhalaTerminalInflection(input, { strict = false } = {}) {
  const characters = Array.from(input);
  if (!characters.length) return false;
  const startsWithConsonant = SINHALA_CONSONANT_RE.test(characters[0]);
  if (startsWithConsonant) {
    if (strict && !SINHALA_WEAK_INFLECTION_CONSONANTS.has(characters[0])) {
      return false;
    }
    characters.shift();
  }
  if (!characters.length) return startsWithConsonant;
  if (strict) {
    return characters.every((character) =>
      SINHALA_WEAK_INFLECTION_SIGNS.has(character),
    );
  }
  return characters.every(
    (character) =>
      SINHALA_DEPENDENT_VOWEL_RE.test(character) ||
      character === "්" ||
      character === "\u200c" ||
      character === "\u200d" ||
      SINHALA_MODIFIER_RE.test(character),
  );
}

function countSinhalaBaseLetters(input) {
  return Array.from(input).filter(
    (character) =>
      SINHALA_INDEPENDENT_VOWEL_RE.test(character) ||
      SINHALA_CONSONANT_RE.test(character),
  ).length;
}

function hasFmPrebaseOrReducedForm(legacy, decoded) {
  return (
    (legacy.includes("f") && /[ෙේෛොෝෞ]/u.test(decoded)) ||
    decoded.includes(SINHALA_RAKAR) ||
    decoded.includes("්‍ය") ||
    decoded.includes(SINHALA_REPAYA)
  );
}

function hasStrongDecodedSinhalaStructure(input, isKnownLatin) {
  if (
    isUrlOrEmailToken(input) ||
    isSnakeCaseToken(input) ||
    isNonSinhalaNumericOrCodeToken(input) ||
    isAsciiAssignmentToken(input) ||
    isSlashJoinedLatinToken(input) ||
    isHyphenatedNonSinhalaToken(input)
  ) {
    return false;
  }
  const { core } = extractFmWordCore(input);
  if (!core) return false;
  const trace = decodeFmWithTrace(core);
  const { decoded } = trace;
  if (isDottedTechOrDomainToken(core, decoded)) return false;
  if (!isValidFmCore(core, trace)) return false;
  if (
    isMixedCaseLatinAcronymInFm(core, classifySinhalaLexeme(decoded), trace)
  ) {
    return false;
  }
  const isWesternLowerDiacriticWord =
    WESTERN_EUROPEAN_LOWER_WORD_RE.test(core) && /[^\x00-\x7f]/u.test(core);
  if (
    isWesternLowerDiacriticWord &&
    !hasSinhalaLexeme(decoded) &&
    (/^[\u0d9a-\u0dc6]්[\u0d9a-\u0dc6]්/u.test(decoded) ||
      hasEnglishLexeme(core.normalize("NFD").replace(/\p{M}/gu, "")))
  ) {
    return false;
  }
  const mappedConsonantPunctuationCount = Array.from(core).filter(
    (character) => {
      const target = legacyToUnicodeMap.get(character);
      return (
        /^[\p{P}\p{S}]$/u.test(character) &&
        Array.from(target ?? "").length === 1 &&
        isSinhalaConsonant(target)
      );
    },
  ).length;
  const dependentVowelCount = Array.from(decoded).filter((character) =>
    SINHALA_DEPENDENT_VOWEL_RE.test(character),
  ).length;
  const baseLetterCount = countSinhalaBaseLetters(decoded);
  const hasDistinctiveCharacter = hasDistinctiveLegacyCharacter(core);
  const hasConsumedBraid = core.includes("`") && !trace.hasUnconsumedBraid;
  // FM uppercase vowel slots are not Latin camel casing. In a valid word
  // containing anusvara they provide spelling evidence even without a lexicon
  // entry (for example Pali long-vowel forms); known Latin still wins above.
  const uppercaseSlots = Array.from(core).filter((character) =>
    /\p{Lu}/u.test(character),
  );
  const hasCaseEncodedVowel =
    decoded.includes("ං") &&
    uppercaseSlots.length > 0 &&
    uppercaseSlots.every((character) =>
      SINHALA_DEPENDENT_VOWEL_RE.test(legacyToUnicodeMap.get(character) ?? ""),
    );
  const characters = Array.from(core);
  const hasCaseEncodedConsonant = characters.some((character, index) => {
    const previous = characters[index - 1] ?? "";
    const target = legacyToUnicodeMap.get(character);
    return (
      /\p{Lu}/u.test(character) &&
      !/\p{Lu}/u.test(previous) &&
      isSinhalaConsonant(target) &&
      SINHALA_DEPENDENT_VOWEL_RE.test(legacyToUnicodeMap.get(previous) ?? "")
    );
  });
  const hasShortFmStructure =
    hasConsumedBraid ||
    hasCaseEncodedConsonant ||
    mappedConsonantPunctuationCount >= 2 ||
    (mappedConsonantPunctuationCount > 0 && dependentVowelCount >= 2) ||
    (decoded.includes("්‍") && dependentVowelCount > 0) ||
    (core.includes("f") && decoded.includes("්") && dependentVowelCount > 0) ||
    (hasDistinctiveCharacter &&
      (dependentVowelCount >= 2 ||
        (decoded.includes("්") && dependentVowelCount > 0)));
  return (
    (baseLetterCount >= 3 || (baseLetterCount >= 2 && hasShortFmStructure)) &&
    (hasDistinctiveCharacter ||
      hasConsumedBraid ||
      mappedConsonantPunctuationCount > 0 ||
      (!isKnownLatin && decoded.includes("්‍")) ||
      (!isKnownLatin && hasFmPrebaseOrReducedForm(core, decoded)) ||
      (!isKnownLatin && hasCaseEncodedVowel) ||
      (!isKnownLatin && hasCaseEncodedConsonant) ||
      (!isKnownLatin && dependentVowelCount > 0 && /[්ං]/u.test(decoded)) ||
      (!isKnownLatin &&
        !/\p{Ll}\p{Lu}/u.test(core) &&
        dependentVowelCount >= 2))
  );
}

function classifySinhalaLexeme(lexeme) {
  if (hasSinhalaLexeme(lexeme)) return "exact";

  const characters = Array.from(lexeme);
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const stem = characters.slice(0, index).join("");
    const ending = characters.slice(index).join("");
    const stemBaseCount = countSinhalaBaseLetters(stem);
    if (
      stemBaseCount >= 2 &&
      isSinhalaTerminalInflection(ending, { strict: stemBaseCount < 3 }) &&
      hasSinhalaLexeme(stem)
    ) {
      return stemBaseCount >= 3 ? "inflected" : "weakly-inflected";
    }
  }
  return null;
}

function classifySingleDecodedSinhalaCore(core) {
  const trace = decodeFmWithTrace(core);
  if (!isValidFmCore(core, trace)) return null;
  const { decoded } = trace;
  if (!/^[\u0d80-\u0dff\u200c\u200d]+$/u.test(decoded)) return null;
  const direct = classifySinhalaLexeme(decoded);
  if (direct) return direct;

  // Validate compound Sinhala words joined at a non-initial independent vowel
  // (e.g. `එක්එක්`, `අන්අයෙක්`, `මහඇමති`, `මල්උයන`).
  const parts = decoded.split(/(?<=.)(?=[\u0d85-\u0d96])/u);
  if (
    parts.length >= 2 &&
    parts.every(
      (part) =>
        isStrictSinhalaWord(part) && countSinhalaBaseLetters(part) >= 2,
    )
  ) {
    const classifications = parts.map((part) => classifySinhalaLexeme(part));
    if (
      classifications.every((cls) => cls === "exact" || cls === "inflected")
    ) {
      return "inflected";
    }
  }
  return null;
}

function classifyDecodedSinhalaToken(token) {
  if (
    isUrlOrEmailToken(token) ||
    isSnakeCaseToken(token) ||
    isNonSinhalaNumericOrCodeToken(token) ||
    isAsciiAssignmentToken(token) ||
    isSlashJoinedLatinToken(token) ||
    isHyphenatedNonSinhalaToken(token)
  ) {
    return null;
  }
  const { core } = extractFmWordCore(token);
  if (!core) return null;

  if (core.includes("-") && !core.startsWith("-") && !core.endsWith("-")) {
    const subparts = core.split("-");
    if (subparts.length > 1 && subparts.every(Boolean)) {
      let confidence = "exact";
      for (const subpart of subparts) {
        const subClass = classifySingleDecodedSinhalaCore(subpart);
        if (!subClass) return null;
        if (subClass === "weakly-inflected") confidence = "weakly-inflected";
        else if (subClass === "inflected" && confidence === "exact") {
          confidence = "inflected";
        }
      }
      return confidence;
    }
  }

  return classifySingleDecodedSinhalaCore(core);
}

function isKnownDecodedSinhalaToken(token) {
  return classifyDecodedSinhalaToken(token) !== null;
}

function isLikelyLatinPhrase(source) {
  const words = source.match(LATIN_WORD_RE) ?? [];
  if (!words.length || hasDistinctiveLegacyCharacter(source)) return false;
  if (FM_STRUCTURAL_SIGNAL_RE.test(source)) return false;
  // Hyphens separate both English compounds and FM names. A capitalized
  // fragment alone must not turn a structurally Sinhala wrapper into Latin.
  if (
    source
      .split(/[\s-]+/u)
      .some((part) =>
        hasStrongDecodedSinhalaStructure(part, hasEnglishLexeme(part)),
      )
  )
    return false;

  const decodedSinhalaLexemes =
    fmToUnicode(source).match(SINHALA_LEXEME_RE) ?? [];
  const knownDecodedSinhalaCount = decodedSinhalaLexemes.filter(
    (lexeme) => isWellFormedSinhalaToken(lexeme) && hasSinhalaLexeme(lexeme),
  ).length;
  if (
    knownDecodedSinhalaCount >= 2 ||
    (knownDecodedSinhalaCount > 0 &&
      knownDecodedSinhalaCount === decodedSinhalaLexemes.length)
  ) {
    return false;
  }

  const remainder = source.replace(LATIN_WORD_RE, "");
  if (!/^[\p{N}\p{P}\p{S}\s]*$/u.test(remainder)) return false;
  if (words.every(isKnownDecodedSinhalaToken)) return false;

  return words.some(
    (word) => hasLatinWordEvidence(word) || isStandaloneLatinAcronymInFm(word),
  );
}

function isStandaloneLatinAcronymInFm(word) {
  if (!/^[A-Za-z]+$/u.test(word)) return false;
  if (/^\p{Lu}{2,}$/u.test(word) && !FM_STRUCTURAL_ASCII_SEQUENCES.has(word)) {
    return true;
  }
  const trace = decodeFmWithTrace(word);
  return isMixedCaseLatinAcronymInFm(
    word,
    classifyDecodedSinhalaToken(word),
    trace,
  );
}

function isWellFormedSinhalaToken(input) {
  return isStrictSinhalaWord(input);
}

function classifyLexiconToken(token) {
  if (
    isUrlOrEmailToken(token) ||
    isSnakeCaseToken(token) ||
    isNonSinhalaNumericOrCodeToken(token) ||
    isAsciiAssignmentToken(token) ||
    isSlashJoinedLatinToken(token) ||
    isHyphenatedNonSinhalaToken(token)
  ) {
    return "latin";
  }

  if (token === "œ" || isPureCanonicalFmPunctuationOrDigits(token)) {
    return "legacy";
  }

  const { core } = extractFmWordCore(token);
  const coreTrace = core ? decodeFmWithTrace(core) : null;
  const validCore = Boolean(core && coreTrace && isValidFmCore(core, coreTrace));

  // Ordinary punctuation attached to a recognized English word belongs to
  // that word, not to Sinhala letters stored in the same punctuation slots.
  const punctuatedLatin = token.match(
    /^(\p{Script=Latin}+(?:['’.-]\p{Script=Latin}+)*)([?!.,:;]+)$/u,
  );
  const latinLexemes = token.match(LATIN_LEXEME_RE) ?? [];
  const isSingleLatinLexeme =
    latinLexemes.length === 1 && latinLexemes[0] === token;
  const mappedTarget = legacyDecodeMap.get(token);
  if (
    mappedTarget &&
    validCore &&
    ((mappedTarget.includes(ZERO_WIDTH_JOINER) &&
      (FM_STRUCTURAL_ASCII_SEQUENCES.has(token) ||
        !isSingleLatinLexeme ||
        !hasEnglishLexeme(token) ||
        hasSinhalaLexeme(mappedTarget))) ||
      (hasDistinctiveLegacyCharacter(token) &&
        hasFmPrebaseOrReducedForm(token, mappedTarget)))
  ) {
    return "legacy";
  }
  const isTwoCharCaseCodedFm =
    /^[a-z][A-Z]$/u.test(token) &&
    validCore &&
    (/[ESQ]$/u.test(token) ||
      !hasEnglishLexeme(token) ||
      Boolean(coreTrace && hasSinhalaLexeme(coreTrace.decoded)));
  const isKnownLatin =
    isSingleLatinLexeme && !isTwoCharCaseCodedFm && hasEnglishLexeme(token);
  if (
    isSingleLatinLexeme &&
    /^\p{Lu}{2,}$/u.test(token) &&
    !FM_STRUCTURAL_ASCII_SEQUENCES.has(token)
  ) {
    return "latin";
  }
  if (coreTrace && isDottedTechOrDomainToken(token, coreTrace.decoded)) {
    return "latin";
  }

  const decodedToken = coreTrace ? coreTrace.decoded : fmToUnicode(token);
  const decodedSinhalaClassification = classifyDecodedSinhalaToken(token);
  if (
    isSingleLatinLexeme &&
    isMixedCaseLatinAcronymInFm(
      token,
      decodedSinhalaClassification,
      coreTrace,
    )
  ) {
    return "latin";
  }
  const legacyWrappedLatin = isKnownLatin
    ? null
    : splitLegacyWrappedLatin(token);
  const isKnownSinhala = decodedSinhalaClassification !== null;
  const normalizedLatin = token.toLocaleLowerCase("en");
  const isAmbiguousShortLatin =
    isSingleLatinLexeme &&
    Array.from(token).length <= 2 &&
    !COMMON_SHORT_LATIN_WORDS.has(normalizedLatin);
  if (
    isKnownSinhala &&
    isKnownLatin &&
    (COMMON_SHORT_LATIN_WORDS.has(normalizedLatin) ||
      decodedSinhalaClassification !== "exact")
  ) {
    return "latin";
  }
  if (
    decodedSinhalaClassification === "weakly-inflected" &&
    isSingleLatinLexeme &&
    !hasLegacyTerminalPunctuation(token) &&
    !(
      hasDistinctiveLegacyCharacter(token) &&
      (decodedToken.endsWith("්") ||
        hasFmPrebaseOrReducedForm(token, decodedToken))
    ) &&
    Array.from(token).some((character) => character.codePointAt(0) > 0x7f)
  ) {
    return "latin";
  }
  if (
    isKnownSinhala &&
    (!legacyWrappedLatin || decodedSinhalaClassification === "exact")
  ) {
    return "legacy";
  }
  if (isKnownLatin) return "latin";
  if (legacyWrappedLatin) return "latin-wrapped";
  if (punctuatedLatin) {
    const stem = punctuatedLatin[1];
    if (
      ((stem.length >= 3 ||
        COMMON_SHORT_LATIN_WORDS.has(stem.toLocaleLowerCase("en"))) &&
        hasEnglishLexeme(stem)) ||
      isStandaloneLatinAcronymInFm(stem) ||
      (stem.length >= 3 && hasLatinWordEvidence(stem))
    ) {
      return "latin";
    }
  }
  if (isTwoCharCaseCodedFm) return "legacy";
  if (isAmbiguousShortLatin) return validCore ? "legacy" : "latin";
  if (isSingleLatinLexeme && hasLatinWordEvidence(token)) return "latin";
  if (hasStrongDecodedSinhalaStructure(token, isKnownLatin)) return "legacy";

  if (token.startsWith("z") && validCore) return null;

  const wrappedLatinWords = token.match(LATIN_WORD_RE) ?? [];
  if (
    wrappedLatinWords.length > 0 &&
    !hasDistinctiveLegacyCharacter(token) &&
    !FM_POSITIONAL_PUNCTUATION_LETTER_RE.test(token) &&
    !FM_STRUCTURAL_SIGNAL_RE.test(token) &&
    !(validCore && coreTrace && hasFmOnlyCoreMarker(core, coreTrace) &&
      wrappedLatinWords.every(
        (word) =>
          word.length === 1 &&
          !COMMON_SHORT_LATIN_WORDS.has(word.toLocaleLowerCase("en")),
      )) &&
    wrappedLatinWords.every(hasLatinWordEvidence)
  ) {
    if (/^["']|["']$/u.test(token)) return "latin-wrapped";
    return "latin";
  }

  // Extended Latin words are preserved unless their FM decoding was already
  // confirmed above.
  if (
    isSingleLatinLexeme &&
    !FM_POSITIONAL_PUNCTUATION_LETTER_RE.test(token) &&
    !FM_STRUCTURAL_SIGNAL_RE.test(token) &&
    Array.from(token).some((character) => character.codePointAt(0) > 0x7f)
  ) {
    return "latin";
  }
  return null;
}

function isWrappedLatinWordContent(content) {
  if (!content) return false;
  if (isStandaloneLatinAcronymInFm(content)) return true;
  if (content.length >= 2 && hasEnglishLexeme(content)) return true;
  return content.length >= 3 && hasLatinWordEvidence(content);
}

function splitLegacyWrappedLatin(token) {
  for (const [opening, closing] of LEGACY_LATIN_WRAPPER_PAIRS) {
    if (!token.startsWith(opening) || !token.endsWith(closing)) continue;
    const content = token.slice(opening.length, -closing.length);
    if (isWrappedLatinWordContent(content)) {
      return { opening, content, closing };
    }
  }
  let end = token.length;
  while (end > 0 && hasLegacyTerminalPunctuation(token.slice(0, end))) end -= 1;
  if (end > 0 && end < token.length) {
    const content = token.slice(0, end);
    if (
      /^\p{Script=Latin}+(?:['’.-]\p{Script=Latin}+)*$/u.test(content) &&
      isWrappedLatinWordContent(content)
    ) {
      return { opening: "", content, closing: token.slice(end) };
    }
  }
  return null;
}

function isLikelyFmSinhalaToken(input = "") {
  const token = String(input ?? "");
  if (!token || /^\s+$/u.test(token) || containsSinhala(token)) return false;
  if (decodeDottedCircleFmSign(token, fmToUnicode) !== null) return true;
  if (
    Array.from(token).some(
      (character) =>
        isNonSinhalaLetter(character) &&
        character.codePointAt(0) > 0x7f &&
        !isDistinctiveLegacyCharacter(character),
    )
  ) {
    return false;
  }
  const lexiconClassification = classifyLexiconToken(token);
  if (lexiconClassification !== null) {
    return lexiconClassification !== "latin";
  }
  if (isPureCanonicalFmPunctuationOrDigits(token)) {
    return true;
  }
  const { core } = extractFmWordCore(token);
  if (!core) return false;
  if (FM_STRUCTURAL_ASCII_SEQUENCES.has(core)) {
    return true;
  }
  return isValidFmCore(core);
}

function mergeConversionSegments(segments) {
  const merged = [];
  for (const segment of segments) {
    const previous = merged.at(-1);
    if (previous?.useLegacyFont === segment.useLegacyFont) {
      previous.source += segment.source;
      previous.text += segment.text;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

function normalizeStraightQuotePairs(input) {
  const characters = Array.from(input);
  for (const [straight, opening, closing] of [
    ["'", "‘", "’"],
    ['"', "“", "”"],
  ]) {
    let openingIndex = null;
    for (let index = 0; index < characters.length; index += 1) {
      if (characters[index] !== straight) continue;

      const previous = characters[index - 1] ?? "";
      const next = characters[index + 1] ?? "";
      if (
        straight === "'" &&
        /\p{Script=Latin}/u.test(previous) &&
        /\p{Script=Latin}/u.test(next)
      ) {
        continue;
      }

      if (openingIndex === null) {
        openingIndex = index;
      } else {
        characters[openingIndex] = opening;
        characters[index] = closing;
        openingIndex = null;
      }
    }
  }
  return characters.join("");
}

function removeOrphanJoiners(input) {
  const characters = Array.from(input);
  return characters
    .filter((character, index) => {
      if (character !== "\u200c" && character !== "\u200d") return true;
      if (
        SINHALA_DEPENDENT_SIGNS.has(characters[index - 1]) ||
        (SINHALA_DEPENDENT_SIGNS.has(characters[index + 1]) &&
          characters[index - 1] !== SINHALA_VIRAMA)
      ) {
        return false;
      }
      const neighborRe = /[\p{L}\p{M}\p{S}]/u;
      return (
        neighborRe.test(characters[index - 1] ?? "") ||
        neighborRe.test(characters[index + 1] ?? "")
      );
    })
    .join("");
}

export function unicodeToFmSegments(input = "", options = {}) {
  const segments = [];
  let source = "";
  let shouldConvert = null;

  const flush = () => {
    if (!source) return;
    const text = shouldConvert ? unicodeToFm(source, options) : source;
    segments.push({
      source,
      text,
      useLegacyFont:
        Boolean(shouldConvert) && (text !== source || containsSinhala(source)),
    });
    source = "";
  };

  const normalizedInput = normalizeStraightQuotePairs(
    removeOrphanJoiners(String(input ?? "")),
  );
  const characters = Array.from(normalizedInput);
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index];
    let beforeSlash = index - 1;
    let afterSlash = index + 1;
    if (character === "/") {
      while (beforeSlash >= 0 && /[\p{Zs}\t]/u.test(characters[beforeSlash])) {
        beforeSlash -= 1;
      }
      while (
        afterSlash < characters.length &&
        /[\p{Zs}\t]/u.test(characters[afterSlash])
      ) {
        afterSlash += 1;
      }
    }
    const isLatinWordSlash =
      character === "/" &&
      /\p{Script=Latin}/u.test(characters[beforeSlash] ?? "") &&
      /\p{Script=Latin}/u.test(characters[afterSlash] ?? "");
    const nextShouldConvert =
      !isNonSinhalaLetter(character) && !isLatinWordSlash;
    if (shouldConvert !== null && shouldConvert !== nextShouldConvert) {
      flush();
    }
    shouldConvert = nextShouldConvert;
    source += character;
  }
  flush();
  return mergeConversionSegments(segments);
}

function decodeLegacySlashesInLatinContent(input) {
  return input.replace(
    /(?<=\p{Script=Latin})([\p{Zs}\t]*)\$([\p{Zs}\t]*)(?=\p{Script=Latin})/gu,
    (_, before, after) => `${before}/${after}`,
  );
}

function convertWrappedLatinToken(source, options) {
  const legacyWrapper = splitLegacyWrappedLatin(source);
  if (legacyWrapper) {
    return [
      {
        source: legacyWrapper.opening,
        text: fmToUnicode(legacyWrapper.opening, options),
        useLegacyFont: true,
      },
      {
        source: legacyWrapper.content,
        text: decodeLegacySlashesInLatinContent(legacyWrapper.content),
        useLegacyFont: false,
      },
      {
        source: legacyWrapper.closing,
        text: fmToUnicode(legacyWrapper.closing, options),
        useLegacyFont: true,
      },
    ];
  }

  const segments = [];
  let offset = 0;

  for (const match of source.matchAll(LATIN_WORD_RE)) {
    if (match.index > offset) {
      const wrapper = source.slice(offset, match.index);
      segments.push({
        source: wrapper,
        text: fmToUnicode(wrapper, options),
        useLegacyFont: true,
      });
    }
    segments.push({
      source: match[0],
      text: match[0],
      useLegacyFont: false,
    });
    offset = match.index + match[0].length;
  }
  if (offset < source.length) {
    const wrapper = source.slice(offset);
    segments.push({
      source: wrapper,
      text: fmToUnicode(wrapper, options),
      useLegacyFont: true,
    });
  }
  return segments;
}

const LEGACY_SPANNING_WRAPPERS = [
  { opening: "^", closing: "&" },
  { opening: "z", closing: "Z" },
  { opening: "—", closing: "˜" },
  { opening: "z", closing: "z", closingText: "’" },
  { opening: "“", closing: "”", preserveWrapper: true },
  { opening: "‘", closing: "’", preserveWrapper: true },
  { opening: "(", closing: ")", preserveWrapper: true },
];

function isPreservedNonFmWrapperContent(content) {
  const trimmed = content.trim();
  if (!trimmed) return false;
  if (isNonSinhalaNumericOrCodeToken(trimmed)) return true;
  return isLikelyLatinPhrase(content);
}

function findNextLegacyWrapper(source, offset) {
  for (let index = offset; index < source.length; index += 1) {
    for (const wrapper of LEGACY_SPANNING_WRAPPERS) {
      if (!source.startsWith(wrapper.opening, index)) continue;
      if (wrapper.opening === "z") {
        const latinWord = source.slice(index).match(/^\p{Script=Latin}+/u)?.[0];
        if (
          /\p{Script=Latin}/u.test(source[index - 1] ?? "") ||
          (latinWord && latinWord.length >= 2 && hasEnglishLexeme(latinWord))
        ) {
          continue;
        }
      }
      if (
        wrapper.opening === "(" &&
        index > 0 &&
        !/[\s([{“‘]/u.test(source[index - 1])
      ) {
        continue;
      }

      const closingIndex = source.indexOf(
        wrapper.closing,
        index + wrapper.opening.length,
      );
      const lineEnd = source.indexOf("\n", index + wrapper.opening.length);
      if (closingIndex >= 0 && (lineEnd < 0 || closingIndex < lineEnd)) {
        const content = source.slice(
          index + wrapper.opening.length,
          closingIndex,
        );
        if (wrapper.preserveWrapper) {
          if (!isPreservedNonFmWrapperContent(content)) continue;
          return {
            ...wrapper,
            index,
            closingIndex,
            content,
            preserveContent: true,
          };
        }
        return {
          ...wrapper,
          index,
          closingIndex,
          content,
          preserveContent: isLikelyLatinPhrase(content),
        };
      }
    }
  }
  return null;
}

function isClassifiedConjunctFallback(source, options) {
  const decoded = fmToUnicode(source, options);
  const lexemes = decoded.match(SINHALA_LEXEME_RE) ?? [];
  if (
    lexemes.length !== 1 ||
    !isWellFormedSinhalaToken(decomposeSinhalaTouchingLetters(lexemes[0]))
  )
    return false;
  if (!/^[\p{P}\p{S}\s]*$/u.test(decoded.replace(SINHALA_LEXEME_RE, "")))
    return false;
  const base = decomposeSinhalaTouchingLetters(
    decomposeSinhalaConjuncts(
      lexemes[0].replace(/[\u0dcf-\u0ddf\u0df2-\u0df3]+$/u, ""),
    ),
  );
  return Object.entries(SINHALA_CONJUNCT_CATEGORIES).some(
    ([category, pairs]) =>
      (options.touchingConjuncts ||
        normalizesConjunctCategory(options, category)) &&
      pairs.some((pair) => pair.plain === base),
  );
}

const NON_FM_PUNCTUATION_RE = /[\u3000-\u303f\uff00-\uffef]/u;
const SHARED_CJK_PUNCTUATION_RE = /^[“”‘’—…·]+$/u;
const LEADING_SHARED_CJK_PUNCTUATION_RE = /^([“”‘’—…·]+)(.+)$/u;
const TRAILING_SHARED_CJK_PUNCTUATION_RE = /^(.+?)([“”‘’—…·]+)$/u;

function isOtherScriptLetter(character) {
  return (
    isNonSinhalaLetter(character) &&
    character.codePointAt(0) > 0x7f &&
    !/\p{Script=Latin}/u.test(character) &&
    !isDistinctiveLegacyCharacter(character)
  );
}

export function splitScriptBoundaryParts(input = "") {
  const characters = Array.from(input);
  const grouped = [];
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index];
    let kind;
    if (/\s/u.test(character)) {
      kind = "space";
    } else if (
      SINHALA_BLOCK_RE.test(character) ||
      (SINHALA_JOINERS.has(character) &&
        (SINHALA_BLOCK_RE.test(characters[index - 1] ?? "") ||
          SINHALA_BLOCK_RE.test(characters[index + 1] ?? "")))
    ) {
      kind = "sinhala";
    } else if (isOtherScriptLetter(character)) {
      kind = "other-script";
    } else if (NON_FM_PUNCTUATION_RE.test(character)) {
      kind = "non-fm-punct";
    } else {
      kind = "candidate";
    }
    const previous = grouped.at(-1);
    if (previous?.kind === kind) previous.text += character;
    else grouped.push({ kind, text: character });
  }

  // Shared curly quotes, em-dashes and ellipses bordering CJK or Unicode
  // Sinhala belong to that surrounding script rather than FM legacy slots.
  const parts = [];
  const isBorderScript = (kind) => kind === "other-script" || kind === "sinhala";
  for (let index = 0; index < grouped.length; index += 1) {
    const part = grouped[index];
    if (part.kind !== "candidate") {
      parts.push(part);
      continue;
    }
    const touchesLeft = isBorderScript(grouped[index - 1]?.kind);
    const touchesRight = isBorderScript(grouped[index + 1]?.kind);
    if (
      (touchesLeft || touchesRight) &&
      SHARED_CJK_PUNCTUATION_RE.test(part.text)
    ) {
      parts.push({ kind: "non-fm-punct", text: part.text });
      continue;
    }
    let remaining = part.text;
    let trailing = "";
    if (touchesLeft) {
      const leading = LEADING_SHARED_CJK_PUNCTUATION_RE.exec(remaining);
      if (leading) {
        parts.push({ kind: "non-fm-punct", text: leading[1] });
        remaining = leading[2];
      }
    }
    if (touchesRight) {
      const tail = TRAILING_SHARED_CJK_PUNCTUATION_RE.exec(remaining);
      if (tail) {
        remaining = tail[1];
        trailing = tail[2];
      }
    }
    if (remaining) parts.push({ kind: "candidate", text: remaining });
    if (trailing) parts.push({ kind: "non-fm-punct", text: trailing });
  }
  return parts;
}

export function splitLegacyWrappers(source) {
  const chunks = [];
  let offset = 0;
  let wrapper = findNextLegacyWrapper(source, offset);
  while (wrapper) {
    if (wrapper.index > offset) {
      chunks.push({
        kind: "unwrapped",
        text: source.slice(offset, wrapper.index),
      });
    }
    chunks.push({
      kind: wrapper.preserveContent ? "wrapped-latin" : "wrapped-legacy",
      text: wrapper.content,
    });
    offset = wrapper.closingIndex + wrapper.closing.length;
    wrapper = findNextLegacyWrapper(source, offset);
  }
  if (offset < source.length) {
    chunks.push({ kind: "unwrapped", text: source.slice(offset) });
  }
  return chunks;
}

export function inspectLegacyCandidate(token) {
  const { core } = extractFmWordCore(token);
  const trace = core ? decodeFmWithTrace(core) : null;
  const decoded = trace ? trace.decoded : "";
  const lexiconClass = classifyLexiconToken(token);
  const decodedClass = core ? classifyDecodedSinhalaToken(token) : null;
  const wellFormed = Boolean(core && trace && isValidFmCore(core, trace));
  const strongStructure =
    Boolean(core) && hasStrongDecodedSinhalaStructure(core, false);
  const hasPrebaseOrReduced =
    Boolean(core) && hasFmPrebaseOrReducedForm(core, decoded);
  const isStructuralAscii = FM_STRUCTURAL_ASCII_SEQUENCES.has(core);
  const hasExactLegacyMapEntry = Boolean(core) && legacyDecodeMap.has(core);
  const hasMappedConsonantPunctuation = Array.from(core).some((character) => {
    const target = legacyToUnicodeMap.get(character);
    return (
      /^[\p{P}\p{S}]$/u.test(character) &&
      Array.from(target ?? "").length === 1 &&
      isSinhalaConsonant(target)
    );
  });
  return {
    core,
    decoded,
    lexiconClass,
    decodedClass,
    wellFormed,
    strongStructure,
    hasPrebaseOrReduced,
    isStructuralAscii,
    hasExactLegacyMapEntry,
    hasMappedConsonantPunctuation,
  };
}

function isNonSinhalaLatinToken(entry) {
  return Boolean(
    entry &&
      !entry.useLegacyFont &&
      /\p{Script=Latin}/u.test(entry.source),
  );
}

function isConfirmedSinhalaToken(entry) {
  return Boolean(entry && entry.useLegacyFont && entry.hasSinhalaBase);
}

function convertUnwrappedLegacyText(input, options) {
  const parts = splitScriptBoundaryParts(input);
  if (options.assumeLegacySinhala) {
    return parts.map((part) => {
      const source = part.text;
      if (part.kind !== "candidate") {
        return { source, text: source, useLegacyFont: false };
      }
      return {
        source,
        text: fmToUnicode(source, options),
        useLegacyFont: true,
      };
    });
  }

  // Pass 1: independent token-level classification.
  const entries = parts.map((part) => {
    const source = part.text;
    if (part.kind !== "candidate") {
      return { kind: part.kind, source, useLegacyFont: false };
    }
    const dottedCircleDecoded = decodeDottedCircleFmSign(source, (rest) =>
      fmToUnicode(rest, options),
    );
    if (dottedCircleDecoded !== null) {
      return {
        kind: "candidate",
        source,
        dottedCircleDecoded,
        useLegacyFont: true,
        hasSinhalaBase: false,
      };
    }
    const classification = classifyLexiconToken(source);
    const classifiedFallback =
      (options.touchingConjuncts || hasConjunctNormalization(options)) &&
      isClassifiedConjunctFallback(source, options);
    const useLegacyFont =
      Boolean(classifiedFallback) ||
      (classification !== null
        ? classification !== "latin"
        : isLikelyFmSinhalaToken(source));
    const decodedForCheck = useLegacyFont ? fmToUnicode(source, options) : "";
    const { core: checkCore } = useLegacyFont
      ? extractFmWordCore(source)
      : { core: "" };
    const checkTrace = checkCore ? decodeFmWithTrace(checkCore) : null;
    return {
      kind: "candidate",
      source,
      classification,
      classifiedFallback,
      useLegacyFont,
      hasSinhalaBase:
        useLegacyFont && /[\u0d85-\u0dc6]/u.test(decodedForCheck),
      strongStructure:
        useLegacyFont && hasStrongDecodedSinhalaStructure(source, false),
      hasExplicitFmMarker: Boolean(
        checkCore &&
          checkTrace &&
          (hasFmOnlyCoreMarker(checkCore, checkTrace) ||
            hasFmPrebaseOrReducedForm(checkCore, checkTrace.decoded)),
      ),
      decodedClass: useLegacyFont ? classifyDecodedSinhalaToken(source) : null,
    };
  });

  const adjacentCandidateEntry = (startIndex, step) => {
    let cursor = startIndex + step;
    while (entries[cursor]?.kind === "space") cursor += step;
    return entries[cursor]?.kind === "candidate" ? entries[cursor] : null;
  };

  // Pass 2: contextual disambiguation using resolved neighbor classifications.
  return entries.flatMap((entry, index) => {
    const { source } = entry;
    if (entry.kind !== "candidate") {
      return { source, text: source, useLegacyFont: false };
    }
    if (entry.dottedCircleDecoded !== null && entry.dottedCircleDecoded !== undefined) {
      return {
        source,
        text: entry.dottedCircleDecoded,
        useLegacyFont: true,
      };
    }

    const previous = adjacentCandidateEntry(index, -1);
    const next = adjacentCandidateEntry(index, 1);
    const previousToken = previous?.source;
    const nextToken = next?.source;

    if (/^[A-Z]$/u.test(source) && nextToken === "-") {
      return { source, text: source, useLegacyFont: false };
    }
    if (entry.classification === "latin-wrapped" && !entry.classifiedFallback) {
      return convertWrappedLatinToken(source, options);
    }

    let useLegacyFont = entry.useLegacyFont;

    if (
      useLegacyFont &&
      /^\p{Lu}\p{Ll}+$/u.test(source) &&
      !entry.strongStructure &&
      [previousToken, nextToken].some(
        (neighbor) =>
          /^\p{Lu}\p{Ll}+$/u.test(neighbor ?? "") &&
          !hasStrongDecodedSinhalaStructure(neighbor, false) &&
          ((hasEnglishLexeme(neighbor) &&
            !isKnownDecodedSinhalaToken(source)) ||
            hasEnglishLexeme(source)),
      )
    ) {
      // Preserve an unknown name next to a dictionary-confirmed Latin name,
      // not merely because one FM token happens to start with a capital.
      useLegacyFont = false;
    }

    // Shared typographic symbols (`—`, `…`, `·`, `•`) bordering non-Sinhala text
    // remain punctuation instead of turning into stray FM symbols/conjuncts.
    if (
      useLegacyFont &&
      CONTEXTUAL_TYPOGRAPHIC_SYMBOLS.has(source) &&
      (previous || next) &&
      !isConfirmedSinhalaToken(previous) &&
      !isConfirmedSinhalaToken(next)
    ) {
      useLegacyFont = false;
    }

    // Single uppercase labels beside English words (`Vitamin B`, `Plan B`,
    // `Option A, B, C`) remain Latin when not in a Sinhala run.
    if (
      useLegacyFont &&
      /^[A-Z]$/u.test(source) &&
      (isNonSinhalaLatinToken(previous) || isNonSinhalaLatinToken(next)) &&
      !isConfirmedSinhalaToken(previous) &&
      !isConfirmedSinhalaToken(next)
    ) {
      useLegacyFont = false;
    }

    // Single-letter comma list items (`a, b, c, d, e, f` / `A, B, C, D`)
    // stay Latin when belonging to a contiguous single-letter list run that
    // contains at least one non-Sinhala list item and no Sinhala word borders.
    if (useLegacyFont && /^[A-Za-z],$/u.test(source)) {
      let leftCursor = index;
      let rightCursor = index;
      let hasNonSinhalaSibling = false;
      for (;;) {
        const prevEntry = adjacentCandidateEntry(leftCursor, -1);
        if (!prevEntry || !/^[A-Za-z],?$/u.test(prevEntry.source)) break;
        if (!prevEntry.useLegacyFont) hasNonSinhalaSibling = true;
        leftCursor = entries.indexOf(prevEntry);
      }
      for (;;) {
        const nextEntry = adjacentCandidateEntry(rightCursor, 1);
        if (!nextEntry || !/^[A-Za-z],?$/u.test(nextEntry.source)) break;
        if (!nextEntry.useLegacyFont) hasNonSinhalaSibling = true;
        rightCursor = entries.indexOf(nextEntry);
      }
      const leftBorder = adjacentCandidateEntry(leftCursor, -1);
      const rightBorder = adjacentCandidateEntry(rightCursor, 1);
      if (
        hasNonSinhalaSibling &&
        !isConfirmedSinhalaToken(leftBorder) &&
        !isConfirmedSinhalaToken(rightBorder)
      ) {
        useLegacyFont = false;
      }
    }

    // Single-letter math variables next to ASCII operators (`a + b = c`, `y = f(x)`).
    if (
      useLegacyFont &&
      /^[a-z]$/u.test(source) &&
      [previous, next].some(
        (neighbor) =>
          neighbor &&
          !neighbor.useLegacyFont &&
          /^[+=*/<>-]$/u.test(neighbor.source),
      )
    ) {
      useLegacyFont = false;
    }

    // Unlisted, pure-lowercase ASCII words without explicit FM-only markers
    // stay Latin when embedded in non-Sinhala Latin prose (e.g. `Hello komori world`,
    // `nihao shijie zhongguo laoshi xuesheng`, `Using vercel and supabase`).
    if (
      useLegacyFont &&
      /^[a-z]{3,}$/u.test(source) &&
      !entry.decodedClass &&
      !entry.hasExplicitFmMarker &&
      ((isNonSinhalaLatinToken(previous) && isNonSinhalaLatinToken(next)) ||
        (!entry.strongStructure &&
          (isNonSinhalaLatinToken(previous) || isNonSinhalaLatinToken(next)) &&
          !isConfirmedSinhalaToken(previous) &&
          !isConfirmedSinhalaToken(next)))
    ) {
      useLegacyFont = false;
    }

    if (
      !useLegacyFont &&
      entry.classification === "latin" &&
      source.length <= 4 &&
      /^\p{Script=Latin}+$/u.test(source)
    ) {
      const decoded = fmToUnicode(source);
      // A short Latin word may also be a complete FM syllable. Resolve that
      // collision only inside an otherwise confirmed Sinhala run.
      const isShortFmSyllable =
        isStrictSinhalaWord(decoded) &&
        countSinhalaBaseLetters(decoded) === 1 &&
        SINHALA_DEPENDENT_VOWEL_RE.test(decoded) &&
        hasSinhalaLexeme(decoded);
      const isCaseEncodedHalant =
        /^[a-z][A-Z]a$/u.test(source) &&
        isStrictSinhalaWord(decoded) &&
        countSinhalaBaseLetters(decoded) === 2 &&
        decoded.endsWith("්");
      const previousIsLegacy = Boolean(previous?.useLegacyFont);
      const nextIsLegacy = Boolean(next?.useLegacyFont);
      useLegacyFont =
        (isShortFmSyllable && previousIsLegacy && nextIsLegacy) ||
        (isCaseEncodedHalant && (previousIsLegacy || nextIsLegacy));
    }
    return {
      source,
      text: useLegacyFont ? fmToUnicode(source, options) : source,
      useLegacyFont,
    };
  });
}

export function fmToUnicodeSegments(input = "", options = {}) {
  const source = String(input ?? "");
  if (options.assumeLegacySinhala) {
    return mergeConversionSegments(convertUnwrappedLegacyText(source, options));
  }
  const segments = [];
  let offset = 0;
  let wrapper = findNextLegacyWrapper(source, offset);

  while (wrapper) {
    const preserveContent =
      wrapper.preserveContent &&
      !(
        (options.touchingConjuncts || hasConjunctNormalization(options)) &&
        (wrapper.content.match(/\S+/gu) ?? []).some((token) =>
          isClassifiedConjunctFallback(token, options),
        )
      );
    segments.push(
      ...convertUnwrappedLegacyText(
        source.slice(offset, wrapper.index),
        options,
      ),
      ...(wrapper.preserveWrapper && preserveContent
        ? [
            {
              source: `${wrapper.opening}${wrapper.content}${wrapper.closing}`,
              text: `${wrapper.opening}${wrapper.content}${wrapper.closing}`,
              useLegacyFont: false,
            },
          ]
        : [
            {
              source: wrapper.opening,
              text: fmToUnicode(wrapper.opening, options),
              useLegacyFont: true,
            },
            ...(preserveContent
              ? [
                  {
                    source: wrapper.content,
                    text: decodeLegacySlashesInLatinContent(wrapper.content),
                    useLegacyFont: false,
                  },
                ]
              : convertUnwrappedLegacyText(wrapper.content, options)),
            {
              source: wrapper.closing,
              text:
                wrapper.closingText ?? fmToUnicode(wrapper.closing, options),
              useLegacyFont: true,
            },
          ]),
    );
    offset = wrapper.closingIndex + wrapper.closing.length;
    wrapper = findNextLegacyWrapper(source, offset);
  }

  segments.push(...convertUnwrappedLegacyText(source.slice(offset), options));
  return mergeConversionSegments(segments);
}

export function unicodeToFmPreservingNonSinhala(input = "", options = {}) {
  return unicodeToFmSegments(input, options)
    .map(({ text }) => text)
    .join("");
}

export function fmToUnicodePreservingNonSinhala(input = "", options = {}) {
  return fmToUnicodeSegments(input, options)
    .map(({ text }) => text)
    .join("");
}

export { FM_ABHAYA_LEGACY_ALIASES, FM_ABHAYA_MAPPINGS };
