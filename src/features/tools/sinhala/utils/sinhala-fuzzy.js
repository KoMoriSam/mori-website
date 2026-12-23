// Shared 3-phase bounded best-first Sinhala fuzzy matching core reused by both
// Singlish (Latin phonetic lattice) and Wij 9 (Sinhala Unicode phonetic lattice):
//   Phase 1: Whole-word spanning-tree min-heap search against the 195k lexicon.
//   Phase 2: 2-layer morphological suffix/clitic decomposition + stem search.
//   Phase 3: 2-part compound word segmentation for long unlisted compounds.

import {
  SINHALA_CONSONANT_RE,
  SINHALA_DEPENDENT_SIGN_RE,
  SINHALA_MODIFIER_RE,
  SINHALA_VIRAMA,
  ZERO_WIDTH_JOINER,
  ZERO_WIDTH_NON_JOINER,
} from "./ime-shared.js";
import { SINHALA_INDEPENDENT_VOWEL_RE } from "./legacy-orthography.js";
import { hasSinhalaLexeme } from "./lexicon.js";
import {
  attachSinhalaSuffix,
  countSinhalaBaseLetters,
  generateUnicodeMorphologicalSplits,
} from "./sinhala-morphology.js";
import {
  getSinhalaWordRank,
  hasSinhalaPrefix,
} from "./sinhala-predictions.js";

const DEFAULT_CACHE_LIMIT = 64;
const PHASE1_BUDGET = 320;
const PHASE2_TOTAL_BUDGET = 420;
const PHASE2_STEM_BUDGET = 120;
const PHASE3_TOTAL_BUDGET = 220;
const PHASE3_PART_BUDGET = 45;
const PREFIX_PROBE_BUDGET = 60;
const MAX_EDIT_COST = 1.65;
const MAX_PREFIX_COST = 1.2;
const MAX_UNICODE_WORD_LENGTH = 28;
const MAX_FREQUENCY_BONUS = 0.08;

function applyFrequencyTieBreak(word, baseCost) {
  if (baseCost <= 0) return 0;
  const rank = getSinhalaWordRank(word);
  if (rank === null) return baseCost;
  const bonus = ((255 - rank) / 255) * MAX_FREQUENCY_BONUS;
  return Math.max(0.01, baseCost - bonus);
}

function isKnownSinhalaDictWord(unicode) {
  if (hasSinhalaLexeme(unicode)) return true;
  return (
    unicode.includes(ZERO_WIDTH_JOINER) &&
    hasSinhalaLexeme(unicode.replaceAll(ZERO_WIDTH_JOINER, ""))
  );
}

function materializeChoices(tokens, choices) {
  let out = "";
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const opt = token.options[choices[i]];
    if (token.kind === "vowel-sign") {
      out = `${out.slice(0, -1)}${opt.out}`;
    } else {
      out += opt.out;
    }
  }
  return out;
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  push(item) {
    const items = this.items;
    items.push(item);
    let idx = items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (items[parent].cost <= items[idx].cost) break;
      const tmp = items[parent];
      items[parent] = items[idx];
      items[idx] = tmp;
      idx = parent;
    }
  }
  pop() {
    const items = this.items;
    if (!items.length) return null;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let idx = 0;
      const len = items.length;
      for (;;) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && items[left].cost < items[smallest].cost) {
          smallest = left;
        }
        if (right < len && items[right].cost < items[smallest].cost) {
          smallest = right;
        }
        if (smallest === idx) break;
        const tmp = items[idx];
        items[idx] = items[smallest];
        items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

