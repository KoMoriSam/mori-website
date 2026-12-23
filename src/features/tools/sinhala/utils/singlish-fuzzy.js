// Modern Standard Singlish phonetic lattice layered on top of the shared
// 3-phase Sinhala fuzzy matching core (`sinhala-fuzzy.js`).

import {
  SINHALA_VIRAMA,
  ZERO_WIDTH_JOINER,
} from "./ime-shared.js";
import {
  createSinhalaFuzzyMatcher,
  createSinhalaPrefixMatcher,
} from "./sinhala-fuzzy.js";
import { generateMorphologicalSplits } from "./sinhala-morphology.js";
import { SINGLISH_CONSONANTS, SINGLISH_VOWELS } from "./singlish-keymap.js";

const MAX_FUZZY_WORD_LENGTH = 28;

// Nasal/cluster fuzzy rules matched before individual consonants.
// Each option emits a consonant-ending sequence with trailing virama so
// any following vowel token strips `්` and attaches its sign uniformly.
const FUZZY_CLUSTERS = Object.freeze([
  Object.freeze({
    key: "nndh",
    options: [{ out: "ඳ්", cost: 0, last: "ඳ" }],
  }),
  Object.freeze({
    key: "nnd",
    options: [{ out: "ඬ්", cost: 0, last: "ඬ" }],
  }),
  Object.freeze({
    key: "nng",
    options: [{ out: "ඟ්", cost: 0, last: "ඟ" }],
  }),
  Object.freeze({
    key: "nnj",
    options: [{ out: "ඦ්", cost: 0, last: "ඦ" }],
  }),
  Object.freeze({
    key: "mmb",
    options: [{ out: "ඹ්", cost: 0, last: "ඹ" }],
  }),
  Object.freeze({
    key: "ndh",
    options: [
      { out: "න්ද්", cost: 0, last: "ද" },
      { out: "ඳ්", cost: 0.32, last: "ඳ" },
      { out: "න්ධ්", cost: 0.42, last: "ධ" },
      { out: "න්‍ද්", cost: 0.5, last: "ද" },
    ],
  }),
  Object.freeze({
    key: "nd",
    options: [
      { out: "න්ඩ්", cost: 0, last: "ඩ" },
      { out: "න්ද්", cost: 0.18, last: "ද" },
      { out: "ඳ්", cost: 0.24, last: "ඳ" },
      { out: "ඬ්", cost: 0.36, last: "ඬ" },
      { out: "න්‍ද්", cost: 0.5, last: "ද" },
      { out: "න්ධ්", cost: 0.65, last: "ධ" },
    ],
  }),
  Object.freeze({
    key: "nh",
    options: [
      { out: "න්හ්", cost: 0, last: "හ" },
      { out: "ංහ්", cost: 0.18, last: "හ" },
    ],
  }),
  Object.freeze({
    key: "nk",
    options: [
      { out: "න්ක්", cost: 0, last: "ක" },
      { out: "ංක්", cost: 0.18, last: "ක" },
    ],
  }),
  Object.freeze({
    key: "ng",
    options: [
      { out: "න්ග්", cost: 0, last: "ග" },
      { out: "ඟ්", cost: 0.32, last: "ඟ" },
      { out: "ංග්", cost: 0.38, last: "ග" },
    ],
  }),
  Object.freeze({
    key: "nj",
    options: [
      { out: "න්ජ්", cost: 0, last: "ජ" },
      { out: "ඦ්", cost: 0.45, last: "ඦ" },
      { out: "ංජ්", cost: 0.48, last: "ජ" },
    ],
  }),
  Object.freeze({
    key: "mb",
    options: [
      { out: "ම්බ්", cost: 0, last: "බ" },
      { out: "ඹ්", cost: 0.24, last: "ඹ" },
      { out: "ම්භ්", cost: 0.62, last: "භ" },
    ],
  }),
  Object.freeze({
    key: "nt",
    options: [
      { out: "න්ට්", cost: 0, last: "ට" },
      { out: "න්ත්", cost: 0.24, last: "ත" },
      { out: "ණ්ට්", cost: 0.45, last: "ට" },
    ],
  }),
  Object.freeze({
    key: "ns",
    options: [
      { out: "න්ස්", cost: 0, last: "ස" },
      { out: "ංස්", cost: 0.34, last: "ස" },
    ],
  }),
  Object.freeze({
    key: "gn",
    options: [
      { out: "ග්න්", cost: 0, last: "න" },
      { out: "ඥ්", cost: 0.45, last: "ඥ" },
    ],
  }),
]);

