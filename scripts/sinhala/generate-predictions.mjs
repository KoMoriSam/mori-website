import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isStrictSinhalaWord } from "../../src/features/tools/sinhala/utils/legacy-orthography.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = resolve(
  ROOT,
  "src",
  "features",
  "tools",
  "sinhala",
  "utils",
  "predictions.generated.js",
);
const WORDLIST_SOURCE_URL =
  "https://github.com/nlpcuom/Word-Frequency-List-for-Sinhala/blob/main/verified_word_list_200K.si";
const WORDLIST_RAW_URL =
  "https://raw.githubusercontent.com/nlpcuom/Word-Frequency-List-for-Sinhala/main/verified_word_list_200K.si";
const CORPUS_SOURCE_URL =
  "https://huggingface.co/datasets/Navanjana/sinhala-articles";
const CORPUS_RAW_URL =
  "https://huggingface.co/datasets/Navanjana/sinhala-articles/resolve/main/sinhala_dataset.csv";

const SINHALA_WORD_RE = /^[\u0d80-\u0dff\u200c\u200d]+$/u;
const CLAUSE_BREAK_RE =
  /[\r\n.,!?;:()[\]{}"'‘’“”—–/\\|@#$%^&*+=~<>0-9A-Za-z\u0df4]+/u;
const SINGLE_CHAR_SINHALA_WORDS = new Set(["ඒ", "ද", "ය", "ඈ", "ඌ"]);
const MAX_WORD_LENGTH = 28;
const WORD_LIMIT = 20000;
const EXACT_RANK_CUTOFF = 128;

const DEFAULT_CORPUS_MB = 80;
const ID_STRIDE = 32768; // 2^15 > WORD_LIMIT (20,000); fits 3 IDs in 45 bits (< 2^53)
const MAX_BIGRAM_SOURCES = 3200;
const MAX_BIGRAM_TARGETS = 5;
const MIN_BIGRAM_COUNT = 5;
const MIN_BIGRAM_SHARE = 0.012;
const PMI_WEIGHT = 0.2;
const UNIGRAM_DAMPING = 0.35;

const TRIGRAM_VOCAB_RANK_LIMIT = 4000;
const TRIGRAM_PRUNE_THRESHOLD = 650000;
const MAX_TRIGRAM_SOURCES = 900;
const MAX_TRIGRAM_TARGETS = 3;
const MIN_TRIGRAM_COUNT = 12;
const MIN_TRIGRAM_SHARE = 0.06;

function parseCliArgs(argv) {
  const positional = [];
  let corpusMb = DEFAULT_CORPUS_MB;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--corpus-mb") {
      const next = Number(argv[i + 1]);
      if (Number.isFinite(next) && next > 0) {
        corpusMb = next;
      }
      i += 1;
      continue;
    }
    if (arg.startsWith("--corpus-mb=")) {
      const next = Number(arg.slice("--corpus-mb=".length));
      if (Number.isFinite(next) && next > 0) {
        corpusMb = next;
      }
      continue;
    }
    positional.push(arg);
  }
  return {
    wordListPath: positional[0] ?? "",
    corpusPath: positional[1] ?? "",
    corpusBytes: Math.round(corpusMb * 1024 * 1024),
  };
}

function quantizeRank(rank, total) {
  if (rank < EXACT_RANK_CUTOFF) return rank;
  const span = Math.max(2, total - EXACT_RANK_CUTOFF + 1);
  const scaled = Math.floor(
    (Math.log(rank - EXACT_RANK_CUTOFF + 2) / Math.log(span + 1)) * 127,
  );
  return EXACT_RANK_CUTOFF + Math.min(127, Math.max(0, scaled));
}

function commonPrefixLength(prev, curr) {
  const limit = Math.min(prev.length, curr.length, 35);
  let i = 0;
  while (i < limit && prev.charCodeAt(i) === curr.charCodeAt(i)) {
    i += 1;
  }
  return i;
}

function formatChunks(value, width = 120) {
  const chunks = [];
  for (let i = 0; i < value.length; i += width) {
    chunks.push(`    ${JSON.stringify(value.slice(i, i + width))},`);
  }
  return chunks.join("\n");
}

function encodeUint16LEBase64(values) {
  const buf = Buffer.allocUnsafe(values.length * 2);
  for (let i = 0; i < values.length; i += 1) {
    buf.writeUInt16LE(values[i], i * 2);
  }
  return buf.toString("base64");
}

function encodeUint32LEBase64(values) {
  const buf = Buffer.allocUnsafe(values.length * 4);
  for (let i = 0; i < values.length; i += 1) {
    buf.writeUInt32LE(values[i] >>> 0, i * 4);
  }
  return buf.toString("base64");
}