function searchLatticeTokens(
  tokens,
  { budget, maxHits = 5, maxCost = MAX_EDIT_COST, minBaseLetters = 1 } = {},
) {
  if (!tokens?.length) return [];

  const heap = new MinHeap();
  const initial = new Array(tokens.length).fill(0);
  heap.push({ cost: 0, choices: initial, pivot: 0 });

  const hits = [];
  const seenWords = new Set();
  let probes = 0;

  while (probes < budget && hits.length < maxHits) {
    const node = heap.pop();
    if (!node || node.cost > maxCost) break;
    probes += 1;

    const candidate = materializeChoices(tokens, node.choices);
    if (
      !seenWords.has(candidate) &&
      countSinhalaBaseLetters(candidate) >= minBaseLetters &&
      isKnownSinhalaDictWord(candidate)
    ) {
      seenWords.add(candidate);
      hits.push({ unicode: candidate, cost: node.cost });
    }

    for (let i = node.pivot; i < tokens.length; i += 1) {
      const nextChoice = node.choices[i] + 1;
      if (nextChoice >= tokens[i].options.length) continue;
      const nextCost =
        node.cost -
        tokens[i].options[node.choices[i]].cost +
        tokens[i].options[nextChoice].cost;
      if (nextCost > maxCost) continue;
      const nextChoices = node.choices.slice();
      nextChoices[i] = nextChoice;
      heap.push({ cost: nextCost, choices: nextChoices, pivot: i });
    }
  }

  return hits;
}

// Create a cached 3-phase Sinhala fuzzy matcher parameterized by an input-specific
// phonetic lattice builder, 2-layer morphology splitter, and compound splitter.
export function createSinhalaFuzzyMatcher({
  isEligible,
  buildLattice,
  canMorph,
  generateSplits,
  canCompound,
  getCompoundSplits,
  minBaseLetters = 1,
  cacheLimit = DEFAULT_CACHE_LIMIT,
}) {
  const cache = new Map();

  const searchWord = (input, opts) =>
    searchLatticeTokens(buildLattice(input), opts);

  const searchMorph = (input, maxHits = 4) => {
    const splits = generateSplits(input);
    if (!splits.length) return [];

    const results = [];
    const seen = new Set();
    let remainingBudget = PHASE2_TOTAL_BUDGET;

    for (const split of splits) {
      if (remainingBudget <= 0 || results.length >= maxHits) break;
      const stemBudget = Math.min(PHASE2_STEM_BUDGET, remainingBudget);
      remainingBudget -= stemBudget;

      const stemHits = searchWord(split.stem, {
        budget: stemBudget,
        maxHits: 2,
        maxCost: 1.3,
        minBaseLetters: 2,
      });
      for (const stemHit of stemHits) {
        let combined = stemHit.unicode;
        let valid = true;
        for (const suffix of split.chain) {
          const next = attachSinhalaSuffix(combined, suffix);
          if (!next) {
            valid = false;
            break;
          }
          combined = next;
        }
        if (!valid || seen.has(combined)) continue;
        seen.add(combined);
        results.push({
          unicode: combined,
          cost: stemHit.cost + split.cost + 0.48,
        });
      }
    }

    return results;
  };

  const searchCompound = (input, maxHits = 2) => {
    const pairs = getCompoundSplits(input);
    if (!pairs.length) return [];

    const results = [];
    const seen = new Set();
    let remainingBudget = PHASE3_TOTAL_BUDGET;

    for (const { left, right } of pairs) {
      if (remainingBudget <= 0 || results.length >= maxHits) break;
      const leftBudget = Math.min(PHASE3_PART_BUDGET, remainingBudget);
      remainingBudget -= leftBudget;
      const leftHits = searchWord(left, {
        budget: leftBudget,
        maxHits: 1,
        maxCost: 0.95,
        minBaseLetters: 2,
      });
      if (!leftHits.length || remainingBudget <= 0) continue;

      const rightBudget = Math.min(PHASE3_PART_BUDGET, remainingBudget);
      remainingBudget -= rightBudget;
      let rightHits = searchWord(right, {
        budget: rightBudget,
        maxHits: 1,
        maxCost: 1.05,
        minBaseLetters: 2,
      });
      if (!rightHits.length && canMorph(right)) {
        rightHits = searchMorph(right, 1);
      }
      if (!rightHits.length) continue;

      const combined = `${leftHits[0].unicode}${rightHits[0].unicode}`;
      if (seen.has(combined)) continue;
      seen.add(combined);
      results.push({
        unicode: combined,
        cost: leftHits[0].cost + rightHits[0].cost + 1.15,
      });
    }

    return results;
  };

  return function searchFuzzyMatches(rawInput, { maxCandidates = 5 } = {}) {
    if (!isEligible(rawInput)) return [];

    const cacheKey = `${rawInput}|${maxCandidates}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const byWord = new Map();
    const record = (items) => {
      for (const item of items) {
        const prev = byWord.get(item.unicode);
        if (prev === undefined || item.cost < prev) {
          byWord.set(item.unicode, item.cost);
        }
      }
    };

    record(
      searchWord(rawInput, {
        budget: PHASE1_BUDGET,
        maxHits: maxCandidates,
        minBaseLetters,
      }),
    );

    const hasExactZeroHit = [...byWord.values()].some((cost) => cost === 0);
    if (canMorph(rawInput) && (!hasExactZeroHit || byWord.size < 2)) {
      record(searchMorph(rawInput, maxCandidates));
    }

    if (canCompound(rawInput) && byWord.size === 0) {
      record(searchCompound(rawInput, 2));
    }

    const ranked = [...byWord.entries()]
      .map(([unicode, cost]) => ({
        unicode,
        cost: applyFrequencyTieBreak(unicode, cost),
      }))
      .sort((a, b) => a.cost - b.cost || a.unicode.localeCompare(b.unicode))
      .slice(0, maxCandidates);

    if (cache.size >= cacheLimit) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(cacheKey, ranked);
    return ranked;
  };
}

// Lightweight bounded fuzzy-prefix searcher (60 probes) sharing the same
// lattice & MinHeap to power mid-word prefix prediction when fuzzy mode is on.
export function createSinhalaPrefixMatcher({
  isEligible,
  buildLattice,
  stripTrailingVirama = false,
  cacheLimit = DEFAULT_CACHE_LIMIT,
}) {
  const cache = new Map();

  return function searchFuzzyPrefixes(rawInput, { maxPrefixes = 2 } = {}) {
    if (!isEligible(rawInput)) return [];

    const cacheKey = `${rawInput}|${maxPrefixes}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const tokens = buildLattice(rawInput);
    if (!tokens?.length) return [];

    const heap = new MinHeap();
    heap.push({
      cost: 0,
      choices: new Array(tokens.length).fill(0),
      pivot: 0,
    });

    const prefixes = [];
    const seen = new Set();
    let probes = 0;

    while (probes < PREFIX_PROBE_BUDGET && prefixes.length < maxPrefixes) {
      const node = heap.pop();
      if (!node || node.cost > MAX_PREFIX_COST) break;
      probes += 1;

      let candidate = materializeChoices(tokens, node.choices);
      if (
        stripTrailingVirama &&
        candidate.endsWith(SINHALA_VIRAMA) &&
        candidate.length > 2
      ) {
        candidate = candidate.slice(0, -1);
      }
      if (
        candidate.length >= 2 &&
        !seen.has(candidate) &&
        hasSinhalaPrefix(candidate)
      ) {
        seen.add(candidate);
        prefixes.push(candidate);
      }

      for (let i = node.pivot; i < tokens.length; i += 1) {
        const nextChoice = node.choices[i] + 1;
        if (nextChoice >= tokens[i].options.length) continue;
        const nextCost =
          node.cost -
          tokens[i].options[node.choices[i]].cost +
          tokens[i].options[nextChoice].cost;
        if (nextCost > MAX_PREFIX_COST) continue;
        const nextChoices = node.choices.slice();
        nextChoices[i] = nextChoice;
        heap.push({ cost: nextCost, choices: nextChoices, pivot: i });
      }
    }

    if (cache.size >= cacheLimit) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(cacheKey, prefixes);
    return prefixes;
  };
}