// Lowercase consonant fuzzy alternatives (explicit uppercase letters stay exact).
const FUZZY_CONSONANT_ALTS = Object.freeze({
  d: [
    { out: "ඩ්", cost: 0, last: "ඩ" },
    { out: "ද්", cost: 0.2, last: "ද" },
    { out: "ධ්", cost: 0.65, last: "ධ" },
    { out: "ඪ්", cost: 0.9, last: "ඪ" },
  ],
  dh: [
    { out: "ද්", cost: 0, last: "ද" },
    { out: "ධ්", cost: 0.35, last: "ධ" },
    { out: "ඩ්", cost: 0.6, last: "ඩ" },
  ],
  t: [
    { out: "ට්", cost: 0, last: "ට" },
    { out: "ත්", cost: 0.24, last: "ත" },
    { out: "ථ්", cost: 0.7, last: "ථ" },
    { out: "ඨ්", cost: 0.85, last: "ඨ" },
  ],
  th: [
    { out: "ත්", cost: 0, last: "ත" },
    { out: "ථ්", cost: 0.4, last: "ථ" },
    { out: "ට්", cost: 0.65, last: "ට" },
  ],
  n: [
    { out: "න්", cost: 0, last: "න" },
    { out: "ණ්", cost: 0.34, last: "ණ" },
  ],
  l: [
    { out: "ල්", cost: 0, last: "ල" },
    { out: "ළ්", cost: 0.46, last: "ළ" },
  ],
  sh: [
    { out: "ශ්", cost: 0, last: "ශ" },
    { out: "ෂ්", cost: 0.3, last: "ෂ" },
  ],
  s: [
    { out: "ස්", cost: 0, last: "ස" },
    { out: "ශ්", cost: 0.42, last: "ශ" },
    { out: "ෂ්", cost: 0.55, last: "ෂ" },
  ],
  b: [
    { out: "බ්", cost: 0, last: "බ" },
    { out: "භ්", cost: 0.45, last: "භ" },
  ],
  k: [
    { out: "ක්", cost: 0, last: "ක" },
    { out: "ඛ්", cost: 0.62, last: "ඛ" },
  ],
  g: [
    { out: "ග්", cost: 0, last: "ග" },
    { out: "ඝ්", cost: 0.62, last: "ඝ" },
  ],
  p: [
    { out: "ප්", cost: 0, last: "ප" },
    { out: "ඵ්", cost: 0.62, last: "ඵ" },
  ],
  ch: [
    { out: "ච්", cost: 0, last: "ච" },
    { out: "ඡ්", cost: 0.6, last: "ඡ" },
  ],
  c: [
    { out: "ච්", cost: 0, last: "ච" },
    { out: "ඡ්", cost: 0.62, last: "ඡ" },
  ],
  j: [
    { out: "ජ්", cost: 0, last: "ජ" },
    { out: "ඣ්", cost: 0.78, last: "ඣ" },
  ],
});

