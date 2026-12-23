// Declarative Sinhala nominal, verbal & clitic suffix tables used by the
// 3-phase Singlish fuzzy engine to resolve unlisted inflected words via
// their dictionary stems (e.g. `dupathaki` -> `දූපත` + `කි` = `දූපතකි`,
// `kolambin` -> `කොළඹ` + `ින්` = `කොළඹින්`, `lankaweda` -> `ලංකාව` + `ේ` + `ද`).

import { SINHALA_CONSONANT_RE } from "./ime-shared.js";

const SINHALA_BASE_LETTER_RE = /[\u0d85-\u0dc6]/u;

export function countSinhalaBaseLetters(text) {
  let count = 0;
  for (const ch of Array.from(text)) {
    if (SINHALA_BASE_LETTER_RE.test(ch)) count += 1;
  }
  return count;
}

// Layer 2: productive Sinhala clitics / particles (නිපාත) that stack at the
// very end of nouns, adjectives, verbs, or already-inflected forms.
const SINGLISH_CLITIC_SUFFIXES = Object.freeze([
  Object.freeze({ latin: "needha", sinhala: "නේද", cost: 0 }),
  Object.freeze({ latin: "nedha", sinhala: "නේද", cost: 0.08 }),
  Object.freeze({ latin: "neda", sinhala: "නේද", cost: 0.12 }),
  Object.freeze({ latin: "wath", sinhala: "වත්", cost: 0 }),
  Object.freeze({ latin: "wat", sinhala: "වත්", cost: 0.1 }),
  Object.freeze({ latin: "nam", sinhala: "නම්", cost: 0 }),
  Object.freeze({ latin: "nee", sinhala: "නේ", cost: 0 }),
  Object.freeze({ latin: "ne", sinhala: "නේ", cost: 0.1 }),
  Object.freeze({ latin: "dha", sinhala: "ද", cost: 0 }),
  Object.freeze({ latin: "da", sinhala: "ද", cost: 0.1 }),
  Object.freeze({ latin: "th", sinhala: "ත්", cost: 0 }),
  Object.freeze({ latin: "t", sinhala: "ත්", cost: 0.12 }),
  Object.freeze({ latin: "ma", sinhala: "ම", cost: 0 }),
  Object.freeze({ latin: "lu", sinhala: "ලු", cost: 0 }),
  Object.freeze({ latin: "ki", sinhala: "කි", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "k", sinhala: "ක්", mode: "no-virama", cost: 0 }),
]);