// --- Sinhala Unicode phonetic lattice (for Wij 9 fuzzy matching) ---

// 2-consonant unjoined clusters (`C1 + ් + C2`) with common Wij 9 omissions
// (missing `ං`, AltGr prenasalized letters, aspirates, or ZWJ conjuncts).
const UNICODE_CLUSTERS = Object.freeze({
  "න්හ": [
    { out: "න්හ", cost: 0 },
    { out: "ංහ", cost: 0.18 },
  ],
  "න්ක": [
    { out: "න්ක", cost: 0 },
    { out: "ංක", cost: 0.18 },
  ],
  "න්ග": [
    { out: "න්ග", cost: 0 },
    { out: "ඟ", cost: 0.24 },
    { out: "ංග", cost: 0.34 },
    { out: "ංඝ", cost: 0.52 },
  ],
  "න්ද": [
    { out: "න්ද", cost: 0 },
    { out: "ඳ", cost: 0.24 },
    { out: "න්‍ද", cost: 0.42 },
    { out: "න්ධ", cost: 0.45 },
  ],
  "න්ඩ": [
    { out: "න්ඩ", cost: 0 },
    { out: "ඬ", cost: 0.26 },
    { out: "ණ්ඩ", cost: 0.38 },
  ],
  "න්ජ": [
    { out: "න්ජ", cost: 0 },
    { out: "ඦ", cost: 0.38 },
    { out: "ංජ", cost: 0.42 },
  ],
  "න්ස": [
    { out: "න්ස", cost: 0 },
    { out: "ංස", cost: 0.3 },
  ],
  "න්ට": [
    { out: "න්ට", cost: 0 },
    { out: "ණ්ට", cost: 0.38 },
  ],
  "ම්බ": [
    { out: "ම්බ", cost: 0 },
    { out: "ඹ", cost: 0.22 },
    { out: "ම්භ", cost: 0.52 },
  ],
  "ක්ෂ": [
    { out: "ක්ෂ", cost: 0 },
    { out: "ක්‍ෂ", cost: 0.32 },
  ],
  "ද්ධ": [
    { out: "ද්ධ", cost: 0 },
    { out: "ද්‍ධ", cost: 0.36 },
  ],
  "ද්ද": [
    { out: "ද්ද", cost: 0 },
    { out: "ද්ධ", cost: 0.32 },
    { out: "ද්‍ධ", cost: 0.55 },
  ],
});

