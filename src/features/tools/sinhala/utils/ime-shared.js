import {
  fmToUnicode,
  fmToUnicodePreservingNonSinhala,
  fmToUnicodeSegments,
  splitFmSourceClusters,
  unicodeToFm,
  unicodeToFmPreservingNonSinhala,
} from "./converter.js";
import { hasEnglishWordForm, hasSinhalaLexeme } from "./lexicon.js";
import {
  SINHALA_BLOCK_RE,
  isAsciiAssignmentToken,
  isDottedTechOrDomainToken,
  isNonSinhalaNumericOrCodeToken,
  isSlashJoinedLatinToken,
  isSnakeCaseToken,
  isStrictSinhalaWord,
  isUrlOrEmailToken,
} from "./legacy-orthography.js";

export const ZERO_WIDTH_JOINER = "\u200d";
export const ZERO_WIDTH_NON_JOINER = "\u200c";
export const DOTTED_CIRCLE = "\u25cc";
export const SINHALA_VIRAMA = "්";
export const SINHALA_REPAYA = "ර්‍";
export const SINHALA_RAKAR = "්‍ර";
export const SINHALA_YANSAYA = "්‍ය";
export const SINHALA_CONSONANT_RE = /[\u0d9a-\u0dc6]/u;
export const SINHALA_DEPENDENT_SIGN_RE = /[\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]/u;
export const SINHALA_MODIFIER_RE = /[\u0d82\u0d83]/u;

const TRAILING_PREBASE_F_RE = /(f{1,2})$/u;
const TRAILING_UNICODE_CLUSTER_RE =
  /(?:ර්‍)?[\u0d9a-\u0dc6](?:්\u200d[\u0d9a-\u0dc6])*[\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]*$/u;