// Lowercase vowel fuzzy alternatives (explicit uppercase vowels stay exact).
const FUZZY_VOWEL_ALTS = Object.freeze({
  a: [
    { ind: "අ", sign: "", cost: 0 },
    { ind: "ආ", sign: "ා", cost: 0.26 },
    { ind: "ඇ", sign: "ැ", cost: 0.55 },
    { ind: "ඈ", sign: "ෑ", cost: 0.85 },
  ],
  ae: [
    { ind: "ඇ", sign: "ැ", cost: 0 },
    { ind: "ඈ", sign: "ෑ", cost: 0.3 },
  ],
  i: [
    { ind: "ඉ", sign: "ි", cost: 0 },
    { ind: "ඊ", sign: "ී", cost: 0.34 },
  ],
  u: [
    { ind: "උ", sign: "ු", cost: 0 },
    { ind: "ඌ", sign: "ූ", cost: 0.34 },
  ],
  e: [
    { ind: "එ", sign: "ෙ", cost: 0 },
    { ind: "ඒ", sign: "ේ", cost: 0.3 },
  ],
  o: [
    { ind: "ඔ", sign: "ො", cost: 0 },
    { ind: "ඕ", sign: "ෝ", cost: 0.3 },
  ],
  ee: [
    { ind: "ඒ", sign: "ේ", cost: 0 },
    { ind: "ඊ", sign: "ී", cost: 0.38 },
  ],
  oo: [
    { ind: "ඕ", sign: "ෝ", cost: 0 },
    { ind: "ඌ", sign: "ූ", cost: 0.38 },
  ],
});

function matchPrefix(source, index, table) {
  for (const entry of table) {
    if (source.startsWith(entry.key, index)) return entry;
  }
  return null;
}