// Single base consonant confusions in Wij 9 (forgetting Shift / AltGr / sibilant choice).
// Explicit retroflex/aspirated/prenasalized letters stay exact (`cost 0`), except
// `ශ` <-> `ෂ` which are frequently swapped on the Wijesekara keyboard.
const UNICODE_CONSONANT_ALTS = Object.freeze({
  න: [
    { out: "න", cost: 0 },
    { out: "ණ", cost: 0.34 },
  ],
  ල: [
    { out: "ල", cost: 0 },
    { out: "ළ", cost: 0.42 },
  ],
  ස: [
    { out: "ස", cost: 0 },
    { out: "ශ", cost: 0.38 },
    { out: "ෂ", cost: 0.48 },
  ],
  ශ: [
    { out: "ශ", cost: 0 },
    { out: "ෂ", cost: 0.32 },
    { out: "ස", cost: 0.55 },
  ],
  ෂ: [
    { out: "ෂ", cost: 0 },
    { out: "ශ", cost: 0.38 },
  ],
  ද: [
    { out: "ද", cost: 0 },
    { out: "ඳ", cost: 0.28 },
    { out: "ධ", cost: 0.42 },
  ],
  ඩ: [
    { out: "ඩ", cost: 0 },
    { out: "ඬ", cost: 0.34 },
    { out: "ඪ", cost: 0.8 },
  ],
  ග: [
    { out: "ග", cost: 0 },
    { out: "ඟ", cost: 0.3 },
    { out: "ඝ", cost: 0.58 },
  ],
  බ: [
    { out: "බ", cost: 0 },
    { out: "ඹ", cost: 0.28 },
    { out: "භ", cost: 0.42 },
  ],
  ත: [
    { out: "ත", cost: 0 },
    { out: "ථ", cost: 0.42 },
  ],
  ට: [
    { out: "ට", cost: 0 },
    { out: "ඨ", cost: 0.68 },
  ],
  ක: [
    { out: "ක", cost: 0 },
    { out: "ඛ", cost: 0.58 },
  ],
  ප: [
    { out: "ප", cost: 0 },
    { out: "ඵ", cost: 0.58 },
  ],
  ච: [
    { out: "ච", cost: 0 },
    { out: "ඡ", cost: 0.58 },
  ],
  ජ: [
    { out: "ජ", cost: 0 },
    { out: "ඦ", cost: 0.5 },
    { out: "ඣ", cost: 0.72 },
  ],
});

const UNICODE_INHERENT_VOWEL_OPTS = Object.freeze([
  { out: "", cost: 0 },
  { out: "ා", cost: 0.26 },
  { out: "ැ", cost: 0.55 },
]);