// Layer 1: nominal case / number endings & productive verbal suffixes.
// `mode: "vowel-sign"` attaches a dependent vowel sign directly onto a stem
// ending in a bare Sinhala consonant (restoring inherent `-a` in Latin stem).
const SINGLISH_INFLECTION_SUFFIXES = Object.freeze([
  // Plural + case
  Object.freeze({ latin: "waladhii", sinhala: "වලදී", mode: "append", cost: 0 }),
  Object.freeze({ latin: "waladii", sinhala: "වලදී", mode: "append", cost: 0.08 }),
  Object.freeze({ latin: "waladi", sinhala: "වලදී", mode: "append", cost: 0.14 }),
  Object.freeze({ latin: "walata", sinhala: "වලට", mode: "append", cost: 0 }),
  Object.freeze({ latin: "walin", sinhala: "වලින්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "wala", sinhala: "වල", mode: "append", cost: 0 }),
  Object.freeze({ latin: "wal", sinhala: "වල්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "warun", sinhala: "වරුන්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "waru", sinhala: "වරු", mode: "append", cost: 0 }),
  Object.freeze({ latin: "laa", sinhala: "ලා", mode: "append", cost: 0 }),
  Object.freeze({ latin: "la", sinhala: "ලා", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "yoo", sinhala: "යෝ", mode: "append", cost: 0 }),
  Object.freeze({ latin: "yo", sinhala: "යෝ", mode: "append", cost: 0.1 }),

  // Indefinite oblique / animate endings (attach to vowel-final stems, never after virama)
  Object.freeze({ latin: "kugen", sinhala: "කුගෙන්", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "kagee", sinhala: "කගේ", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "kage", sinhala: "කගේ", mode: "no-virama", cost: 0.1 }),
  Object.freeze({ latin: "kata", sinhala: "කට", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "kuta", sinhala: "කුට", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "kin", sinhala: "කින්", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "ka", sinhala: "ක", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "ku", sinhala: "කු", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "ekugen", sinhala: "ෙකුගෙන්", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "ekuta", sinhala: "ෙකුට", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "yek", sinhala: "යෙක්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "ek", sinhala: "ෙක්", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "eki", sinhala: "ෙකි", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "eku", sinhala: "ෙකු", mode: "vowel-sign", cost: 0 }),

  // Definite case endings
  Object.freeze({ latin: "ngen", sinhala: "න්ගෙන්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "ngee", sinhala: "න්ගේ", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nge", sinhala: "න්ගේ", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "nta", sinhala: "න්ට", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nwa", sinhala: "න්ව", mode: "append", cost: 0 }),
  Object.freeze({ latin: "gen", sinhala: "ගෙන්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "gee", sinhala: "ගේ", mode: "append", cost: 0 }),
  Object.freeze({ latin: "ge", sinhala: "ගේ", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "yin", sinhala: "යින්", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "yee", sinhala: "යේ", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "ye", sinhala: "යේ", mode: "no-virama", cost: 0.1 }),
  Object.freeze({ latin: "dhii", sinhala: "දී", mode: "append", cost: 0 }),
  Object.freeze({ latin: "dii", sinhala: "දී", mode: "append", cost: 0.08 }),
  Object.freeze({ latin: "di", sinhala: "දී", mode: "append", cost: 0.14 }),
  Object.freeze({ latin: "hi", sinhala: "හි", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "ta", sinhala: "ට", mode: "append", cost: 0 }),
  Object.freeze({ latin: "wa", sinhala: "ව", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "in", sinhala: "ින්", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "en", sinhala: "ෙන්", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "ee", sinhala: "ේ", mode: "vowel-sign", cost: 0 }),
  Object.freeze({ latin: "e", sinhala: "ේ", mode: "vowel-sign", cost: 0.1 }),
  Object.freeze({ latin: "n", sinhala: "න්", mode: "no-virama", cost: 0.05 }),

  // Copula / predicate ending (can stack before Layer 2 clitics, e.g. `hondaineda` -> `හොඳයිනේද`)
  Object.freeze({ latin: "yi", sinhala: "යි", mode: "no-virama", cost: 0 }),
  Object.freeze({ latin: "i", sinhala: "යි", mode: "no-virama", cost: 0.14 }),

  // Productive verbal inflections
  Object.freeze({ latin: "nawaa", sinhala: "නවා", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nawa", sinhala: "නවා", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "nnata", sinhala: "න්නට", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nnam", sinhala: "න්නම්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nnee", sinhala: "න්නේ", mode: "append", cost: 0 }),
  Object.freeze({ latin: "nne", sinhala: "න්නේ", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "nna", sinhala: "න්න", mode: "append", cost: 0 }),
  Object.freeze({ latin: "min", sinhala: "මින්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "woth", sinhala: "වොත්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "wot", sinhala: "වොත්", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "thoth", sinhala: "තොත්", mode: "append", cost: 0 }),
  Object.freeze({ latin: "tot", sinhala: "තොත්", mode: "append", cost: 0.12 }),
  Object.freeze({ latin: "ddii", sinhala: "ද්දී", mode: "append", cost: 0.1 }),
  Object.freeze({ latin: "ddi", sinhala: "ද්දී", mode: "append", cost: 0.16 }),
]);

// Attach a Sinhala inflection/clitic suffix onto a validated Sinhala stem.
export function attachSinhalaSuffix(stemUnicode, suffix) {
  if (!stemUnicode) return null;
  if (suffix.mode === "vowel-sign") {
    const last = Array.from(stemUnicode).at(-1);
    if (!last || !SINHALA_CONSONANT_RE.test(last)) return null;
    return `${stemUnicode}${suffix.sinhala}`;
  }
  if (suffix.mode === "no-virama" && stemUnicode.endsWith("්")) {
    return null;
  }
  return `${stemUnicode}${suffix.sinhala}`;
}

// Generate candidate (latinStem, suffixChain, suffixCost) splits of `rawWord`,
// supporting up to 2 stacked layers: Stem + Layer 1 Inflection + Layer 2 Clitic.
export function generateMorphologicalSplits(rawWord) {
  const lower = rawWord.toLocaleLowerCase("en");
  const splits = [];
  const seen = new Set();

  const pushSplit = (stem, chain, cost) => {
    if (stem.length < 3) return;
    const key = `${stem}|${chain.map((s) => s.sinhala).join("+")}`;
    if (seen.has(key)) return;
    seen.add(key);
    splits.push({ stem, chain, cost });
  };

  // Preserve original casing on the stem prefix when slicing from `rawWord`.
  const sliceStem = (len, restoreA = false) => {
    const base = rawWord.slice(0, len);
    return restoreA && !/[aeiou]$/iu.test(base) ? `${base}a` : base;
  };

  // Single Layer 2 clitic (e.g. `dupathaki`, `gedarada`, `lankawath`, `yanawaneda`)
  for (const clitic of SINGLISH_CLITIC_SUFFIXES) {
    if (!lower.endsWith(clitic.latin)) continue;
    const baseLen = rawWord.length - clitic.latin.length;
    if (baseLen < 3) continue;
    pushSplit(sliceStem(baseLen), [clitic], clitic.cost);

    // Stacked Layer 1 inflection + Layer 2 clitic (e.g. `lankaweda` -> `lankawa` + `ේ` + `ද`,
    // `dupathakath` -> `dupatha` + `ක` + `ත්`, `gedarinma` -> `gedara` + `ින්` + `ම`)
    const subLower = lower.slice(0, baseLen);
    for (const infl of SINGLISH_INFLECTION_SUFFIXES) {
      if (!subLower.endsWith(infl.latin)) continue;
      const stemLen = baseLen - infl.latin.length;
      if (stemLen < 3) continue;
      const restoreA = infl.mode === "vowel-sign";
      pushSplit(
        sliceStem(stemLen, restoreA),
        [infl, clitic],
        infl.cost + clitic.cost + 0.08,
      );
    }
  }

  // Single Layer 1 inflection (e.g. `kolambin`, `dupathakata`, `pasalwalin`)
  for (const infl of SINGLISH_INFLECTION_SUFFIXES) {
    if (!lower.endsWith(infl.latin)) continue;
    const stemLen = rawWord.length - infl.latin.length;
    if (stemLen < 3) continue;
    const restoreA = infl.mode === "vowel-sign";
    pushSplit(sliceStem(stemLen, restoreA), [infl], infl.cost);
  }

  // Prefer shorter, cleaner suffix stacks first to maximize stem coverage.
  splits.sort((a, b) => a.cost - b.cost || b.stem.length - a.stem.length);
  return splits;
}

const UNICODE_SHORT_VOWEL_VARIANTS = [
  ["ේ", "ෙ"],
  ["ී", "ි"],
  ["ෝ", "ො"],
  ["ා", ""],
];

function buildUnicodeSuffixForms(table) {
  const forms = [];
  const seen = new Set();
  const push = (match, sinhala, mode, cost) => {
    if (!match || seen.has(`${match}|${sinhala}`)) return;
    seen.add(`${match}|${sinhala}`);
    forms.push(Object.freeze({ match, sinhala, mode, cost }));
  };
  for (const entry of table) {
    if (entry.cost > 0.05) continue;
    const mode = entry.mode ?? "append";
    push(entry.sinhala, entry.sinhala, mode, entry.cost);
    for (const [longSign, shortSign] of UNICODE_SHORT_VOWEL_VARIANTS) {
      if (entry.sinhala.includes(longSign)) {
        const variant = entry.sinhala.replace(longSign, shortSign);
        if (variant && variant !== entry.sinhala) {
          push(variant, entry.sinhala, mode, entry.cost + 0.1);
        }
      }
    }
  }
  return Object.freeze(forms);
}

const UNICODE_CLITIC_FORMS = buildUnicodeSuffixForms(SINGLISH_CLITIC_SUFFIXES);
const UNICODE_INFLECTION_FORMS = buildUnicodeSuffixForms(
  SINGLISH_INFLECTION_SUFFIXES,
);

function isValidUnicodeStemForSuffix(stem, suffix) {
  if (countSinhalaBaseLetters(stem) < 2) return false;
  if (suffix.mode === "vowel-sign") {
    const last = Array.from(stem).at(-1);
    return Boolean(last && SINHALA_CONSONANT_RE.test(last));
  }
  if (suffix.mode === "no-virama" && stem.endsWith("්")) {
    return false;
  }
  return true;
}

// Generate candidate (stemUnicode, suffixChain, suffixCost) splits directly on
// a Sinhala Unicode word (reused by Wij 9 fuzzy matching with the same 2-layer
// inflection + clitic grammar tables).
export function generateUnicodeMorphologicalSplits(sinhalaWord) {
  const splits = [];
  const seen = new Set();

  const pushSplit = (stem, chain, cost) => {
    const key = `${stem}|${chain.map((s) => s.sinhala).join("+")}`;
    if (seen.has(key)) return;
    seen.add(key);
    splits.push({ stem, chain, cost });
  };

  for (const clitic of UNICODE_CLITIC_FORMS) {
    if (!sinhalaWord.endsWith(clitic.match)) continue;
    const base = sinhalaWord.slice(0, -clitic.match.length);
    if (isValidUnicodeStemForSuffix(base, clitic)) {
      pushSplit(base, [clitic], clitic.cost);
    }

    if (countSinhalaBaseLetters(base) < 2) continue;
    for (const infl of UNICODE_INFLECTION_FORMS) {
      if (!base.endsWith(infl.match)) continue;
      const stem = base.slice(0, -infl.match.length);
      if (!isValidUnicodeStemForSuffix(stem, infl)) continue;
      pushSplit(stem, [infl, clitic], infl.cost + clitic.cost + 0.08);
    }
  }

  for (const infl of UNICODE_INFLECTION_FORMS) {
    if (!sinhalaWord.endsWith(infl.match)) continue;
    const stem = sinhalaWord.slice(0, -infl.match.length);
    if (!isValidUnicodeStemForSuffix(stem, infl)) continue;
    pushSplit(stem, [infl], infl.cost);
  }

  splits.sort((a, b) => a.cost - b.cost || b.stem.length - a.stem.length);
  return splits;
}