const OPEN_QUOTE_CONTEXT_RE = /(?:^|[\s^z—([{‘“])$/u;
const LEADING_PUNCT_RE = /^["'‘’“”[{]+/u;
const TRAILING_PUNCT_RE = /["'‘’“”\]}.,!?;:]+$/u;
const CLUSTER_WINDOW_LIMIT = 24;
const SINGLISH_UPPERCASE_GRAPHEMES = new Set(["AA", "KN", "GN", "RR", "LL"]);
const SINGLISH_CAMEL_PART_RE = /[A-Z]+(?=[A-Z][a-z]|$)|[A-Z]?[a-z]+/gu;

const IME_ENCODE_OPTIONS = Object.freeze({
  preserveConjuncts: true,
  preserveRepaya: true,
  preserveYansaya: true,
  preserveRakaransaya: true,
  compactDaForms: false,
});

export const FM_QWERTY_PUNCTUATION_MAP = Object.freeze({
  ".": "'",
  ",": '"',
  ";": "¦",
  ":": "(",
  "?": "@",
  "/": "$",
  "!": "æ",
  "%": "]",
  "*": ")",
  "(": "^",
  ")": "&",
  _: "¤",
  "=": "}",
  "+": "¬",
});

export function encodeSyllable(unicode) {
  return unicodeToFm(unicode, IME_ENCODE_OPTIONS);
}

export function makeEdit(start, end, replacement) {
  return {
    start,
    end,
    replacement,
    nextCaret: start + replacement.length,
  };
}

export function applyLocalEdit(source, edit) {
  return `${source.slice(0, edit.start)}${edit.replacement}${source.slice(edit.end)}`;
}

export function resolveSmartQuote(quoteType, context, target = "legacy") {
  const isOpening = OPEN_QUOTE_CONTEXT_RE.test(context);
  if (target === "unicode") {
    return quoteType === "single"
      ? isOpening
        ? "‘"
        : "’"
      : isOpening
        ? "“"
        : "”";
  }
  return quoteType === "single"
    ? isOpening
      ? "z"
      : "Z"
    : isOpening
      ? "—"
      : "˜";
}

export function splitWrappedToken(rawText) {
  const leadMatch = LEADING_PUNCT_RE.exec(rawText);
  const leading = leadMatch ? leadMatch[0] : "";
  const rest = rawText.slice(leading.length);
  const trailMatch = TRAILING_PUNCT_RE.exec(rest);
  const trailing = trailMatch ? trailMatch[0] : "";
  const core = trailing ? rest.slice(0, -trailing.length) : rest;
  return { leading, core, trailing };
}

export function formatTargetSinhalaText(
  unicodeText,
  target = "unicode",
  prefixContext = "",
) {
  if (target !== "legacy") return unicodeText;
  let fmOut = "";
  let sinhalaChunk = "";
  const flushChunk = () => {
    if (!sinhalaChunk) return;
    fmOut += encodeSyllable(sinhalaChunk);
    sinhalaChunk = "";
  };
  for (const ch of Array.from(unicodeText)) {
    if (ch === "'" || ch === '"') {
      flushChunk();
      fmOut += resolveSmartQuote(
        ch === "'" ? "single" : "double",
        `${prefixContext}${fmOut}`,
        "legacy",
      );
    } else if (FM_QWERTY_PUNCTUATION_MAP[ch]) {
      flushChunk();
      fmOut += FM_QWERTY_PUNCTUATION_MAP[ch];
    } else {
      sinhalaChunk += ch;
    }
  }
  flushChunk();
  return fmOut;
}

export function applyCompositionOverlay(committedText = "", composition = null) {
  const source = String(committedText ?? "");
  if (
    !composition ||
    !composition.composedText ||
    composition.anchor < 0 ||
    composition.anchor > source.length
  ) {
    return source;
  }
  return `${source.slice(0, composition.anchor)}${composition.composedText}${source.slice(composition.anchor)}`;
}

export function segmentFmWithImeComposition(
  committedText = "",
  composition = null,
  options = {},
) {
  const source = String(committedText ?? "");
  if (
    !composition ||
    !composition.composedText ||
    composition.anchor < 0 ||
    composition.anchor > source.length
  ) {
    return fmToUnicodeSegments(source, options).map((segment) => ({
      ...segment,
      isComposing: false,
    }));
  }

  const { anchor, composedText } = composition;
  const segments = [];
  if (anchor > 0) {
    segments.push(
      ...fmToUnicodeSegments(source.slice(0, anchor), options).map(
        (segment) => ({ ...segment, isComposing: false }),
      ),
    );
  }
  if (composition.isLatin) {
    segments.push({
      source: composedText,
      unicode: composedText,
      useLegacyFont: false,
      isComposing: true,
    });
  } else {
    segments.push(
      ...fmToUnicodeSegments(composedText, {
        ...options,
        assumeLegacySinhala: true,
      }).map((segment) => ({ ...segment, isComposing: true })),
    );
  }
  if (anchor < source.length) {
    segments.push(
      ...fmToUnicodeSegments(source.slice(anchor), options).map((segment) => ({
        ...segment,
        isComposing: false,
      })),
    );
  }
  return segments;
}

export function convertFmWithImeComposition(
  committedText = "",
  composition = null,
  options = {},
) {
  const source = String(committedText ?? "");
  if (
    !composition ||
    !composition.composedText ||
    composition.anchor < 0 ||
    composition.anchor > source.length
  ) {
    return fmToUnicodePreservingNonSinhala(source, options);
  }

  const { anchor, composedText } = composition;
  const before =
    anchor > 0
      ? fmToUnicodePreservingNonSinhala(source.slice(0, anchor), options)
      : "";
  const composing = composition.isLatin
    ? composedText
    : fmToUnicodePreservingNonSinhala(composedText, {
        ...options,
        assumeLegacySinhala: true,
      });
  const after =
    anchor < source.length
      ? fmToUnicodePreservingNonSinhala(source.slice(anchor), options)
      : "";
  return `${before}${composing}${after}`;
}

export function extractTrailingPrebaseFm(before) {
  const match = TRAILING_PREBASE_F_RE.exec(before);
  if (!match) return null;
  const fm = match[1];
  return {
    fm,
    start: before.length - fm.length,
    unicode: fm.length === 2 ? "ෛ" : "ෙ",
  };
}

export function extractTrailingFmCluster(before) {
  if (!before) return null;
  const prebase = extractTrailingPrebaseFm(before);
  if (prebase) {
    return {
      text: prebase.fm,
      start: prebase.start,
      unicode: prebase.unicode,
      isBarePrebase: true,
    };
  }

  const boundaryIndex = Math.max(
    before.lastIndexOf(" "),
    before.lastIndexOf("\n"),
    before.lastIndexOf("\t"),
  );
  const windowStart = Math.max(
    boundaryIndex + 1,
    before.length - CLUSTER_WINDOW_LIMIT,
  );
  const slice = before.slice(windowStart);
  if (!slice) return null;

  const clusters = splitFmSourceClusters(slice, IME_ENCODE_OPTIONS);
  const fm = clusters.at(-1);
  if (!fm) return null;

  return {
    text: fm,
    start: before.length - fm.length,
    unicode: fmToUnicode(fm, IME_ENCODE_OPTIONS),
    isBarePrebase: false,
  };
}

export function extractTrailingUnicodeCluster(before) {
  if (!before) return null;
  const match = TRAILING_UNICODE_CLUSTER_RE.exec(before);
  if (match) {
    return {
      text: match[0],
      start: match.index,
      unicode: match[0],
      isBarePrebase: false,
    };
  }
  const last = Array.from(before).at(-1);
  if (!last) return null;
  return {
    text: last,
    start: before.length - last.length,
    unicode: last,
    isBarePrebase: false,
  };
}

export function stripLastLogicalInputStep(unicode) {
  const chars = Array.from(unicode);
  if (chars.length <= 1) return null;

  const last = chars.at(-1);

  // Reverse compound prebase vowel signs one keystroke at a time.
  if (last === "ෝ") return `${chars.slice(0, -1).join("")}ො`;
  if (last === "ො" || last === "ේ" || last === "ෞ") {
    return `${chars.slice(0, -1).join("")}ෙ`;
  }
  if (last === "ෙ" || last === "ෛ") {
    const stem = chars.slice(0, -1).join("");
    const stemChars = Array.from(stem);
    if (stem.endsWith(SINHALA_RAKAR) || stem.endsWith(SINHALA_YANSAYA)) {
      const reducedStem = stem.slice(0, -3);
      if (reducedStem) return `${reducedStem}${last}`;
    }
    if (
      stemChars.length >= 4 &&
      SINHALA_CONSONANT_RE.test(stemChars.at(-1)) &&
      stemChars.at(-2) === ZERO_WIDTH_JOINER &&
      stemChars.at(-3) === SINHALA_VIRAMA
    ) {
      const prefix = stemChars.slice(0, -3).join("");
      if (prefix === "ර") return last === "ෛ" ? "ෙෙ" : "ෙ";
      if (prefix) return `${prefix}${last}`;
    }
    if (stemChars.length === 1 && SINHALA_CONSONANT_RE.test(stem)) {
      return last === "ෛ" ? "ෙෙ" : "ෙ";
    }
  }
  if (last === "ෲ") return `${chars.slice(0, -1).join("")}ෘ`;

  // Reverse trailing yansaya/rakar as a single step.
  if (unicode.endsWith(SINHALA_RAKAR) || unicode.endsWith(SINHALA_YANSAYA)) {
    const stem = unicode.slice(0, -3);
    if (stem) return stem;
  }

  // Reverse joined conjunct `C1 + ් + ZWJ + C2` back to `C1 + ්`.
  if (
    chars.length >= 4 &&
    SINHALA_CONSONANT_RE.test(last) &&
    chars.at(-2) === ZERO_WIDTH_JOINER &&
    chars.at(-3) === SINHALA_VIRAMA
  ) {
    const prefix = chars.slice(0, -2).join("");
    if (prefix === "ර්") return "";
    return prefix;
  }

  // Remove a single trailing dependent sign or virama (e.g. දි -> ද, දු -> ද, ම් -> ම).
  if (SINHALA_DEPENDENT_SIGN_RE.test(last)) {
    return chars.slice(0, -1).join("");
  }

  return null;
}

function extractNeighborContext(text, anchor) {
  const before = text.slice(0, anchor);
  const after = text.slice(anchor);
  const beforeMatch = /(?:^|\s)(\S+)([ \t]+)$/u.exec(before);
  const afterMatch = /^([ \t]+)(\S+)(?=\s|$)/u.exec(after);
  return {
    beforeWord: beforeMatch ? beforeMatch[1] : "",
    beforeSpace: beforeMatch ? beforeMatch[2] : "",
    afterSpace: afterMatch ? afterMatch[1] : "",
    afterWord: afterMatch ? afterMatch[2] : "",
  };
}

function normalizeContextWordForFm(word, target) {
  if (!word) return "";
  if (target === "unicode" && SINHALA_BLOCK_RE.test(word)) {
    return unicodeToFmPreservingNonSinhala(word, IME_ENCODE_OPTIONS);
  }
  return word;
}

export function isWijesekaraRawWordNonSinhala(
  rawText,
  committedText = "",
  anchor = 0,
  target = "legacy",
  options = {},
) {
  if (!rawText) return false;
  // Pure numeric / punctuation / math keystrokes (e.g. `100%`, `1+2=3`) have
  // no Latin letters; preserve the IME's explicit punctuation mapping.
  if (!/\p{Script=Latin}/u.test(rawText)) return false;
  // Two-letter lower+UPPER sequences (e.g. `rE` = රෑ, `uS` = මී) are Wijesekara
  // consonant + uppercase vowel signs, never English words.
  if (/^[a-z][A-Z]$/u.test(rawText)) return false;

  const { beforeWord, beforeSpace, afterSpace, afterWord } =
    extractNeighborContext(committedText, anchor);
  const beforeContext = beforeWord
    ? `${normalizeContextWordForFm(beforeWord, target)}${beforeSpace}`
    : "";
  const afterContext = afterWord
    ? `${afterSpace}${normalizeContextWordForFm(afterWord, target)}`
    : "";

  const probe = `${beforeContext}${rawText}${afterContext}`;
  const rawStart = beforeContext.length;
  const rawEnd = rawStart + rawText.length;
  const segments = fmToUnicodeSegments(probe, options);

  let offset = 0;
  let sawOverlap = false;
  for (const segment of segments) {
    const nextOffset = offset + segment.source.length;
    if (nextOffset > rawStart && offset < rawEnd) {
      sawOverlap = true;
      if (segment.useLegacyFont) return false;
    }
    offset = nextOffset;
  }
  return sawOverlap;
}

function classifyNeighborWord(word, target, options) {
  if (!word) return "none";
  if (target === "unicode") {
    if (SINHALA_BLOCK_RE.test(word)) return "sinhala";
    if (/\p{Script=Latin}/u.test(word)) return "english";
    return "none";
  }
  const segments = fmToUnicodeSegments(word, options);
  if (segments.some((segment) => segment.useLegacyFont)) return "sinhala";
  if (/\p{Script=Latin}/u.test(word)) return "english";
  return "none";
}

function isEnglishCamelCase(token) {
  if (!/[a-z][A-Z]/u.test(token)) return false;
  if (/(?:[A-Z]{2,})/u.test(token)) {
    const upperRuns = token.match(/[A-Z]{2,}/gu) ?? [];
    if (upperRuns.some((run) => !SINGLISH_UPPERCASE_GRAPHEMES.has(run))) {
      return true;
    }
  }
  const parts = token.match(SINGLISH_CAMEL_PART_RE) ?? [];
  return (
    parts.length >= 2 &&
    parts.every(
      (part) =>
        hasEnglishWordForm(part) ||
        (/^[A-Z]{2,}$/u.test(part) && !SINGLISH_UPPERCASE_GRAPHEMES.has(part)),
    )
  );
}

function isStandardEnglishCasing(token) {
  return /^[a-z]+$/u.test(token) || /^[A-Z][a-z]+$/u.test(token);
}

function isKnownSinhalaWord(unicode) {
  if (hasSinhalaLexeme(unicode)) return true;
  return (
    unicode.includes(ZERO_WIDTH_JOINER) &&
    hasSinhalaLexeme(unicode.replaceAll(ZERO_WIDTH_JOINER, ""))
  );
}

function hasStrongSinglishStructure(coreRaw) {
  return /(?:aa|ii|uu|ae|dh|bh|kh|Sh|Th|Dh|Ch)/u.test(coreRaw);
}

function isEnglishApostropheOrHyphenWord(coreRaw) {
  if (/^[A-Za-z]+'[A-Za-z]+$/u.test(coreRaw)) {
    const [left, right] = coreRaw.split("'");
    return (
      hasEnglishWordForm(coreRaw) ||
      hasEnglishWordForm(left) ||
      ["s", "t", "m", "re", "ve", "ll", "d"].includes(
        right.toLocaleLowerCase("en"),
      )
    );
  }
  if (/^[A-Za-z]+(?:-[A-Za-z]+)+$/u.test(coreRaw)) {
    const parts = coreRaw.split("-");
    return (
      hasEnglishWordForm(coreRaw) ||
      parts.every((part) => part.length === 1 || hasEnglishWordForm(part))
    );
  }
  return false;
}

export function isSinglishRawWordNonSinhala(
  rawText,
  composedUnicode,
  committedText = "",
  anchor = 0,
  target = "unicode",
  options = {},
) {
  if (!rawText || !/\p{Script=Latin}/u.test(rawText)) return false;

  if (
    isUrlOrEmailToken(rawText) ||
    isSnakeCaseToken(rawText) ||
    isNonSinhalaNumericOrCodeToken(rawText) ||
    isAsciiAssignmentToken(rawText) ||
    isSlashJoinedLatinToken(rawText) ||
    isDottedTechOrDomainToken(rawText, composedUnicode)
  ) {
    return true;
  }

  const coreRaw = rawText
    .replace(/^["'‘’“”[{]+/u, "")
    .replace(/["'‘’“”\]}.,!?;:]+$/u, "");
  const coreUnicode = composedUnicode
    .replace(/^["'‘’“”[{]+/u, "")
    .replace(/["'‘’“”\]}.,!?;:]+$/u, "");

  if (!coreRaw || !/\p{Script=Latin}/u.test(coreRaw)) return false;
  if (isEnglishApostropheOrHyphenWord(coreRaw)) return true;

  // Unmapped Latin letters (e.g. Z/F/M/V/W/Q or bare `z`) stay as ASCII in coreUnicode.
  if (/[A-Za-z]/u.test(coreUnicode)) return true;

  // All-uppercase acronyms (PDF, DOCX, API, HTML) except 2-letter Singlish graphemes.
  if (
    /^[A-Z]{2,}$/u.test(coreRaw) &&
    !SINGLISH_UPPERCASE_GRAPHEMES.has(coreRaw)
  ) {
    return true;
  }

  const isSinhalaDict = isKnownSinhalaWord(coreUnicode);
  const isEnglishDict =
    isStandardEnglishCasing(coreRaw) && hasEnglishWordForm(coreRaw);

  if (!isSinhalaDict && isEnglishCamelCase(coreRaw)) {
    return true;
  }

  // Invalid Sinhala orthographic result (e.g. medial independent vowel or virama on rakar/yansaya).
  if (
    !isStrictSinhalaWord(coreUnicode) ||
    (!options.allowIncompleteCluster && /(?:්‍ය|්‍ර)්$/u.test(coreUnicode))
  ) {
    return true;
  }

  const { beforeWord, afterWord } = extractNeighborContext(committedText, anchor);
  const prevKind = classifyNeighborWord(beforeWord, target, options);
  const nextKind = classifyNeighborWord(afterWord, target, options);
  const prevIsEnglish = prevKind === "english";
  const nextIsEnglish = nextKind === "english";
  const prevIsSinhala = prevKind === "sinhala";
  const nextIsSinhala = nextKind === "sinhala";

  // Match converter.js: preserve a Title-Case proper noun bordering a
  // dictionary-confirmed Title-Case English word (e.g. `Hello Gana`).
  if (
    /^\p{Lu}\p{Ll}{2,}$/u.test(coreRaw) &&
    !prevIsSinhala &&
    !nextIsSinhala &&
    [beforeWord, afterWord].some(
      (neighbor) =>
        /^\p{Lu}\p{Ll}+$/u.test(neighbor) && hasEnglishWordForm(neighbor),
    )
  ) {
    return true;
  }

  if (isEnglishDict && !isSinhalaDict) return true;
  if (!isEnglishDict && isSinhalaDict) return false;

  // Both dictionaries match (e.g. `mama`, `his`, `link`, `java`, `gas`, `no`):
  // keep English in English prose, commit Sinhala in Sinhala or standalone context.
  if (isEnglishDict && isSinhalaDict) {
    return (prevIsEnglish || nextIsEnglish) && !(prevIsSinhala && nextIsSinhala);
  }

  // Unlisted words (neither dictionary matches): catch obvious English-only
  // spelling (`ck` as in `docker`) and Latin prose neighbors (`Hello Gana`, `Using eslint`).
  if (/ck/iu.test(coreRaw)) return true;
  if (
    /^[A-Z][a-z]{2,}$/u.test(coreRaw) &&
    (prevIsEnglish || nextIsEnglish) &&
    !prevIsSinhala &&
    !nextIsSinhala
  ) {
    return true;
  }
  if (
    /^[a-z]{3,}$/u.test(coreRaw) &&
    !hasStrongSinglishStructure(coreRaw) &&
    ((prevIsEnglish && nextIsEnglish) ||
      ((prevIsEnglish || nextIsEnglish) && !prevIsSinhala && !nextIsSinhala))
  ) {
    return true;
  }

  return false;
}
