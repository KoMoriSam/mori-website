import { hasEnglishWordForm, hasSinhalaLexeme } from "./lexicon.js";

export const SINHALA_BLOCK_RE = /[\u0d80-\u0dff]/u;
export const SINHALA_BASE_LETTER_RE = /[\u0d85-\u0dc6]/u;
export const SINHALA_INDEPENDENT_VOWEL_RE = /[\u0d85-\u0d96]/u;
export const SINHALA_CONSONANT_RE = /[\u0d9a-\u0dc6]/u;
export const SINHALA_DEPENDENT_VOWEL_RE = /[\u0dcf-\u0ddf\u0df2-\u0df3]/u;
export const SINHALA_MODIFIER_RE = /[\u0d82\u0d83]/u;
export const SINHALA_LEXEME_RE = /[\u0d80-\u0dff\u200c\u200d]+/gu;

export const URL_OR_EMAIL_RE =
  /^(?:https?:\/\/|ftp:\/\/|mailto:|www\.|[^\s@]+@[^\s@]+\.[^\s@]+$)/iu;
export const PURE_NUMERIC_OR_DATE_RE =
  /^[\p{P}\p{S}]*\d+(?:[.,:/_-]\d+)*[\p{P}\p{S}%]*$/u;

const PURE_ASCII_NUMERIC_OR_MATH_RE =
  /^(?:\[\d+\]|[+-]?\d+(?:[.,:/_+=-]\d+)*[%.,;:!?]*|\(\d+(?:[.,:/_+=-]\d+)*%?\))$/u;