// Parse `rawWord` into an ordered lattice of phonetic tokens with weighted options.
// Returns `null` if the word contains non-Singlish characters (digits/unmapped caps).
function buildPhoneticLattice(rawWord) {
  if (
    !rawWord ||
    rawWord.length > MAX_FUZZY_WORD_LENGTH ||
    !/^[A-Za-z\\]+$/u.test(rawWord)
  ) {
    return null;
  }

  const tokens = [];
  let index = 0;
  let lastType = "none"; // "none" | "consonant" | "vowel" | "modifier"
  let lastConsonant = "";
  let pendingJoin = false;
  let pendingRepaya = false;

  const pushConsonantToken = (options) => {
    const decorated = options.map((opt) => {
      if (pendingJoin) {
        return { ...opt, out: `${ZERO_WIDTH_JOINER}${opt.out}` };
      }
      if (pendingRepaya) {
        return { ...opt, out: `ර්‍${opt.out}` };
      }
      return opt;
    });
    pendingJoin = false;
    pendingRepaya = false;
    tokens.push({ kind: "consonant", options: decorated });
    lastType = "consonant";
    lastConsonant = decorated[0].last;
  };

  while (index < rawWord.length) {
    const ch = rawWord[index];

    // Backslash constructs stay strictly exact (user intentionally typed `\`).
    if (ch === "\\") {
      if (rawWord[index + 1] === "\\") {
        if (lastType === "consonant" && !pendingJoin) {
          lastType = "none";
          lastConsonant = "";
        } else {
          return null;
        }
        index += 2;
        continue;
      }
      if (lastType === "consonant" && !pendingJoin) {
        if (rawWord.startsWith("\\LL", index)) {
          tokens.push({ kind: "vowel-sign", options: [{ out: "ෳ", cost: 0 }] });
          lastType = "vowel";
          lastConsonant = "";
          index += 3;
          continue;
        }
        if (rawWord.startsWith("\\L", index)) {
          tokens.push({ kind: "vowel-sign", options: [{ out: "ෟ", cost: 0 }] });
          lastType = "vowel";
          lastConsonant = "";
          index += 2;
          continue;
        }
        pendingJoin = true;
        index += 1;
        continue;
      }
      if (rawWord.startsWith("\\n", index)) {
        tokens.push({ kind: "raw", options: [{ out: "ං", cost: 0 }] });
        lastType = "modifier";
        lastConsonant = "";
        index += 2;
        continue;
      }
      if (rawWord.startsWith("\\h", index)) {
        tokens.push({ kind: "raw", options: [{ out: "ඃ", cost: 0 }] });
        lastType = "modifier";
        lastConsonant = "";
        index += 2;
        continue;
      }
      if (rawWord.startsWith("\\r", index)) {
        pendingRepaya = true;
        lastType = "none";
        lastConsonant = "";
        index += 2;
        continue;
      }
      return null;
    }

    if (ch === "x" && !pendingJoin && !pendingRepaya) {
      tokens.push({ kind: "raw", options: [{ out: "ං", cost: 0 }] });
      lastType = "modifier";
      lastConsonant = "";
      index += 1;
      continue;
    }
    if (ch === "H" && !pendingJoin && !pendingRepaya) {
      tokens.push({ kind: "raw", options: [{ out: "ඃ", cost: 0 }] });
      lastType = "modifier";
      lastConsonant = "";
      index += 1;
      continue;
    }
    if (ch === "R" && !pendingJoin) {
      if (rawWord.startsWith("Ruu", index)) {
        tokens.push({ kind: "raw", options: [{ out: "ඎ", cost: 0 }] });
        lastType = "vowel";
        lastConsonant = "";
        index += 3;
        continue;
      }
      if (rawWord.startsWith("Ru", index)) {
        tokens.push({ kind: "raw", options: [{ out: "ඍ", cost: 0 }] });
        lastType = "vowel";
        lastConsonant = "";
        index += 2;
        continue;
      }
      pendingRepaya = true;
      lastType = "none";
      lastConsonant = "";
      index += 1;
      continue;
    }
    if (ch === "Y") {
      if (lastType === "consonant" && !pendingJoin && !pendingRepaya) {
        tokens.push({
          kind: "consonant",
          options: [{ out: `${ZERO_WIDTH_JOINER}ය්`, cost: 0, last: "ය" }],
        });
        lastConsonant = "ය";
      } else {
        pushConsonantToken([{ out: "ය්", cost: 0, last: "ය" }]);
      }
      index += 1;
      continue;
    }

    // Post-consonant vocalic `ru`/`ruu`, dependent vowels, rakar `r`, yansaya `y`.
    if (lastType === "consonant" && !pendingJoin && !pendingRepaya) {
      if (
        lastConsonant !== "ර" &&
        lastConsonant !== "ය" &&
        rawWord.startsWith("ruu", index)
      ) {
        tokens.push({
          kind: "vowel-sign",
          options: [
            { out: "ෲ", cost: 0 },
            { out: `${SINHALA_VIRAMA}${ZERO_WIDTH_JOINER}රූ`, cost: 0.55 },
          ],
        });
        lastType = "vowel";
        lastConsonant = "";
        index += 3;
        continue;
      }
      if (
        lastConsonant !== "ර" &&
        lastConsonant !== "ය" &&
        rawWord.startsWith("ru", index)
      ) {
        tokens.push({
          kind: "vowel-sign",
          options: [
            { out: "ෘ", cost: 0 },
            { out: `${SINHALA_VIRAMA}${ZERO_WIDTH_JOINER}රු`, cost: 0.55 },
          ],
        });
        lastType = "vowel";
        lastConsonant = "";
        index += 2;
        continue;
      }

      const vowel = matchPrefix(rawWord, index, SINGLISH_VOWELS);
      if (vowel) {
        const fuzzyOpts = FUZZY_VOWEL_ALTS[vowel.key];
        tokens.push({
          kind: "vowel-sign",
          options: fuzzyOpts
            ? fuzzyOpts.map((opt) => ({ out: opt.sign, cost: opt.cost }))
            : [{ out: vowel.sign, cost: 0 }],
        });
        lastType = "vowel";
        lastConsonant = "";
        index += vowel.key.length;
        continue;
      }

      if (ch === "r" && lastConsonant !== "ර" && lastConsonant !== "ය") {
        tokens.push({
          kind: "consonant",
          options: [
            { out: `${ZERO_WIDTH_JOINER}ර්`, cost: 0, last: "ර" },
            { out: "ර්", cost: 0.65, last: "ර" },
          ],
        });
        lastConsonant = "ර";
        index += 1;
        continue;
      }

      if (ch === "y" && lastConsonant !== "ය") {
        tokens.push({
          kind: "consonant",
          options: [{ out: `${ZERO_WIDTH_JOINER}ය්`, cost: 0, last: "ය" }],
        });
        lastConsonant = "ය";
        index += 1;
        continue;
      }
    }

    // Nasal / prenasalized clusters (only when not following `\` or `R`).
    if (!pendingJoin && !pendingRepaya) {
      const cluster = matchPrefix(rawWord, index, FUZZY_CLUSTERS);
      if (cluster) {
        pushConsonantToken(cluster.options);
        index += cluster.key.length;
        continue;
      }
    }

    // Standard consonant (explicit uppercase letters remain unmutated).
    const consonant = matchPrefix(rawWord, index, SINGLISH_CONSONANTS);
    if (consonant) {
      const alts = FUZZY_CONSONANT_ALTS[consonant.key];
      const nextChar = rawWord[index + consonant.key.length] ?? "";
      // Allow `r` before a consonant to optionally form Repaya (`karma` -> `කර්‍ම`).
      if (
        consonant.key === "r" &&
        !pendingJoin &&
        !pendingRepaya &&
        nextChar &&
        !/[aeiouAEIOU]/u.test(nextChar) &&
        /[a-zA-Z]/u.test(nextChar)
      ) {
        tokens.push({
          kind: "consonant",
          options: [
            { out: "ර්", cost: 0, last: "ර" },
            { out: "ර්‍", cost: 0.45, last: "ර" },
          ],
        });
        lastType = "consonant";
        lastConsonant = "ර";
        index += 1;
        continue;
      }
      pushConsonantToken(
        alts ?? [{ out: `${consonant.unicode}${SINHALA_VIRAMA}`, cost: 0, last: consonant.unicode }],
      );
      index += consonant.key.length;
      continue;
    }

    // Independent vowel.
    if (!pendingJoin && !pendingRepaya) {
      const vowel = matchPrefix(rawWord, index, SINGLISH_VOWELS);
      if (vowel) {
        const fuzzyOpts = FUZZY_VOWEL_ALTS[vowel.key];
        tokens.push({
          kind: "raw",
          options: fuzzyOpts
            ? fuzzyOpts.map((opt) => ({ out: opt.ind, cost: opt.cost }))
            : [{ out: vowel.independent, cost: 0 }],
        });
        lastType = "vowel";
        lastConsonant = "";
        index += vowel.key.length;
        continue;
      }
    }

    // Unmapped character (e.g. `F`, `M`, `Q`, `V`, `W`, `Z`, bare `z`).
    return null;
  }

  if (pendingJoin || pendingRepaya || !tokens.length) return null;
  return tokens;
}

