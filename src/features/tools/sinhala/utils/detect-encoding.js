import {
  fmToUnicode,
  inspectLegacyCandidate,
  splitLegacyWrappers,
  splitScriptBoundaryParts,
} from "./converter.js";
import { hasEnglishWordForm } from "./lexicon.js";

const SINHALA_CHAR_RE = /[\u0d80-\u0dff]/gu;
const SINHALA_BASE_LETTER_RE = /[\u0d85-\u0dc6]/u;
const SINHALA_TEXT_RE = /[\u0d80-\u0dff]/u;
const DOMINANCE_THRESHOLD = 0.7;

const URL_OR_EMAIL_RE =
  /^(?:https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[^\s@]+$)/iu;
const PURE_NUMERIC_OR_DATE_RE =
  /^[\p{P}\p{S}]*\d+(?:[.,:/_-]\d+)*[\p{P}\p{S}%]*$/u;
const LEADING_NUMERIC_PREFIX_RE = /^\d+(?:[.,:/-]\d+)*%?(?=\S)/u;
const PURE_SYMBOLS_OR_DIGITS_RE = /^[\p{P}\p{S}\p{N}]+$/u;
const PURE_LOWERCASE_ASCII_RE = /^[a-z]+$/u;
const NORMAL_CASED_ASCII_RE = /^(?:[a-z]+|[A-Z][a-z]+|[A-Z]+)$/u;
const PUNCTUATED_ASCII_WORD_RE =
  /^([a-z]+|[A-Z][a-z]+|[A-Z]+)[,.:;!?]+$/u;