const UNICODE_VOWEL_SIGN_ALTS = Object.freeze({
  "ි": [
    { out: "ි", cost: 0 },
    { out: "ී", cost: 0.32 },
  ],
  "ු": [
    { out: "ු", cost: 0 },
    { out: "ූ", cost: 0.32 },
  ],
  "ෙ": [
    { out: "ෙ", cost: 0 },
    { out: "ේ", cost: 0.26 },
  ],
  "ො": [
    { out: "ො", cost: 0 },
    { out: "ෝ", cost: 0.28 },
  ],
  "ැ": [
    { out: "ැ", cost: 0 },
    { out: "ෑ", cost: 0.3 },
  ],
  "ෘ": [
    { out: "ෘ", cost: 0 },
    { out: "ෲ", cost: 0.4 },
  ],
});

const UNICODE_INDEPENDENT_VOWEL_ALTS = Object.freeze({
  අ: [
    { out: "අ", cost: 0 },
    { out: "ආ", cost: 0.28 },
    { out: "ඇ", cost: 0.55 },
  ],
  ඉ: [
    { out: "ඉ", cost: 0 },
    { out: "ඊ", cost: 0.34 },
  ],
  උ: [
    { out: "උ", cost: 0 },
    { out: "ඌ", cost: 0.34 },
  ],
  එ: [
    { out: "එ", cost: 0 },
    { out: "ඒ", cost: 0.3 },
  ],
  ඔ: [
    { out: "ඔ", cost: 0 },
    { out: "ඕ", cost: 0.3 },
  ],
  ඇ: [
    { out: "ඇ", cost: 0 },
    { out: "ඈ", cost: 0.32 },
  ],
});

function buildSinhalaUnicodeLattice(sinhalaWord) {
  if (!sinhalaWord || sinhalaWord.length > MAX_UNICODE_WORD_LENGTH) return null;
  const chars = Array.from(sinhalaWord);
  const tokens = [];
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];

    // Independent vowel
    if (SINHALA_INDEPENDENT_VOWEL_RE.test(ch)) {
      const alts = UNICODE_INDEPENDENT_VOWEL_ALTS[ch];
      tokens.push({ kind: "raw", options: alts ?? [{ out: ch, cost: 0 }] });
      i += 1;
      continue;
    }

    // Modifier (`ං` / `ඃ`)
    if (SINHALA_MODIFIER_RE.test(ch)) {
      tokens.push({ kind: "raw", options: [{ out: ch, cost: 0 }] });
      i += 1;
      continue;
    }

    // Consonant (including Repaya, 2-consonant clusters, ZWJ conjuncts/rakar/yansaya)
    if (SINHALA_CONSONANT_RE.test(ch)) {
      // Explicit Repaya `ර්‍` before a consonant stays exact.
      if (
        ch === "ර" &&
        chars[i + 1] === SINHALA_VIRAMA &&
        chars[i + 2] === ZERO_WIDTH_JOINER &&
        chars[i + 3] &&
        SINHALA_CONSONANT_RE.test(chars[i + 3])
      ) {
        tokens.push({ kind: "raw", options: [{ out: "ර්‍", cost: 0 }] });
        i += 3;
        continue;
      }

      // `ර්` before a consonant can optionally become Repaya `ර්‍` (`දර්ම` -> `ධර්‍ම`).
      if (
        ch === "ර" &&
        chars[i + 1] === SINHALA_VIRAMA &&
        chars[i + 2] &&
        SINHALA_CONSONANT_RE.test(chars[i + 2])
      ) {
        tokens.push({
          kind: "raw",
          options: [
            { out: "ර්", cost: 0 },
            { out: "ර්‍", cost: 0.42 },
          ],
        });
        i += 2;
        continue;
      }

      // 2-consonant unjoined cluster (`න්ක`, `න්හ`, `න්ද`, `ම්බ`, `ද්ද`, `ක්ෂ`, ...)
      if (
        chars[i + 1] === SINHALA_VIRAMA &&
        chars[i + 2] &&
        SINHALA_CONSONANT_RE.test(chars[i + 2])
      ) {
        const clusterKey = `${ch}${SINHALA_VIRAMA}${chars[i + 2]}`;
        const clusterOpts = UNICODE_CLUSTERS[clusterKey];
        if (clusterOpts) {
          tokens.push({ kind: "raw", options: clusterOpts });
          i += 3;
        } else {
          const alts = UNICODE_CONSONANT_ALTS[ch];
          tokens.push({ kind: "raw", options: alts ?? [{ out: ch, cost: 0 }] });
          tokens.push({ kind: "raw", options: [{ out: SINHALA_VIRAMA, cost: 0 }] });
          i += 2;
          continue;
        }
      } else {
        const alts = UNICODE_CONSONANT_ALTS[ch];
        tokens.push({ kind: "raw", options: alts ?? [{ out: ch, cost: 0 }] });
        i += 1;
      }

      // Consume any explicit ZWJ-joined tail (`්‍ර`, `්‍ය`, `්\u200dC2`) intact.
      while (
        chars[i] === SINHALA_VIRAMA &&
        chars[i + 1] === ZERO_WIDTH_JOINER &&
        chars[i + 2] &&
        SINHALA_CONSONANT_RE.test(chars[i + 2])
      ) {
        tokens.push({
          kind: "raw",
          options: [{ out: `${SINHALA_VIRAMA}${ZERO_WIDTH_JOINER}${chars[i + 2]}`, cost: 0 }],
        });
        i += 3;
      }

      // Consume virama (with optional ZWNJ), dependent vowel sign, or inherent `a`.
      if (chars[i] === SINHALA_VIRAMA) {
        if (chars[i + 1] === ZERO_WIDTH_NON_JOINER) {
          tokens.push({
            kind: "raw",
            options: [{ out: `${SINHALA_VIRAMA}${ZERO_WIDTH_NON_JOINER}`, cost: 0 }],
          });
          i += 2;
        } else {
          tokens.push({ kind: "raw", options: [{ out: SINHALA_VIRAMA, cost: 0 }] });
          i += 1;
        }
      } else if (chars[i] && SINHALA_DEPENDENT_SIGN_RE.test(chars[i])) {
        const sign = chars[i];
        const signAlts = UNICODE_VOWEL_SIGN_ALTS[sign];
        tokens.push({ kind: "raw", options: signAlts ?? [{ out: sign, cost: 0 }] });
        i += 1;
      } else {
        tokens.push({ kind: "raw", options: UNICODE_INHERENT_VOWEL_OPTS });
      }
      continue;
    }

    // Any unexpected character aborts fuzzy lattice construction.
    return null;
  }

  return tokens.length ? tokens : null;
}