function getSinglishCompoundSplits(rawWord) {
  const splitPoints = [];
  for (let i = 3; i <= rawWord.length - 3; i += 1) {
    const prev = rawWord[i - 1];
    const next = rawWord[i];
    if (/[aeiounmlr]/iu.test(prev) && /[a-zA-Z]/u.test(next)) {
      splitPoints.push(i);
    }
  }
  const mid = rawWord.length / 2;
  splitPoints.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  return splitPoints.map((pos) => ({
    left: rawWord.slice(0, pos),
    right: rawWord.slice(pos),
  }));
}

// Main entry: return up to `maxCandidates` ranked Sinhala Unicode matches
// (`{ unicode, cost }`) for a Latin Singlish word across all 3 phases.
export const searchSinglishFuzzyMatches = createSinhalaFuzzyMatcher({
  isEligible: (word) =>
    Boolean(word) && word.length >= 2 && word.length <= MAX_FUZZY_WORD_LENGTH,
  buildLattice: buildPhoneticLattice,
  canMorph: (word) => word.length >= 4,
  generateSplits: generateMorphologicalSplits,
  canCompound: (word) => word.length >= 6 && word.length <= MAX_FUZZY_WORD_LENGTH,
  getCompoundSplits: getSinglishCompoundSplits,
  minBaseLetters: 1,
});

export const searchSinglishFuzzyPrefixes = createSinhalaPrefixMatcher({
  isEligible: (word) =>
    Boolean(word) && word.length >= 2 && word.length <= MAX_FUZZY_WORD_LENGTH,
  buildLattice: buildPhoneticLattice,
  stripTrailingVirama: true,
});