const TRAILING_PUNCT_WESTERN_WORD_RE =
  /^(?:[a-zà-öø-ÿ]+|[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+)[,.:;]$/u;
const TITLE_CASE_ASCII_RE = /^[A-Z][a-z]+$/u;
const INTERNAL_OR_MULTI_UPPER_RE = /(?:[a-z][A-Z]|[A-Z].*[A-Z])/u;
const FM_REDUCED_OR_BRAID_RE = /[`%H_–]/u;
const FM_STACKED_VOWEL_CORE_RE = /^f+.*[=+.,;:/<>[\]{}*|~]/u;
// Lowercase Western-European accented letters share codepoints with FM glyphs
// (e.g. é/è/ç/ü/ö) and must not alone mark European prose as Legacy Sinhala.
const WESTERN_LOWER_DIACRITIC_RE = /^[a-zà-öø-ÿ]+$/u;
const SHARED_TYPOGRAPHIC_SYMBOL_RE =
  /[“”‘’—–…•·°×÷−§©®±£¥¢¤¦¬«»¶†‡‰‹›™¼½¹²³ºª¿¡]/u;
const EXPLICIT_LEGACY_IGNORED_PUNCT_RE =
  /^[“”‘’—–…•·°×÷−.,:;!?()[\]{}<>'"/\\-]+$/u;
const NON_WESTERN_DISTINCTIVE_FM_RE = /[^\u0000-\u007fa-zà-öø-ÿ]/u;
const ARTWORK_FONT_RE = /^(?:Wingdings|Webdings|Symbol)/iu;
const EAST_ASIA_NON_FM_ONLY_RE =
  /^[\s\p{N}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef“”‘’—–…•·°×÷−.,;:!?()[\]{}<>'"/-]+$/u;

export function isLegacySinhalaFont(family = "") {
  const normalized = family.replace(/\s/gu, "");
  if (!normalized || /unicode|uniweb/iu.test(normalized)) return false;
  return /^(?:FM|Bu_?Nisansala$)/iu.test(normalized);
}

export function isEastAsiaOnlyRun(text, eastAsiaHint = false) {
  if (!eastAsiaHint || !text) return false;
  return !/[A-Za-z]/u.test(text) && EAST_ASIA_NON_FM_ONLY_RE.test(text);
}

function countSinhalaChars(text) {
  return text.match(SINHALA_CHAR_RE)?.length ?? 0;
}

function hasFmOnlyStructuralMarker(core, info) {
  if (
    info.hasMappedConsonantPunctuation &&
    !TRAILING_PUNCT_WESTERN_WORD_RE.test(core)
  ) {
    return true;
  }
  if (info.hasPrebaseOrReduced) return true;
  if (FM_REDUCED_OR_BRAID_RE.test(core)) return true;
  if (INTERNAL_OR_MULTI_UPPER_RE.test(core)) return true;
  if (
    TITLE_CASE_ASCII_RE.test(core) &&
    info.decoded.includes("ං") &&
    /[\u0dcf-\u0ddf\u0df2-\u0df3]/u.test(info.decoded)
  ) {
    return true;
  }
  return Array.from(core).some(
    (character) =>
      character.codePointAt(0) > 0x7f &&
      NON_WESTERN_DISTINCTIVE_FM_RE.test(character) &&
      !SHARED_TYPOGRAPHIC_SYMBOL_RE.test(character),
  );
}

function classifySingleCandidateToken(token) {
  if (!token || URL_OR_EMAIL_RE.test(token)) {
    return { strength: "none", chars: 0 };
  }
  if (PURE_NUMERIC_OR_DATE_RE.test(token)) {
    return { strength: "none", chars: 0 };
  }
  if (token === "›") {
    return { strength: "weak", chars: 5 };
  }

  let candidate = token;
  if (/\d/u.test(candidate)) {
    const stripped = candidate.replace(LEADING_NUMERIC_PREFIX_RE, "");
    if (!stripped || stripped === candidate || /\d/u.test(stripped)) {
      return { strength: "none", chars: 0 };
    }
    candidate = stripped;
  }

  if (
    candidate.includes("_") &&
    candidate.split("_").every((part) => part && hasEnglishWordForm(part))
  ) {
    return { strength: "none", chars: 0 };
  }

  const info = inspectLegacyCandidate(candidate);
  const { core, decoded } = info;
  if (!core) return { strength: "none", chars: 0 };

  // Explicit braided or stacked FM sequences in the mapping table (e.g. `Co, `±, f.=da).
  if (
    info.hasExactLegacyMapEntry &&
    (core.startsWith("`") ||
      core.startsWith("f`") ||
      FM_STACKED_VOWEL_CORE_RE.test(core)) &&
    SINHALA_BASE_LETTER_RE.test(decoded)
  ) {
    return { strength: "strong", chars: countSinhalaChars(decoded) };
  }

  if (PURE_SYMBOLS_OR_DIGITS_RE.test(core)) {
    return { strength: "none", chars: 0 };
  }

  if (info.lexiconClass === "latin" || info.lexiconClass === "latin-wrapped") {
    return { strength: "none", chars: 0 };
  }

  const punctuatedAscii = PUNCTUATED_ASCII_WORD_RE.exec(core);
  if (punctuatedAscii && hasEnglishWordForm(punctuatedAscii[1])) {
    return { strength: "none", chars: 0 };
  }

  const normalCasedAscii = NORMAL_CASED_ASCII_RE.test(core);
  if (normalCasedAscii && hasEnglishWordForm(core)) {
    return { strength: "none", chars: 0 };
  }

  if (!SINHALA_BASE_LETTER_RE.test(decoded)) {
    return { strength: "none", chars: 0 };
  }

  const chars = countSinhalaChars(decoded);

  if (info.isStructuralAscii && info.wellFormed) {
    return { strength: "strong", chars };
  }

  if (info.decodedClass === "exact" || info.decodedClass === "inflected") {
    if (
      (PURE_LOWERCASE_ASCII_RE.test(core) && core.length <= 3) ||
      (WESTERN_LOWER_DIACRITIC_RE.test(core) && core.length <= 2)
    ) {
      return { strength: "weak", chars };
    }
    return { strength: "strong", chars };
  }

  if (info.strongStructure) {
    return hasFmOnlyStructuralMarker(core, info)
      ? { strength: "strong", chars }
      : { strength: "weak", chars };
  }

  if (
    info.wellFormed &&
    INTERNAL_OR_MULTI_UPPER_RE.test(core) &&
    (decoded.match(/[\u0d85-\u0dc6]/gu)?.length ?? 0) >= 2 &&
    /[\u0dca\u0dcf-\u0ddf\u0df2\u0df3]/u.test(decoded)
  ) {
    return { strength: "strong", chars };
  }

  return { strength: "none", chars: 0 };
}