async function readWordListBuffer(sourcePath) {
  if (sourcePath) {
    return readFile(resolve(sourcePath));
  }
  const response = await fetch(WORDLIST_RAW_URL, {
    headers: { "User-Agent": "mori-website-sinhala-generator" },
  });
  if (!response.ok) {
    throw new Error(`无法下载词频词表：HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function* streamCorpusChunks(corpusPath, maxBytes) {
  let bytesRead = 0;
  if (corpusPath) {
    const stream = createReadStream(resolve(corpusPath), {
      highWaterMark: 256 * 1024,
    });
    for await (const rawChunk of stream) {
      const remaining = maxBytes - bytesRead;
      if (remaining <= 0) break;
      const slice =
        rawChunk.length > remaining ? rawChunk.subarray(0, remaining) : rawChunk;
      bytesRead += slice.length;
      yield slice;
      if (bytesRead >= maxBytes) break;
    }
    return;
  }

  const controller = new AbortController();
  const response = await fetch(CORPUS_RAW_URL, {
    headers: {
      "User-Agent": "mori-website-sinhala-generator",
      Range: `bytes=0-${maxBytes - 1}`,
    },
    signal: controller.signal,
  });
  if (!response.ok && response.status !== 206) {
    throw new Error(`无法下载僧伽罗语料：HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  try {
    while (bytesRead < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      const remaining = maxBytes - bytesRead;
      const slice =
        chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      bytesRead += slice.length;
      yield slice;
      if (bytesRead >= maxBytes) {
        controller.abort();
        break;
      }
    }
  } catch (error) {
    if (error?.name !== "AbortError") throw error;
  } finally {
    reader.releaseLock();
  }
}

function pruneSingletons(map) {
  for (const [key, count] of map) {
    if (count <= 1) map.delete(key);
  }
}

function processCorpusLine(
  line,
  wordToId,
  rankById,
  tokenCounts,
  bigramCounts,
  trigramCounts,
  stats,
) {
  const clauses = line.split(CLAUSE_BREAK_RE);
  for (let c = 0; c < clauses.length; c += 1) {
    const clause = clauses[c].trim();
    if (!clause) continue;
    const rawTokens = clause.split(/\s+/u);
    let prev2 = -1;
    let prev1 = -1;

    for (let t = 0; t < rawTokens.length; t += 1) {
      const word = rawTokens[t].normalize("NFC");
      const id = wordToId.get(word);
      if (id === undefined) {
        prev2 = -1;
        prev1 = -1;
        continue;
      }

      tokenCounts[id] += 1;
      stats.totalTokens += 1;

      if (prev1 >= 0) {
        const biKey = prev1 * ID_STRIDE + id;
        bigramCounts.set(biKey, (bigramCounts.get(biKey) ?? 0) + 1);
      }

      if (
        prev2 >= 0 &&
        prev1 >= 0 &&
        id !== prev1 &&
        rankById[prev2] < TRIGRAM_VOCAB_RANK_LIMIT &&
        rankById[prev1] < TRIGRAM_VOCAB_RANK_LIMIT
      ) {
        const triKey = (prev2 * ID_STRIDE + prev1) * ID_STRIDE + id;
        trigramCounts.set(triKey, (trigramCounts.get(triKey) ?? 0) + 1);
      }

      prev2 = prev1;
      prev1 = id;
    }
  }
}

const { wordListPath, corpusPath, corpusBytes } = parseCliArgs(
  process.argv.slice(2),
);

// 1. Build the 20,000-word verified Sinhala prefix lexicon.
const wordListBuffer = await readWordListBuffer(wordListPath);
const wordListCounts = new Map();

for (const line of wordListBuffer.toString("utf8").split(/\r?\n/u)) {
  const parts = line.trim().split(/\s+/u);
  if (parts.length < 2) continue;
  const word = parts[0].normalize("NFC");
  const count = Number(parts[1]);
  if (!Number.isFinite(count) || count <= 0) continue;
  if (
    (word.length < 2 && !SINGLE_CHAR_SINHALA_WORDS.has(word)) ||
    word.length > MAX_WORD_LENGTH ||
    !SINHALA_WORD_RE.test(word) ||
    !isStrictSinhalaWord(word)
  ) {
    continue;
  }
  wordListCounts.set(word, (wordListCounts.get(word) ?? 0) + count);
}

const topWords = [...wordListCounts.entries()]
  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  .slice(0, WORD_LIMIT)
  .map(([word], rank) => ({
    word,
    exactRank: rank,
    rankByte: quantizeRank(rank, WORD_LIMIT),
  }));

// Sort lexicographically by UTF-16 code units so runtime binary search uses
// native JS `<` / `>` comparisons identically across all locales and engines.
topWords.sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));

