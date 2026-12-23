// Client-side O(log N) frequency-ranked Sinhala prefix prediction and
// bigram/trigram next-word prediction engine backed by `predictions.generated.js`.

import { SINHALA_VIRAMA } from "./ime-shared.js";
import { SINHALA_PREDICTION_LEXICON } from "./predictions.generated.js";

const VIRAMA_FALLBACK_RANK_PENALTY = 16;
const CONTEXT_BOOST_BASE = 96;
const CONTEXT_BOOST_STEP = 10;
const CONTEXT_BOOST_LIMIT = 8;

let cachedIndex = null;

function decodeBase64Bytes(base64) {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeUint16LE(base64) {
  const bytes = decodeBase64Bytes(base64);
  const length = bytes.length >>> 1;
  const out = new Uint16Array(length);
  for (let i = 0; i < length; i += 1) {
    const offset = i * 2;
    out[i] = bytes[offset] | (bytes[offset + 1] << 8);
  }
  return out;
}

function decodeUint32LE(base64) {
  const bytes = decodeBase64Bytes(base64);
  const length = bytes.length >>> 2;
  const out = new Uint32Array(length);
  for (let i = 0; i < length; i += 1) {
    const offset = i * 4;
    out[i] =
      (bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)) >>>
      0;
  }
  return out;
}

function buildOffsets(counts) {
  const offsets = new Uint32Array(counts.length + 1);
  let sum = 0;
  for (let i = 0; i < counts.length; i += 1) {
    offsets[i] = sum;
    sum += counts[i];
  }
  offsets[counts.length] = sum;
  return offsets;
}

function decodeFrontCodedWords(encoded, expectedCount) {
  const words = new Array(expectedCount);
  let count = 0;
  let prev = "";
  let i = 0;
  const len = encoded.length;

  while (i < len) {
    const header = encoded.charCodeAt(i);
    const lcp = header <= 0x39 ? header - 0x30 : header - 0x57;
    i += 1;
    const suffixStart = i;
    while (i < len && encoded.charCodeAt(i) >= 0x80) {
      i += 1;
    }
    const word =
      lcp > 0
        ? `${prev.slice(0, lcp)}${encoded.slice(suffixStart, i)}`
        : encoded.slice(suffixStart, i);
    words[count] = word;
    count += 1;
    prev = word;
  }

  if (count !== expectedCount) {
    words.length = count;
  }
  return words;
}

function ensureIndex() {
  if (cachedIndex) return cachedIndex;
  const words = decodeFrontCodedWords(
    SINHALA_PREDICTION_LEXICON.words.join(""),
    SINHALA_PREDICTION_LEXICON.wordCount,
  );
  const ranks = decodeBase64Bytes(SINHALA_PREDICTION_LEXICON.ranks.join(""));
  const bigramData = SINHALA_PREDICTION_LEXICON.bigrams;
  const trigramData = SINHALA_PREDICTION_LEXICON.trigrams;

  const bigrams = bigramData
    ? {
        keys: decodeUint16LE(bigramData.keys.join("")),
        offsets: buildOffsets(decodeBase64Bytes(bigramData.counts.join(""))),
        values: decodeUint16LE(bigramData.values.join("")),
      }
    : {
        keys: new Uint16Array(0),
        offsets: new Uint32Array(1),
        values: new Uint16Array(0),
      };

  const trigrams = trigramData
    ? {
        keys: decodeUint32LE(trigramData.keys.join("")),
        offsets: buildOffsets(decodeBase64Bytes(trigramData.counts.join(""))),
        values: decodeUint16LE(trigramData.values.join("")),
      }
    : {
        keys: new Uint32Array(0),
        offsets: new Uint32Array(1),
        values: new Uint16Array(0),
      };

  cachedIndex = {
    words,
    ranks,
    idStride: SINHALA_PREDICTION_LEXICON.idStride ?? 32768,
    bigrams,
    trigrams,
  };
  return cachedIndex;
}