function scoreCandidateToken(token, totals) {
  const direct = classifySingleCandidateToken(token);
  if (direct.strength !== "none") {
    if (direct.strength === "strong") {
      totals.strongLegacyChars += direct.chars;
      totals.strongLegacyTokens += 1;
    } else {
      totals.weakLegacyChars += direct.chars;
    }
    return;
  }

  // Handle hyphen-joined FM compounds (e.g. u:qrd-uOQrd) without letting
  // kebab-case Latin words or numeric ranges trigger Legacy evidence.
  if (token.includes("-") && !PURE_NUMERIC_OR_DATE_RE.test(token)) {
    const subparts = token.split("-").filter(Boolean);
    if (subparts.length > 1) {
      for (const subpart of subparts) {
        const sub = classifySingleCandidateToken(subpart);
        if (sub.strength === "strong") {
          totals.strongLegacyChars += sub.chars;
          totals.strongLegacyTokens += 1;
        } else if (sub.strength === "weak") {
          totals.weakLegacyChars += sub.chars;
        }
      }
    }
  }
}

function scoreFontlessText(text, totals, { strongOnly = false } = {}) {
  for (const chunk of splitLegacyWrappers(text)) {
    if (chunk.kind === "wrapped-latin") continue;
    const localTotals = strongOnly
      ? { strongLegacyChars: 0, strongLegacyTokens: 0, weakLegacyChars: 0 }
      : totals;
    for (const part of splitScriptBoundaryParts(chunk.text)) {
      if (part.kind === "sinhala") {
        if (SINHALA_BASE_LETTER_RE.test(part.text)) {
          totals.unicodeChars += countSinhalaChars(part.text);
        }
        continue;
      }
      if (part.kind !== "candidate") continue;
      scoreCandidateToken(part.text, localTotals);
    }
    if (strongOnly && localTotals.strongLegacyChars > 0) {
      totals.strongLegacyChars += localTotals.strongLegacyChars;
      totals.strongLegacyTokens += localTotals.strongLegacyTokens;
      totals.weakLegacyChars += localTotals.weakLegacyChars;
    }
  }
}

function scoreExplicitLegacyText(text, totals) {
  for (const part of splitScriptBoundaryParts(text)) {
    if (part.kind === "sinhala") {
      if (SINHALA_BASE_LETTER_RE.test(part.text)) {
        totals.unicodeChars += countSinhalaChars(part.text);
      }
      continue;
    }
    if (part.kind !== "candidate") continue;
    const token = part.text;
    if (
      PURE_NUMERIC_OR_DATE_RE.test(token) ||
      URL_OR_EMAIL_RE.test(token) ||
      EXPLICIT_LEGACY_IGNORED_PUNCT_RE.test(token)
    ) {
      continue;
    }
    const decoded = fmToUnicode(token);
    if (!SINHALA_BASE_LETTER_RE.test(decoded)) continue;

    // Guard against an accidental FMAbhaya template applied to English prose.
    const info = inspectLegacyCandidate(token);
    if (
      NORMAL_CASED_ASCII_RE.test(info.core) &&
      info.core.length >= 3 &&
      hasEnglishWordForm(info.core) &&
      !info.decodedClass &&
      !info.wellFormed
    ) {
      continue;
    }

    const chars = countSinhalaChars(decoded);
    totals.explicitLegacyFontChars += chars;
    totals.strongLegacyChars += chars;
    totals.strongLegacyTokens += 1;
  }
}

function finalizeTotals(totals) {
  const unicodeCount = totals.unicodeChars;
  const legacyCount =
    totals.strongLegacyChars > 0
      ? totals.strongLegacyChars + totals.weakLegacyChars
      : 0;
  const explicitLegacyFontCount = totals.explicitLegacyFontChars;

  if (!unicodeCount && !legacyCount) {
    return {
      encoding: null,
      dominant: null,
      isMixed: false,
      ambiguous: false,
      unicodeCount: 0,
      legacyCount: 0,
      explicitLegacyFontCount,
    };
  }
  if (unicodeCount && !legacyCount) {
    return {
      encoding: "unicode",
      dominant: "unicode",
      isMixed: false,
      ambiguous: false,
      unicodeCount,
      legacyCount: 0,
      explicitLegacyFontCount,
    };
  }
  if (legacyCount && !unicodeCount) {
    return {
      encoding: "legacy",
      dominant: "legacy",
      isMixed: false,
      ambiguous: false,
      unicodeCount: 0,
      legacyCount,
      explicitLegacyFontCount,
    };
  }

  const total = unicodeCount + legacyCount;
  const dominant =
    legacyCount > unicodeCount
      ? "legacy"
      : unicodeCount > legacyCount
        ? "unicode"
        : null;
  const dominantShare = Math.max(unicodeCount, legacyCount) / total;
  const ambiguous = dominantShare < DOMINANCE_THRESHOLD;

  return {
    encoding: ambiguous ? null : dominant,
    dominant,
    isMixed: true,
    ambiguous,
    unicodeCount,
    legacyCount,
    explicitLegacyFontCount,
  };
}