let frontCoded = "";
let prevWord = "";
const rankBytes = new Uint8Array(topWords.length);
const wordToId = new Map();
const rankById = new Uint16Array(topWords.length);

for (let i = 0; i < topWords.length; i += 1) {
  const { word, exactRank, rankByte } = topWords[i];
  const lcp = commonPrefixLength(prevWord, word);
  frontCoded += `${lcp.toString(36)}${word.slice(lcp)}`;
  rankBytes[i] = rankByte;
  wordToId.set(word, i);
  rankById[i] = exactRank;
  prevWord = word;
}

const ranksBase64 = Buffer.from(rankBytes).toString("base64");
const wordListSha256 = createHash("sha256").update(wordListBuffer).digest("hex");

// 2. Stream the Sinhala article corpus to compute bigram and trigram transitions
// strictly over verified lexicon word IDs.
const corpusHash = createHash("sha256");
const tokenCounts = new Uint32Array(topWords.length);
const bigramCounts = new Map();
const trigramCounts = new Map();
const stats = { totalTokens: 0, totalBytes: 0 };

const decoder = new TextDecoder("utf-8");
let lineRemainder = "";

for await (const chunk of streamCorpusChunks(corpusPath, corpusBytes)) {
  corpusHash.update(chunk);
  stats.totalBytes += chunk.length;
  const text = lineRemainder + decoder.decode(chunk, { stream: true });
  const lines = text.split(/\r?\n/u);
  lineRemainder = lines.pop() ?? "";
  for (let i = 0; i < lines.length; i += 1) {
    processCorpusLine(
      lines[i],
      wordToId,
      rankById,
      tokenCounts,
      bigramCounts,
      trigramCounts,
      stats,
    );
  }
  if (trigramCounts.size > TRIGRAM_PRUNE_THRESHOLD) {
    pruneSingletons(trigramCounts);
  }
}

const trailing = lineRemainder + decoder.decode();
if (trailing) {
  processCorpusLine(
    trailing,
    wordToId,
    rankById,
    tokenCounts,
    bigramCounts,
    trigramCounts,
    stats,
  );
}

const corpusSha256 = corpusHash.digest("hex");

// 3. Score and compact Bigrams: top MAX_BIGRAM_SOURCES words by corpus count.
const bigramsBySource = new Map();
for (const [biKey, count] of bigramCounts) {
  if (count < MIN_BIGRAM_COUNT) continue;
  const w1 = Math.floor(biKey / ID_STRIDE);
  const w2 = biKey - w1 * ID_STRIDE;
  const c1 = tokenCounts[w1];
  const c2 = tokenCounts[w2];
  if (!c1 || !c2 || count / c1 < MIN_BIGRAM_SHARE) continue;
  const p2 = c2 / stats.totalTokens;
  const score =
    Math.log(count) +
    PMI_WEIGHT * Math.log(count / (c1 * Math.pow(p2, UNIGRAM_DAMPING)));
  let list = bigramsBySource.get(w1);
  if (!list) {
    list = [];
    bigramsBySource.set(w1, list);
  }
  list.push({ w2, count, score });
}

const bigramEntries = [];
for (const [w1, list] of bigramsBySource) {
  list.sort((a, b) => b.score - a.score || b.count - a.count || a.w2 - b.w2);
  bigramEntries.push({
    w1,
    sourceCount: tokenCounts[w1],
    targets: list.slice(0, MAX_BIGRAM_TARGETS).map((item) => item.w2),
  });
}

bigramEntries.sort((a, b) => b.sourceCount - a.sourceCount || a.w1 - b.w1);
const selectedBigrams = bigramEntries
  .slice(0, MAX_BIGRAM_SOURCES)
  .sort((a, b) => a.w1 - b.w1);

const bigramTargetLookup = new Map(
  selectedBigrams.map((entry) => [entry.w1, entry.targets]),
);
const bigramKeys = [];
const bigramTargetCounts = new Uint8Array(selectedBigrams.length);
const bigramValues = [];

for (let i = 0; i < selectedBigrams.length; i += 1) {
  const { w1, targets } = selectedBigrams[i];
  bigramKeys.push(w1);
  bigramTargetCounts[i] = targets.length;
  for (const w2 of targets) {
    bigramValues.push(w2);
  }
}

// 4. Score and compact Trigrams: keep only pairs that add meaningful ordering
// value over the plain bigram fallback.
const trigramsByPair = new Map();
for (const [triKey, count] of trigramCounts) {
  if (count < MIN_TRIGRAM_COUNT) continue;
  const pairKey = Math.floor(triKey / ID_STRIDE);
  const w2 = triKey - pairKey * ID_STRIDE;
  const pairSupport = bigramCounts.get(pairKey) ?? 0;
  const c2 = tokenCounts[w2];
  if (!pairSupport || !c2 || count / pairSupport < MIN_TRIGRAM_SHARE) continue;
  const p2 = c2 / stats.totalTokens;
  const score =
    Math.log(count) +
    PMI_WEIGHT * Math.log(count / (pairSupport * Math.pow(p2, UNIGRAM_DAMPING)));
  let list = trigramsByPair.get(pairKey);
  if (!list) {
    list = [];
    trigramsByPair.set(pairKey, list);
  }
  list.push({ w2, count, score });
}