const VERSION_TAG_RE = /^v\d+(?:\.\d+)*(?:-[0-9a-z.-]+)?$/iu;
const LEADING_LATIN_ALNUM_RE =
  /^[A-Za-z][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*$/u;
const DIMENSION_RE = /^\d+(?:x\d+)+$/iu;
const ASCII_DECIMAL_OR_PERCENT_RE = /^\d+(?:\.\d+%?|%)/u;
const LEADING_DIGITS_LATIN_SUFFIX_RE =
  /^(\d+(?:[.,]\d+)?)([A-Za-z]+)[.,;:!?]*$/u;
const ASCII_ASSIGNMENT_RE =
  /^([A-Za-z_][A-Za-z0-9_-]*)=([A-Za-z0-9_.-]+)$/u;
const SLASH_JOINED_LATIN_RE =
  /^([A-Za-z]+(?:-[A-Za-z]+)*)(?:\/([A-Za-z]+(?:-[A-Za-z]+)*))+$/u;
const DOTTED_TECH_TOKEN_RE =
  /^([A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*)\.([A-Za-z]{2,5})$/u;
const DOTTED_CIRCLE = "\u25cc";

const LATIN_NUMERIC_UNITS = new Set([
  "km",
  "kg",
  "cm",
  "mm",
  "um",
  "nm",
  "mg",
  "ml",
  "dl",
  "cl",
  "kb",
  "mb",
  "gb",
  "tb",
  "pb",
  "kib",
  "mib",
  "gib",
  "tib",
  "bps",
  "kbps",
  "mbps",
  "gbps",
  "tbps",
  "px",
  "em",
  "rem",
  "vh",
  "vw",
  "pt",
  "pc",
  "dpi",
  "ppi",
  "hz",
  "khz",
  "mhz",
  "ghz",
  "fps",
  "ms",
  "ns",
  "us",
  "sec",
  "min",
  "hr",
  "hrs",
  "am",
  "pm",
  "st",
  "nd",
  "rd",
  "th",
  "kw",
  "mw",
  "gw",
  "wh",
  "kwh",
  "mwh",
  "gwh",
  "ma",
  "mv",
  "kv",
  "db",
  "dbm",
  "pa",
  "kpa",
  "mpa",
  "gpa",
  "ev",
  "kev",
  "mev",
  "gev",
  "tev",
  "mol",
  "mmol",
  "umol",
  "rpm",
  "psi",
  "kcal",
  "oz",
  "lb",
  "lbs",
  "ft",
  "yd",
  "mi",
  "mph",
  "kph",
]);

const UPPERCASE_TECH_NUMERIC_SUFFIX_RE = /^[KMGTPBDVWAFHX]$/u;

// File extensions & TLDs unlikely to end a legitimate FM Sinhala word after `.` (ග).
const STRONG_TECH_EXTENSIONS = new Set([
  "js",
  "ts",
  "mjs",
  "cjs",
  "jsx",
  "tsx",
  "vue",
  "css",
  "scss",
  "sass",
  "less",
  "html",
  "htm",
  "json",
  "jsonc",
  "md",
  "mdx",
  "txt",
  "csv",
  "tsv",
  "py",
  "rs",
  "rb",
  "php",
  "java",
  "kt",
  "swift",
  "cc",
  "cpp",
  "hpp",
  "sh",
  "bash",
  "zsh",
  "sql",
  "yml",
  "yaml",
  "toml",
  "ini",
  "env",
  "xml",
  "svg",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
  "gif",
  "ico",
  "bmp",
  "woff",
  "ttf",
  "otf",
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "zip",
  "gz",
  "tar",
  "wasm",
  "com",
  "org",
  "net",
  "edu",
  "gov",
  "dev",
  "app",
  "lk",
  "cn",
  "uk",
  "de",
  "fr",
  "jp",
  "ai",
  "xyz",
  "info",
  "biz",
]);

const SHORT_AMBIGUOUS_TLDS = new Set(["io", "co", "me", "go", "tv", "gg"]);

const COMPOUND_DOTTED_CIRCLE_SIGNS = new Map([
  ["fa", "ේ"],
  ["fd", "ො"],
  ["fda", "ෝ"],
  ["f!", "ෞ"],
  ["ff", "ෛ"],
]);

const PURE_SINHALA_MARKS_OR_REDUCED_RE =
  /^(?:[\u0d82\u0d83\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]|්‍ය|්‍ර|ර්‍)+$/u;
const HAS_SINHALA_VOCALIC_SYLLABLE_RE =
  /[\u0d85-\u0d96\u0dcf-\u0ddf\u0df2-\u0df3]|[\u0d9a-\u0dc6](?!්)/u;
const BARE_ASPIRATED_HALANT_CLUSTER_RE =
  /[ඛඝඡඣඨඪථධඵභ]්[\u0d9a-\u0dc6]/u;

export function splitLatinCamelParts(word) {
  return word
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .split(" ");
}

export function countSinhalaConsonants(input) {
  let count = 0;
  for (const character of Array.from(input)) {
    if (SINHALA_CONSONANT_RE.test(character)) count += 1;
  }
  return count;
}

export function hasSinhalaVocalicSyllable(input) {
  return HAS_SINHALA_VOCALIC_SYLLABLE_RE.test(input);
}

export function hasBareAspiratedHalantCluster(input) {
  return BARE_ASPIRATED_HALANT_CLUSTER_RE.test(input);
}

export function hasInvalidReducedFormVirama(
  input,
  { allowTrailing = false } = {},
) {
  return allowTrailing
    ? /(?:්‍ය|්‍ර)්(?!\u200d)(?=.)/u.test(input)
    : /(?:්‍ය|්‍ර)්(?!\u200d)/u.test(input);
}

export function isUrlOrEmailToken(token) {
  return URL_OR_EMAIL_RE.test(token);
}

export function isSnakeCaseToken(token) {
  if (!token.includes("_")) return false;
  // Repaya (`_`) can never lead a word or appear consecutively.
  if (token.startsWith("_") || token.includes("__")) return true;
  const parts = token.split("_");
  if (parts.length < 2 || !parts.every(Boolean)) return false;
  if (parts.every((part) => part.length >= 2 && hasEnglishWordForm(part))) {
    return true;
  }
  if (
    parts.some((part) => /\d/u.test(part)) &&
    parts.every((part) => /^[A-Za-z0-9]+$/u.test(part))
  ) {
    return true;
  }
  return parts.every((part) => /^[A-Z0-9]+$/u.test(part));
}

function isLatinNumericSuffix(suffix) {
  if (!suffix) return false;
  if (UPPERCASE_TECH_NUMERIC_SUFFIX_RE.test(suffix)) return true;
  return LATIN_NUMERIC_UNITS.has(suffix.toLocaleLowerCase("en"));
}

export function isNonSinhalaNumericOrCodeToken(token) {
  if (!/\d/u.test(token)) return false;
  if (PURE_ASCII_NUMERIC_OR_MATH_RE.test(token)) return true;
  if (VERSION_TAG_RE.test(token)) return true;
  if (LEADING_LATIN_ALNUM_RE.test(token)) return true;
  if (DIMENSION_RE.test(token)) return true;
  // Standard ASCII decimal (`3.14`) or ASCII percent (`100%`, `2.7%`) are not
  // FM numerals (which use `'` for decimal point and `]` for percent).
  if (ASCII_DECIMAL_OR_PERCENT_RE.test(token)) return true;
  const unitMatch = LEADING_DIGITS_LATIN_SUFFIX_RE.exec(token);
  if (unitMatch && isLatinNumericSuffix(unitMatch[2])) return true;
  return false;
}

export function isAsciiAssignmentToken(token) {
  const match = ASCII_ASSIGNMENT_RE.exec(token);
  if (!match) return false;
  const [, left, right] = match;
  if (left.length < 2) return false;
  const leftIsWord =
    hasEnglishWordForm(left) ||
    isSnakeCaseToken(left) ||
    /^[A-Z0-9_]{2,}$/u.test(left);
  const rightIsValue =
    /^\d/u.test(right) ||
    hasEnglishWordForm(right) ||
    /^[A-Z0-9_]{2,}$/u.test(right);
  return leftIsWord && rightIsValue;
}

export function isSlashJoinedLatinToken(token) {
  if (!token.includes("/") || token.startsWith("/") || token.endsWith("/")) {
    return false;
  }
  if (!SLASH_JOINED_LATIN_RE.test(token)) return false;
  const parts = token.split("/");
  return parts.every(
    (part) =>
      hasEnglishWordForm(part) ||
      /^[A-Z]{2,}$/u.test(part) ||
      (part.includes("-") &&
        part.split("-").every((sub) => hasEnglishWordForm(sub))),
  );
}

export function isDottedTechOrDomainToken(token, decoded = "") {
  const match = DOTTED_TECH_TOKEN_RE.exec(token);
  if (!match) return false;
  if (decoded && hasSinhalaLexeme(decoded)) return false;
  const [, stem, extRaw] = match;
  const ext = extRaw.toLocaleLowerCase("en");
  if (STRONG_TECH_EXTENSIONS.has(ext)) {
    return true;
  }
  if (SHORT_AMBIGUOUS_TLDS.has(ext)) {
    const stemParts = stem.split(".");
    return stemParts.some(
      (part) => hasEnglishWordForm(part) || /^[A-Z][a-z]+$/u.test(part),
    );
  }
  return false;
}

// Explicit typographic notation for standalone dependent signs / reduced forms
// using Unicode Dotted Circle `◌` (U+25CC), e.g. `◌d` -> `◌ා`, `◌fda` -> `◌ෝ`.
export function decodeDottedCircleFmSign(token, decodeFm) {
  if (!token.startsWith(DOTTED_CIRCLE) || token.length < 2) return null;
  const rest = token.slice(1);
  const compound = COMPOUND_DOTTED_CIRCLE_SIGNS.get(rest);
  if (compound) return DOTTED_CIRCLE + compound;
  const decoded = decodeFm(rest);
  if (
    decoded &&
    decoded !== rest &&
    PURE_SINHALA_MARKS_OR_REDUCED_RE.test(decoded)
  ) {
    return DOTTED_CIRCLE + decoded;
  }
  return null;
}

export function isStrictSinhalaWord(
  input,
  { allowMedialIndependentVowel = false } = {},
) {
  let state = "start";
  for (const character of Array.from(input)) {
    if (SINHALA_INDEPENDENT_VOWEL_RE.test(character)) {
      if (state !== "start") {
        if (
          !allowMedialIndependentVowel ||
          state === "independent-vowel" ||
          state === "halant" ||
          state === "joiner"
        ) {
          return false;
        }
      }
      state = "independent-vowel";
    } else if (SINHALA_CONSONANT_RE.test(character)) {
      state = "consonant";
    } else if (SINHALA_DEPENDENT_VOWEL_RE.test(character)) {
      if (state !== "consonant") return false;
      state = "vowel-sign";
    } else if (character === "්") {
      if (state !== "consonant") return false;
      state = "halant";
    } else if (character === "\u200c" || character === "\u200d") {
      if (state !== "halant") return false;
      state = "joiner";
    } else if (SINHALA_MODIFIER_RE.test(character)) {
      if (
        state !== "consonant" &&
        state !== "vowel-sign" &&
        state !== "independent-vowel"
      ) {
        return false;
      }
      state = "modifier";
    } else {
      return false;
    }
  }
  return state !== "start" && state !== "joiner";
}

function countBaseLetters(input) {
  let count = 0;
  for (const character of Array.from(input)) {
    if (SINHALA_BASE_LETTER_RE.test(character)) count += 1;
  }
  return count;
}

function isValidSinhalaCompound(
  lexeme,
  { hasFmOnlyMarker = false, classifyLexeme = null } = {},
) {
  if (isStrictSinhalaWord(lexeme)) return true;
  // Consecutive independent vowels (e.g. `එඑ`, `ඇඉ`, `අඑ` from `http`/`webp`/`jwt`)
  // do not form valid Sinhala compounds.
  if (/[\u0d85-\u0d96]{2}/u.test(lexeme)) return false;

  // Split right before each non-initial independent vowel to validate compounds
  // such as `අත්අඩංගුවට`, `එක්එක්`, `අන්අයෙක්`, `මහඇමති`, `මල්උයන`.
  const parts = lexeme.split(/(?<=.)(?=[\u0d85-\u0d96])/u);
  if (parts.length < 2) return false;
  if (!parts.every((part) => isStrictSinhalaWord(part))) return false;
  if (hasSinhalaLexeme(lexeme)) return true;
  if (hasFmOnlyMarker) return true;
  if (!parts.every((part) => countBaseLetters(part) >= 2)) return false;
  if (classifyLexeme) {
    return parts.every((part) => {
      const cls = classifyLexeme(part);
      return cls === "exact" || cls === "inflected";
    });
  }
  return parts.every((part) => hasSinhalaLexeme(part));
}

// Validate a decoded FM core using both FM-level decoding invariants and
// Sinhala orthographic rules (while honoring deliberately derived stacked clusters).
export function isOrthographicallyValidFmCore(
  trace,
  { hasFmOnlyMarker = false, classifyLexeme = null } = {},
) {
  if (
    !trace.decoded ||
    trace.hasUnattachedPrebase ||
    trace.hasUnattachedOpenConjunct ||
    trace.hasUnattachedRepaya ||
    trace.hasUnconsumedBraid ||
    trace.hasUnmappedAscii
  ) {
    return false;
  }

  // Must contain at least one Sinhala base letter (consonant or independent vowel).
  if (!SINHALA_BASE_LETTER_RE.test(trace.decoded)) {
    return false;
  }

  // When a token contains deliberately stacked FM vowel clusters (e.g. `f.=da`,
  // `f;=a`, `f;a=`, `f.a=da`, `ff.+`, `fÄd`), collapse each validated atomic
  // cluster's stacked sign tail to a single vowel sign for state-machine checks.
  const normalized = trace.normalizedForOrthography;
  if (isStrictSinhalaWord(normalized)) return true;
  return isValidSinhalaCompound(normalized, {
    hasFmOnlyMarker,
    classifyLexeme,
  });
}