function lowerBound(words, target) {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (words[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function findWordId(words, word) {
  if (!word) return -1;
  const idx = lowerBound(words, word);
  return idx < words.length && words[idx] === word ? idx : -1;
}

function findNumericIndex(sortedArray, target) {
  let lo = 0;
  let hi = sortedArray.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const value = sortedArray[mid];
    if (value === target) return mid;
    if (value < target) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return -1;
}

function buildContextBoostMap(contextWords) {
  if (!contextWords?.length) return null;
  const nextWords = predictNextSinhalaWords(contextWords, {
    limit: CONTEXT_BOOST_LIMIT,
  });
  if (!nextWords.length) return null;
  const boost = new Map();
  for (let i = 0; i < nextWords.length; i += 1) {
    boost.set(
      nextWords[i],
      Math.max(16, CONTEXT_BOOST_BASE - i * CONTEXT_BOOST_STEP),
    );
  }
  return boost;
}

export function hasSinhalaPrefix(prefix) {
  if (!prefix) return false;
  const { words } = ensureIndex();
  const idx = lowerBound(words, prefix);
  return idx < words.length && words[idx].startsWith(prefix);
}

// Return quantized frequency rank (0..255, lower = more frequent) for a word
// in the top-20k verified Sinhala lexicon, or `null` if absent.
export function getSinhalaWordRank(word) {
  if (!word) return null;
  const { words, ranks } = ensureIndex();
  const idx = findWordId(words, word);
  return idx >= 0 ? ranks[idx] : null;
}

// Predict the most probable next Sinhala words following `contextWords`
// (`[w1]` or `[w0, w1]`), backing off from trigram to bigram with anti-cycle guards.
export function predictNextSinhalaWords(contextWords, { limit = 5 } = {}) {
  if (!contextWords?.length || limit <= 0) return [];
  const { words, idStride, bigrams, trigrams } = ensureIndex();
  const w1 = contextWords[contextWords.length - 1];
  const w0 =
    contextWords.length >= 2 ? contextWords[contextWords.length - 2] : "";
  const id1 = findWordId(words, w1);
  if (id1 < 0) return [];
  const id0 = w0 ? findWordId(words, w0) : -1;

  const results = [];
  const seen = new Set();

  const pushTargetId = (targetId, { blockPrevPrev = false } = {}) => {
    if (results.length >= limit || seen.has(targetId)) return;
    if (targetId === id1 && id0 === id1) return;
    if (blockPrevPrev && id0 >= 0 && targetId === id0) return;
    seen.add(targetId);
    results.push(words[targetId]);
  };

  if (id0 >= 0 && trigrams.keys.length > 0) {
    const triKey = id0 * idStride + id1;
    const tIdx = findNumericIndex(trigrams.keys, triKey);
    if (tIdx >= 0) {
      const start = trigrams.offsets[tIdx];
      const end = trigrams.offsets[tIdx + 1];
      for (let i = start; i < end; i += 1) {
        pushTargetId(trigrams.values[i]);
      }
    }
  }

  if (results.length < limit && bigrams.keys.length > 0) {
    const bIdx = findNumericIndex(bigrams.keys, id1);
    if (bIdx >= 0) {
      const start = bigrams.offsets[bIdx];
      const end = bigrams.offsets[bIdx + 1];
      for (let i = start; i < end; i += 1) {
        pushTargetId(bigrams.values[i], { blockPrevPrev: true });
      }
    }
  }

  return results;
}

// Return contextually expected next words that match an initial short prefix
// (even 1-character prefixes such as `ල` after `ශ්‍රී `).
export function predictContextualPrefixWords(
  contextWords,
  prefix,
  { limit = 5, exclude = null, allowViramaFallback = false } = {},
) {
  if (!contextWords?.length || !prefix || limit <= 0) return [];
  const nextWords = predictNextSinhalaWords(contextWords, {
    limit: CONTEXT_BOOST_LIMIT,
  });
  if (!nextWords.length) return [];

  const bare =
    allowViramaFallback && prefix.endsWith(SINHALA_VIRAMA)
      ? prefix.slice(0, -1)
      : "";
  const results = [];
  const seen = new Set();

  const collect = (query) => {
    if (!query) return;
    for (const word of nextWords) {
      if (results.length >= limit) break;
      if (word === prefix || seen.has(word) || exclude?.has(word)) continue;
      if (!word.startsWith(query)) continue;
      seen.add(word);
      results.push(word);
    }
  };

  collect(prefix);
  if (bare && results.length < limit) {
    collect(bare);
  }
  return results;
}

// Return up to `limit` highest-frequency Sinhala word completions starting
// with `prefix` (excluding exact `prefix` itself and any entries in `exclude`).
export function predictSinhalaWords(
  prefix,
  {
    limit = 5,
    exclude = null,
    allowViramaFallback = false,
    contextWords = null,
  } = {},
) {
  if (!prefix || limit <= 0) return [];
  const { words, ranks } = ensureIndex();
  const contextBoost = buildContextBoostMap(contextWords);
  const best = [];
  const seen = new Set();

  const insertCandidate = (word, score) => {
    if (best.length >= limit) {
      const worst = best[best.length - 1];
      if (
        score > worst.score ||
        (score === worst.score && word.length >= worst.word.length)
      ) {
        return;
      }
    }
    let pos = best.length;
    while (pos > 0) {
      const prev = best[pos - 1];
      if (
        prev.score < score ||
        (prev.score === score && prev.word.length <= word.length)
      ) {
        break;
      }
      pos -= 1;
    }
    best.splice(pos, 0, { word, score });
    if (best.length > limit) best.pop();
  };

  const collectRange = (query, rankPenalty) => {
    const start = lowerBound(words, query);
    for (let i = start; i < words.length; i += 1) {
      const word = words[i];
      if (!word.startsWith(query)) break;
      if (word === prefix || seen.has(word) || exclude?.has(word)) continue;
      seen.add(word);
      const boost = contextBoost?.get(word) ?? 0;
      insertCandidate(word, ranks[i] + rankPenalty - boost);
    }
  };

  collectRange(prefix, 0);

  if (allowViramaFallback && prefix.endsWith(SINHALA_VIRAMA)) {
    const bare = prefix.slice(0, -1);
    if (bare.length >= 2) {
      collectRange(bare, VIRAMA_FALLBACK_RANK_PENALTY);
    }
  }

  return best.map((item) => item.word);
}

// Gather completions across multiple fuzzy prefixes and rank all results
// globally by corpus frequency (including exact dictionary prefixes themselves).
export function predictSinhalaWordsFromPrefixes(
  prefixes,
  { limit = 5, exclude = null, contextWords = null } = {},
) {
  if (!prefixes?.length || limit <= 0) return [];
  const { words, ranks } = ensureIndex();
  const contextBoost = buildContextBoostMap(contextWords);
  const best = [];
  const seen = new Set();

  const insertCandidate = (word, score) => {
    if (best.length >= limit) {
      const worst = best[best.length - 1];
      if (
        score > worst.score ||
        (score === worst.score && word.length >= worst.word.length)
      ) {
        return;
      }
    }
    let pos = best.length;
    while (pos > 0) {
      const prev = best[pos - 1];
      if (
        prev.score < score ||
        (prev.score === score && prev.word.length <= word.length)
      ) {
        break;
      }
      pos -= 1;
    }
    best.splice(pos, 0, { word, score });
    if (best.length > limit) best.pop();
  };

  for (let p = 0; p < prefixes.length; p += 1) {
    const query = prefixes[p];
    if (!query) continue;
    const prefixPenalty = p * 8;
    const start = lowerBound(words, query);
    for (let i = start; i < words.length; i += 1) {
      const word = words[i];
      if (!word.startsWith(query)) break;
      if (seen.has(word) || exclude?.has(word)) continue;
      seen.add(word);
      const boost = contextBoost?.get(word) ?? 0;
      insertCandidate(word, ranks[i] + prefixPenalty - boost);
    }
  }

  return best.map((item) => item.word);
}