function createTotals() {
  return {
    unicodeChars: 0,
    strongLegacyChars: 0,
    strongLegacyTokens: 0,
    weakLegacyChars: 0,
    explicitLegacyFontChars: 0,
  };
}

function scoreParagraphGroup(paragraphs) {
  const totals = createTotals();
  const hasExplicitLegacyRun = paragraphs.some(({ runs }) =>
    runs.some(
      ({ text, sourceFont, eastAsiaHint }) =>
        Boolean(text) &&
        isLegacySinhalaFont(sourceFont) &&
        !isEastAsiaOnlyRun(text, eastAsiaHint),
    ),
  );

  for (const { runs } of paragraphs) {
    for (let start = 0; start < runs.length; ) {
      const current = runs[start];
      if (!current.text || ARTWORK_FONT_RE.test(current.sourceFont || "")) {
        start += 1;
        continue;
      }
      const explicitLegacy =
        isLegacySinhalaFont(current.sourceFont) &&
        !isEastAsiaOnlyRun(current.text, current.eastAsiaHint);
      let end = start + 1;
      let combined = current.text;
      // Merge consecutive runs sharing the same encoding class so syllables
      // split across bold/color runs (e.g. FMAbhaya + FMAbabld) stay intact.
      while (end < runs.length) {
        const next = runs[end];
        if (!next.text || ARTWORK_FONT_RE.test(next.sourceFont || "")) break;
        const nextExplicitLegacy =
          isLegacySinhalaFont(next.sourceFont) &&
          !isEastAsiaOnlyRun(next.text, next.eastAsiaHint);
        const sameGroup = explicitLegacy
          ? nextExplicitLegacy
          : !nextExplicitLegacy &&
            (next.sourceFont || "") === (current.sourceFont || "");
        if (!sameGroup) break;
        combined += next.text;
        end += 1;
      }

      if (explicitLegacy) {
        const normalized = /^Bu_?Nisansala$/iu.test(
          (current.sourceFont || "").replace(/\s/gu, ""),
        )
          ? combined.replace(/”/gu, '"')
          : combined;
        scoreExplicitLegacyText(normalized, totals);
      } else if (isEastAsiaOnlyRun(combined, current.eastAsiaHint)) {
        if (SINHALA_TEXT_RE.test(combined)) {
          totals.unicodeChars += countSinhalaChars(combined);
        }
      } else {
        scoreFontlessText(combined, totals, {
          strongOnly: hasExplicitLegacyRun && Boolean(current.sourceFont),
        });
      }
      start = end;
    }
  }
  return finalizeTotals(totals);
}

export function analyzeSinhalaTextEncoding(input = "") {
  const totals = createTotals();
  scoreFontlessText(String(input ?? ""), totals);
  return finalizeTotals(totals);
}

export function analyzeSinhalaDocumentEncoding(input) {
  if (typeof input === "string") return analyzeSinhalaTextEncoding(input);
  if (!Array.isArray(input) || !input.length) return finalizeTotals(createTotals());

  const bodyParagraphs = input.filter((paragraph) => paragraph.isBody !== false);
  if (bodyParagraphs.length) {
    const bodyResult = scoreParagraphGroup(bodyParagraphs);
    if (bodyResult.unicodeCount > 0 || bodyResult.legacyCount > 0) {
      return bodyResult;
    }
  }
  return scoreParagraphGroup(input);
}

export function detectSinhalaEncoding(input = "") {
  return analyzeSinhalaTextEncoding(input).encoding;
}
