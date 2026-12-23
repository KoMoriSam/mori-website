// Pure continuous next-word prediction helpers shared across Unicode/Legacy
// and Singlish/Wij 9 IME engines.

import { fmToUnicodePreservingNonSinhala } from "./converter.js";
import { formatTargetSinhalaText } from "./ime-shared.js";
import { isStrictSinhalaWord } from "./legacy-orthography.js";
import { predictNextSinhalaWords } from "./sinhala-predictions.js";

const MAX_NEXT_WORD_CANDIDATES = 5;
const CONTEXT_WINDOW_CHARS = 140;
const SINGLE_CHAR_SINHALA_WORDS = new Set(["ඒ", "ද", "ය", "ඈ", "ඌ"]);
const SINHALA_WORD_RE = /^[\u0d80-\u0dff\u200c\u200d]+$/u;
const CLAUSE_BREAK_RE =
  /[.,!?;:()[\]{}"'‘’“”—–/\\|@#$%^&*+=~<>0-9A-Za-z\u0df4]/u;
const TRAILING_CLAUSE_BREAK_RE =
  /[\s.,!?;:()[\]{}"'‘’“”—–/\\|@#$%^&*+=~<>0-9A-Za-z\u0df4]$/u;

function isValidContextWord(word) {
  return (
    (word.length >= 2 || SINGLE_CHAR_SINHALA_WORDS.has(word)) &&
    SINHALA_WORD_RE.test(word) &&
    isStrictSinhalaWord(word)
  );
}

// Extract the 1–2 Sinhala Unicode words immediately preceding `caret` within
// the same clause, decoding Legacy FM text safely without splitting on ASCII
// glyphs like `.` (`ග`) or `,` (`ල`).
export function extractPrecedingSinhalaContext(
  text = "",
  caret = 0,
  target = "unicode",
  conversionOptions = {},
) {
  if (!text || caret <= 0) {
    return { words: [], hasTrailingSpace: false, precededBySpace: false };
  }

  const clampedCaret = Math.min(caret, text.length);
  const lineStart = text.lastIndexOf("\n", clampedCaret - 1) + 1;
  let windowStart = Math.max(lineStart, clampedCaret - CONTEXT_WINDOW_CHARS);

  if (target === "legacy" && windowStart > lineStart) {
    const nextSpace = text.indexOf(" ", windowStart);
    if (nextSpace !== -1 && nextSpace < clampedCaret) {
      windowStart = nextSpace + 1;
    }
  }

  const rawTail = text.slice(windowStart, clampedCaret);
  if (!rawTail) {
    return { words: [], hasTrailingSpace: false, precededBySpace: false };
  }

  const trailingSpacesMatch = /([ ]+)$/u.exec(rawTail);
  const trailingSpaceCount = trailingSpacesMatch
    ? trailingSpacesMatch[1].length
    : 0;
  const precededBySpace = trailingSpaceCount >= 1 || /\s$/u.test(rawTail);

  if (trailingSpaceCount > 1 || (precededBySpace && trailingSpaceCount === 0)) {
    return { words: [], hasTrailingSpace: false, precededBySpace };
  }

  const hasTrailingSpace = trailingSpaceCount === 1;
  const trimmedRawTail = hasTrailingSpace ? rawTail.slice(0, -1) : rawTail;
  if (!trimmedRawTail) {
    return { words: [], hasTrailingSpace, precededBySpace };
  }

  const unicodeTail =
    target === "legacy"
      ? fmToUnicodePreservingNonSinhala(trimmedRawTail, conversionOptions)
      : trimmedRawTail;

  if (!unicodeTail || TRAILING_CLAUSE_BREAK_RE.test(unicodeTail)) {
    return { words: [], hasTrailingSpace, precededBySpace };
  }

  const clauseParts = unicodeTail.split(CLAUSE_BREAK_RE);
  const activeClause = clauseParts[clauseParts.length - 1];
  if (!activeClause) {
    return { words: [], hasTrailingSpace, precededBySpace };
  }

  const tokens = activeClause.split(" ");
  const w1 = (tokens[tokens.length - 1] ?? "").normalize("NFC");
  if (!isValidContextWord(w1)) {
    return { words: [], hasTrailingSpace, precededBySpace };
  }

  const words = [w1];
  if (tokens.length >= 2) {
    const w0 = (tokens[tokens.length - 2] ?? "").normalize("NFC");
    if (isValidContextWord(w0)) {
      words.unshift(w0);
    }
  }

  return { words, hasTrailingSpace, precededBySpace };
}

export function buildNextWordState(
  text,
  caret,
  target = "unicode",
  conversionOptions = {},
  { maxCandidates = MAX_NEXT_WORD_CANDIDATES } = {},
) {
  const { words, hasTrailingSpace } = extractPrecedingSinhalaContext(
    text,
    caret,
    target,
    conversionOptions,
  );
  if (!words.length) return null;

  const nextWords = predictNextSinhalaWords(words, { limit: maxCandidates });
  if (!nextWords.length) return null;

  const candidates = nextWords.map((word) => ({
    id: `nw:${word}`,
    display: word,
    value: formatTargetSinhalaText(word, target, " "),
    unicode: word,
    kind: "sinhala",
  }));

  return {
    anchor: caret,
    contextWords: words,
    label: words.join(" "),
    hasTrailingSpace,
    candidates,
    activeIndex: -1,
  };
}

export function moveNextWordCandidate(state, delta) {
  const count = state?.candidates?.length ?? 0;
  if (!count) return false;
  if (state.activeIndex < 0) {
    state.activeIndex = delta >= 0 ? 0 : count - 1;
  } else {
    state.activeIndex = (((state.activeIndex + delta) % count) + count) % count;
  }
  return true;
}

export function resolveNextWordInsertion(state, index) {
  const candidate = state?.candidates?.[index];
  if (!candidate) return null;
  const replacement = state.hasTrailingSpace
    ? candidate.value
    : ` ${candidate.value}`;
  return {
    candidate,
    replacement,
    nextCaret: state.anchor + replacement.length,
  };
}