function getUnicodeCompoundSplits(sinhalaWord) {
  const chars = Array.from(sinhalaWord);
  const splitIndices = [];
  for (let i = 2; i <= chars.length - 2; i += 1) {
    const prev = chars[i - 1];
    const curr = chars[i];
    if (
      (SINHALA_CONSONANT_RE.test(curr) || SINHALA_INDEPENDENT_VOWEL_RE.test(curr)) &&
      prev !== ZERO_WIDTH_JOINER
    ) {
      const left = chars.slice(0, i).join("");
      const right = chars.slice(i).join("");
      if (
        countSinhalaBaseLetters(left) >= 2 &&
        countSinhalaBaseLetters(right) >= 2
      ) {
        splitIndices.push({ left, right, dist: Math.abs(i - chars.length / 2) });
      }
    }
  }
  splitIndices.sort((a, b) => a.dist - b.dist);
  return splitIndices;
}

export const searchSinhalaUnicodeFuzzyMatches = createSinhalaFuzzyMatcher({
  isEligible: (word) =>
    Boolean(word) &&
    word.length <= MAX_UNICODE_WORD_LENGTH &&
    countSinhalaBaseLetters(word) >= 2,
  buildLattice: buildSinhalaUnicodeLattice,
  canMorph: (word) => countSinhalaBaseLetters(word) >= 3,
  generateSplits: generateUnicodeMorphologicalSplits,
  canCompound: (word) => countSinhalaBaseLetters(word) >= 4,
  getCompoundSplits: getUnicodeCompoundSplits,
  minBaseLetters: 2,
});

export const searchSinhalaUnicodeFuzzyPrefixes = createSinhalaPrefixMatcher({
  isEligible: (word) =>
    Boolean(word) &&
    word.length <= MAX_UNICODE_WORD_LENGTH &&
    countSinhalaBaseLetters(word) >= 2,
  buildLattice: buildSinhalaUnicodeLattice,
  stripTrailingVirama: false,
});