const trigramEntries = [];
for (const [pairKey, list] of trigramsByPair) {
  list.sort((a, b) => b.score - a.score || b.count - a.count || a.w2 - b.w2);
  const targets = list.slice(0, MAX_TRIGRAM_TARGETS).map((item) => item.w2);
  const w1 = pairKey % ID_STRIDE;
  const fallback = bigramTargetLookup.get(w1);
  const duplicatesFallbackPrefix =
    fallback &&
    fallback.length >= targets.length &&
    targets.every((id, idx) => fallback[idx] === id);
  if (duplicatesFallbackPrefix) continue;

  const totalSupport = list
    .slice(0, MAX_TRIGRAM_TARGETS)
    .reduce((sum, item) => sum + item.count, 0);
  trigramEntries.push({ pairKey, totalSupport, targets });
}

trigramEntries.sort(
  (a, b) => b.totalSupport - a.totalSupport || a.pairKey - b.pairKey,
);
const selectedTrigrams = trigramEntries
  .slice(0, MAX_TRIGRAM_SOURCES)
  .sort((a, b) => a.pairKey - b.pairKey);

const trigramKeys = [];
const trigramTargetCounts = new Uint8Array(selectedTrigrams.length);
const trigramValues = [];

for (let i = 0; i < selectedTrigrams.length; i += 1) {
  const { pairKey, targets } = selectedTrigrams[i];
  trigramKeys.push(pairKey);
  trigramTargetCounts[i] = targets.length;
  for (const w2 of targets) {
    trigramValues.push(w2);
  }
}

const bigramKeysBase64 = encodeUint16LEBase64(bigramKeys);
const bigramCountsBase64 = Buffer.from(bigramTargetCounts).toString("base64");
const bigramValuesBase64 = encodeUint16LEBase64(bigramValues);
const trigramKeysBase64 = encodeUint32LEBase64(trigramKeys);
const trigramCountsBase64 = Buffer.from(trigramTargetCounts).toString("base64");
const trigramValuesBase64 = encodeUint16LEBase64(trigramValues);

const generated = `// AUTO GENERATED by scripts/sinhala/generate-predictions.mjs
// Lexicon Source: ${WORDLIST_SOURCE_URL}
// Lexicon SHA-256: ${wordListSha256}
// Lexicon License: CC BY 4.0 (National Languages Processing Centre, University of Moratuwa)
// N-gram Corpus Source: ${CORPUS_SOURCE_URL} (first ${(stats.totalBytes / (1024 * 1024)).toFixed(1)} MB, ${stats.totalTokens} matched tokens)
// N-gram Corpus Prefix SHA-256: ${corpusSha256}
// N-gram Corpus License: Apache-2.0 (statistical word-ID transition index only; no corpus text bundled)

export const SINHALA_PREDICTION_LEXICON = {
  wordCount: ${topWords.length},
  idStride: ${ID_STRIDE},
  words: [
${formatChunks(frontCoded, 120)}
  ],
  ranks: [
${formatChunks(ranksBase64, 100)}
  ],
  bigrams: {
    sourceCount: ${bigramKeys.length},
    edgeCount: ${bigramValues.length},
    keys: [
${formatChunks(bigramKeysBase64, 100)}
    ],
    counts: [
${formatChunks(bigramCountsBase64, 100)}
    ],
    values: [
${formatChunks(bigramValuesBase64, 100)}
    ],
  },
  trigrams: {
    sourceCount: ${trigramKeys.length},
    edgeCount: ${trigramValues.length},
    keys: [
${formatChunks(trigramKeysBase64, 100)}
    ],
    counts: [
${formatChunks(trigramCountsBase64, 100)}
    ],
    values: [
${formatChunks(trigramValuesBase64, 100)}
    ],
  },
};
`;

await writeFile(OUTPUT, generated, "utf8");
console.log(
  `僧伽罗联想词库与连续转移索引已生成：${topWords.length} 词（前缀差分 ${frontCoded.length} 字符）、${bigramKeys.length} 组 Bigram（${bigramValues.length} 条边）、${trigramKeys.length} 组 Trigram（${trigramValues.length} 条边），采样语料 ${(stats.totalBytes / (1024 * 1024)).toFixed(1)} MB（${stats.totalTokens} 匹配词元）。文件：${OUTPUT}`,
);
