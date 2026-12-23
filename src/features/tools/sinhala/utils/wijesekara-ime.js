import { fmToUnicode } from "./converter.js";
import {
  DOTTED_CIRCLE,
  SINHALA_CONSONANT_RE,
  SINHALA_DEPENDENT_SIGN_RE,
  SINHALA_MODIFIER_RE,
  SINHALA_RAKAR,
  SINHALA_REPAYA,
  SINHALA_VIRAMA,
  SINHALA_YANSAYA,
  ZERO_WIDTH_JOINER,
  ZERO_WIDTH_NON_JOINER,
  applyLocalEdit,
  encodeSyllable,
  extractTrailingFmCluster,
  extractTrailingPrebaseFm,
  extractTrailingUnicodeCluster,
  formatTargetSinhalaText,
  isWijesekaraRawWordNonSinhala,
  makeEdit,
  resolveSmartQuote,
  splitWrappedToken,
  stripLastLogicalInputStep,
} from "./ime-shared.js";
import { isStrictSinhalaWord } from "./legacy-orthography.js";
import { hasEnglishWordForm } from "./lexicon.js";
import {
  searchSinhalaUnicodeFuzzyMatches,
  searchSinhalaUnicodeFuzzyPrefixes,
} from "./sinhala-fuzzy.js";
import { countSinhalaBaseLetters } from "./sinhala-morphology.js";
import { extractPrecedingSinhalaContext } from "./sinhala-next-word.js";
import {
  predictContextualPrefixWords,
  predictSinhalaWords,
  predictSinhalaWordsFromPrefixes,
} from "./sinhala-predictions.js";
import {
  MOBILE_CHAR_TO_KEY_SPEC,
  WIJESEKARA_KEYMAP,
} from "./wijesekara-keymap.js";

const MAX_WIJESEKARA_CANDIDATES = 5;

const INDEPENDENT_VOWEL_COMBINATIONS = new Map([
  ["අා", "ආ"],
  ["අැ", "ඇ"],
  ["අෑ", "ඈ"],
  ["උෟ", "ඌ"],
  ["ඍෘ", "ඎ"],
  ["එ්", "ඒ"],
  ["ඔ්", "ඕ"],
  ["ඔෟ", "ඖ"],
  ["ඏෟ", "ඐ"],
]);

const COMPOUND_VOWEL_SIGN_COMBINATIONS = new Map([
  ["ේ", "ේ"],
  ["ො", "ො"],
  ["ෝ", "ෝ"],
  ["ෞ", "ෞ"],
  ["ෘෘ", "ෲ"],
]);

export function createWijesekaraState() {
  return {
    pendingJoin: null,
    pendingRepaya: null,
    pendingAltGr: false,
    composition: null,
  };
}

export function resetWijesekaraState(state) {
  const hadComposition = Boolean(state.composition);
  state.pendingJoin = null;
  state.pendingRepaya = null;
  state.pendingAltGr = false;
  state.composition = null;
  return hadComposition;
}

export function getWijesekaraCompositionView(state, textLength = Infinity) {
  const comp = state.composition;
  if (!comp || !comp.composedText) return null;
  if (comp.anchor < 0 || comp.anchor > textLength) return null;
  const hasPendingDeadKey = Boolean(
    state.pendingJoin ||
      state.pendingRepaya ||
      state.pendingAltGr ||
      comp.pendingPrebase,
  );
  const active =
    !hasPendingDeadKey && comp.candidates?.[comp.activeIndex]
      ? comp.candidates[comp.activeIndex]
      : null;
  const preview =
    active && (comp.userSelected || active.kind === "sinhala") ? active : null;
  return {
    anchor: comp.anchor,
    rawText: comp.rawText,
    composedText: preview ? preview.value : comp.composedText,
    isLatin: preview ? preview.kind === "latin" : false,
    explicitSinhala: comp.explicitSinhala,
  };
}

export function describeWijesekaraPending(state, caret = null) {
  if (state.pendingAltGr) {
    return { kind: "altgr", label: "AltGr" };
  }
  if (
    state.pendingRepaya &&
    (caret === null || state.pendingRepaya.caret === caret)
  ) {
    return { kind: "repaya", label: "ර්‍" };
  }
  if (
    state.pendingJoin &&
    (caret === null || state.pendingJoin.caret === caret)
  ) {
    return { kind: "join", label: "්+ZWJ" };
  }
  if (state.composition?.pendingPrebase) {
    return {
      kind: "prebase",
      label: state.composition.pendingPrebase === 2 ? "ෛ" : "ෙ",
    };
  }
  return null;
}

function syncPendingCaret(state, caret) {
  if (state.pendingJoin && state.pendingJoin.caret !== caret) {
    state.pendingJoin = null;
  }
  if (state.pendingRepaya && state.pendingRepaya.caret !== caret) {
    state.pendingRepaya = null;
  }
}

function resolveKeyLayer(entry, { shiftKey, altGrKey }) {
  if (altGrKey) {
    if (shiftKey && entry.shiftAltGr) return entry.shiftAltGr;
    if (entry.altGr) return entry.altGr;
    return null;
  }
  return shiftKey ? entry.shift : entry.normal;
}

export function resolveWijesekaraKey(eventInfo, state, target = "legacy") {
  const { code, shiftKey = false, altGrKey = false } = eventInfo;

  if (code === "Escape") {
    if (
      state.pendingAltGr ||
      state.pendingJoin ||
      state.pendingRepaya ||
      state.composition
    ) {
      return { type: "cancel-pending" };
    }
    return { type: "passthrough" };
  }

  if (state.pendingAltGr) {
    if (code === "Backslash" && shiftKey && !altGrKey) {
      return {
        type: "literal",
        fm: "|",
        unicode: "|",
        rawText: "|",
        clearAltGr: true,
      };
    }
    if (code === "Space") {
      return {
        type: "literal",
        fm: "|",
        unicode: "|",
        rawText: "|",
        clearAltGr: true,
      };
    }
    const entry = WIJESEKARA_KEYMAP[code];
    if (entry) {
      const altAction = shiftKey
        ? entry.shiftAltGr ?? entry.altGr
        : entry.altGr;
      if (altAction) {
        if (altAction.unicodeOnly && target !== "unicode") {
          return { type: "noop", clearAltGr: true };
        }
        return {
          ...altAction,
          clearAltGr: true,
          explicitSinhala: true,
          rawText: "",
        };
      }
      return {
        ...(shiftKey ? entry.shift : entry.normal),
        clearAltGr: true,
      };
    }
    return { type: "passthrough", clearAltGr: true };
  }

  const entry = WIJESEKARA_KEYMAP[code];
  if (!entry) return { type: "passthrough" };

  const action = resolveKeyLayer(entry, { shiftKey, altGrKey });
  if (!action) return { type: "passthrough" };
  if (action.unicodeOnly && target !== "unicode") {
    return { type: "noop" };
  }
  return altGrKey ? { ...action, explicitSinhala: true, rawText: "" } : action;
}

export function resolveMobileCharToKeyEvent(char) {
  const spec = MOBILE_CHAR_TO_KEY_SPEC.get(char);
  if (!spec) return null;
  return {
    code: spec.code,
    shiftKey: spec.shiftKey,
    altGrKey: false,
  };
}

function splitTrailingPrebaseSign(unicode) {
  if (unicode.endsWith("ෛ")) {
    return { base: unicode.slice(0, -1), prebaseSign: "ෛ" };
  }
  if (unicode.endsWith("ෙ")) {
    return { base: unicode.slice(0, -1), prebaseSign: "ෙ" };
  }
  return { base: unicode, prebaseSign: "" };
}

function endsWithConsonant(unicode) {
  const last = Array.from(unicode).at(-1);
  return Boolean(last && SINHALA_CONSONANT_RE.test(last));
}

function endsWithVirama(unicode) {
  return unicode.endsWith(SINHALA_VIRAMA);
}

function formatSyllable(unicode, target) {
  return target === "unicode" ? unicode : encodeSyllable(unicode);
}

function extractTrailingCluster(before, target, comp = null) {
  if (target === "unicode") {
    if (comp?.pendingPrebase) {
      return {
        text: before.slice(before.length - comp.pendingPrebaseLength),
        start: before.length - comp.pendingPrebaseLength,
        unicode: comp.pendingPrebase === 2 ? "ෛ" : "ෙ",
        isBarePrebase: true,
      };
    }
    return extractTrailingUnicodeCluster(before);
  }
  return extractTrailingFmCluster(before);
}

function extractPendingPrebase(before, target, comp) {
  if (target === "unicode") {
    if (!comp?.pendingPrebase) return null;
    return {
      count: comp.pendingPrebase,
      start: before.length - comp.pendingPrebaseLength,
      unicode: comp.pendingPrebase === 2 ? "ෛ" : "ෙ",
    };
  }
  const fmPrebase = extractTrailingPrebaseFm(before);
  if (!fmPrebase) return null;
  return {
    count: fmPrebase.fm.length,
    start: fmPrebase.start,
    unicode: fmPrebase.unicode,
  };
}

function resolveLiteralText(action, target) {
  return target === "unicode"
    ? action.unicode ?? action.fm
    : action.fm ?? action.unicode;
}

function clearUnicodePendingPrebase(comp) {
  if (!comp) return;
  comp.pendingPrebase = 0;
  comp.pendingPrebaseLength = 0;
}

function handleConsonantOrSyllable(
  text,
  selection,
  unicode,
  isSyllable,
  state,
  target,
  comp,
) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  const before = text.slice(0, start);

  // 1. Active ZWJ join pending (C1 + \ + C2 or C1 + a + \ + C2)
  if (!hasSelection && state.pendingJoin && !isSyllable) {
    const cluster = extractTrailingCluster(before, target, comp);
    state.pendingJoin = null;
    if (cluster && !cluster.isBarePrebase) {
      const { base, prebaseSign } = splitTrailingPrebaseSign(cluster.unicode);
      const stem = endsWithVirama(base) ? base.slice(0, -1) : base;
      if (endsWithConsonant(stem)) {
        const joinedUnicode = `${stem}${SINHALA_VIRAMA}${ZERO_WIDTH_JOINER}${unicode}${prebaseSign}`;
        return makeEdit(
          cluster.start,
          end,
          formatSyllable(joinedUnicode, target),
        );
      }
    }
  }
  state.pendingJoin = null;

  // 2. Active Repaya pending (~ + C, or ~ + f + C / f + ~ + C)
  if (!hasSelection && state.pendingRepaya) {
    const prebase = extractPendingPrebase(before, target, comp);
    const replaceStart = prebase ? prebase.start : start;
    const prebaseSign = prebase ? prebase.unicode : "";
    if (prebase) clearUnicodePendingPrebase(comp);
    state.pendingRepaya = null;
    const combined = `${SINHALA_REPAYA}${unicode}${prebaseSign}`;
    return makeEdit(replaceStart, end, formatSyllable(combined, target));
  }
  state.pendingRepaya = null;

  // 3. Bare prebase Kombuwa before consonant (f + l -> fl / කෙ, ff + l -> ffl / කෛ)
  if (!hasSelection) {
    const prebase = extractPendingPrebase(before, target, comp);
    if (prebase) {
      clearUnicodePendingPrebase(comp);
      const combined = `${unicode}${prebase.unicode}`;
      return makeEdit(prebase.start, end, formatSyllable(combined, target));
    }
  }

  // 4. Plain insertion
  return makeEdit(start, end, formatSyllable(unicode, target));
}

function handleIndependentVowel(text, selection, unicode, state, target, comp) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;

  // f + එ -> ඓ (ft)
  if (!hasSelection && unicode === "එ") {
    const prebase = extractPendingPrebase(text.slice(0, start), target, comp);
    if (prebase && prebase.count === 1) {
      clearUnicodePendingPrebase(comp);
      return makeEdit(prebase.start, end, formatSyllable("ඓ", target));
    }
  }

  clearUnicodePendingPrebase(comp);
  return makeEdit(start, end, formatSyllable(unicode, target));
}

function handleDependentSign(
  text,
  selection,
  signUnicode,
  state,
  target,
  comp,
) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;

  if (hasSelection) {
    return makeEdit(start, end, formatSyllable(signUnicode, target));
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingCluster(before, target, comp);
  if (!cluster || cluster.isBarePrebase) {
    clearUnicodePendingPrebase(comp);
    return makeEdit(start, end, formatSyllable(signUnicode, target));
  }

  // Anusvara (ං) and Visarga (ඃ) can follow any vowel/syllable directly.
  if (SINHALA_MODIFIER_RE.test(signUnicode)) {
    return makeEdit(start, end, formatSyllable(signUnicode, target));
  }

  // Independent vowel composition (e.g. අ+ා=ආ, ඔ+්=ඕ -> ´, එ+්=ඒ -> ta).
  const independentComposed = INDEPENDENT_VOWEL_COMBINATIONS.get(
    cluster.unicode + signUnicode,
  );
  if (independentComposed) {
    return makeEdit(
      cluster.start,
      end,
      formatSyllable(independentComposed, target),
    );
  }

  // Compound dependent vowel signs (e.g. ෙ+්=ේ, ෙ+ා=ො, ො+්=ෝ, ෙ+ෟ=ෞ, ෘ+ෘ=ෲ).
  const lastChar = Array.from(cluster.unicode).at(-1);
  if (lastChar) {
    const compoundSign = COMPOUND_VOWEL_SIGN_COMBINATIONS.get(
      lastChar + signUnicode,
    );
    if (compoundSign) {
      const nextUnicode =
        cluster.unicode.slice(0, -lastChar.length) + compoundSign;
      return makeEdit(cluster.start, end, formatSyllable(nextUnicode, target));
    }
  }

  // Standard dependent sign / virama attached to consonant cluster.
  if (endsWithConsonant(cluster.unicode)) {
    const nextUnicode = cluster.unicode + signUnicode;
    return makeEdit(cluster.start, end, formatSyllable(nextUnicode, target));
  }

  return makeEdit(start, end, formatSyllable(signUnicode, target));
}

function handleReduced(text, selection, kind, state, target, comp) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;
  const reducedSuffix = kind === "yansaya" ? SINHALA_YANSAYA : SINHALA_RAKAR;
  const fallback =
    target === "unicode"
      ? reducedSuffix
      : kind === "yansaya"
        ? "H"
        : "%";

  if (hasSelection) {
    return makeEdit(start, end, fallback);
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingCluster(before, target, comp);
  if (!cluster || cluster.isBarePrebase) {
    clearUnicodePendingPrebase(comp);
    return makeEdit(start, end, fallback);
  }

  const { base, prebaseSign } = splitTrailingPrebaseSign(cluster.unicode);
  if (endsWithConsonant(base)) {
    if (
      kind === "rakaransaya" &&
      (base.endsWith("ර") || base.endsWith("ය"))
    ) {
      return makeEdit(start, end, fallback);
    }
    const nextUnicode = `${base}${reducedSuffix}${prebaseSign}`;
    return makeEdit(cluster.start, end, formatSyllable(nextUnicode, target));
  }

  // Allow rakar typed right after a dependent sign (e.g. ටි + ` -> ට්‍රි).
  if (kind === "rakaransaya") {
    const chars = Array.from(cluster.unicode);
    const tail = chars.at(-1);
    const stem = chars.slice(0, -1).join("");
    if (
      tail &&
      SINHALA_DEPENDENT_SIGN_RE.test(tail) &&
      endsWithConsonant(stem) &&
      !stem.endsWith("ර") &&
      !stem.endsWith("ය")
    ) {
      const nextUnicode = `${stem}${SINHALA_RAKAR}${tail}`;
      return makeEdit(cluster.start, end, formatSyllable(nextUnicode, target));
    }
  }

  return makeEdit(start, end, fallback);
}

function handleJoin(text, selection, mode, state, target, comp) {
  const { start, end } = selection;
  state.pendingRepaya = null;

  if (start !== end) {
    state.pendingJoin = null;
    return null;
  }

  if (mode === "zwnj") {
    state.pendingJoin = null;
    if (target !== "unicode") return null;
    const cluster = extractTrailingCluster(text.slice(0, start), target, comp);
    if (cluster && !cluster.isBarePrebase && endsWithVirama(cluster.unicode)) {
      return makeEdit(start, end, ZERO_WIDTH_NON_JOINER);
    }
    return null;
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingCluster(before, target, comp);
  if (!cluster || cluster.isBarePrebase) {
    state.pendingJoin = null;
    return null;
  }

  const { base, prebaseSign } = splitTrailingPrebaseSign(cluster.unicode);

  // Already has trailing virama (e.g. user pressed `a` then `\` or `AltGr+J`).
  if (endsWithVirama(base)) {
    state.pendingJoin = { caret: start, addedVirama: false };
    return null;
  }

  // For `\` (KBDSW09 virama + ZWJ) after bare consonant or prebase+consonant.
  if (mode === "virama-zwj" && endsWithConsonant(base)) {
    if (prebaseSign) {
      state.pendingJoin = { caret: start, addedVirama: false };
      return null;
    }
    const viramaEncoded = formatSyllable(base + SINHALA_VIRAMA, target);
    const edit = makeEdit(cluster.start, end, viramaEncoded);
    state.pendingJoin = { caret: edit.nextCaret, addedVirama: true };
    return edit;
  }

  state.pendingJoin = null;
  return null;
}

function getOrCreateComposition(state, committedText, anchor) {
  if (state.composition) return state.composition;
  state.composition = {
    anchor,
    prefixContext: anchor > 0 ? committedText.slice(anchor - 1, anchor) : "",
    rawText: "",
    composedText: "",
    explicitSinhala: false,
    pendingPrebase: 0,
    pendingPrebaseLength: 0,
    candidates: [],
    activeIndex: 0,
    userSelected: false,
    steps: [],
  };
  return state.composition;
}

function commitCompositionStep(comp, edit, rawAppend, explicitSinhala) {
  comp.steps.push({
    rawText: comp.rawText,
    composedText: comp.composedText,
    explicitSinhala: comp.explicitSinhala,
    pendingPrebase: comp.pendingPrebase,
    pendingPrebaseLength: comp.pendingPrebaseLength,
  });
  comp.composedText = applyLocalEdit(comp.composedText, edit);
  if (rawAppend) comp.rawText += rawAppend;
  if (explicitSinhala) comp.explicitSinhala = true;
}

function finalizeComposedText(comp, target) {
  if (target === "unicode" && comp.pendingPrebase && comp.pendingPrebaseLength) {
    const prefix = comp.composedText.slice(0, -comp.pendingPrebaseLength);
    return `${prefix}${"ෙ".repeat(comp.pendingPrebase)}`;
  }
  return comp.composedText;
}

function buildWijesekaraCandidatesForComposition(
  comp,
  committedText = "",
  target = "legacy",
  options = {},
  {
    fuzzyEnabled = true,
    finalize = false,
    maxCandidates = MAX_WIJESEKARA_CANDIDATES,
  } = {},
) {
  if (!comp || !comp.composedText) return [];
  const finalized = finalizeComposedText(comp, target);
  if (!finalized) return [];

  const finalizedUnicode =
    target === "unicode" ? finalized : fmToUnicode(finalized, options);
  const hasLatinRaw = Boolean(comp.rawText) && /\p{Script=Latin}/u.test(comp.rawText);
  const hasSinhala = /[\u0d80-\u0dff]/u.test(finalizedUnicode);
  if (!hasSinhala && !hasLatinRaw) return [];

  const canFallbackLatin =
    hasLatinRaw && !comp.explicitSinhala && finalized !== comp.rawText;

  const preferLatin =
    canFallbackLatin &&
    isWijesekaraRawWordNonSinhala(
      comp.rawText,
      committedText,
      comp.anchor,
      target,
      options,
    );

  const latinCandidate = canFallbackLatin
    ? {
        id: `latin:${comp.rawText}`,
        display: comp.rawText,
        value: comp.rawText,
        kind: "latin",
      }
    : null;

  if (preferLatin && latinCandidate) {
    return [
      latinCandidate,
      {
        id: `si:${finalizedUnicode}`,
        display: finalizedUnicode,
        value: finalized,
        kind: "sinhala",
      },
    ];
  }

  const { leading, core, trailing } = splitWrappedToken(finalizedUnicode);
  const sinhalaUnicodes = [];
  const seen = new Set();
  const pushSinhala = (word) => {
    if (!word || seen.has(word)) return;
    seen.add(word);
    sinhalaUnicodes.push(word);
  };

  if (
    fuzzyEnabled &&
    core &&
    countSinhalaBaseLetters(core) >= 2 &&
    !/[A-Za-z]/u.test(core) &&
    isStrictSinhalaWord(core)
  ) {
    for (const hit of searchSinhalaUnicodeFuzzyMatches(core, {
      maxCandidates,
    })) {
      pushSinhala(hit.unicode);
    }
  }
  pushSinhala(core || finalizedUnicode);

  const coreRaw = comp.rawText ? splitWrappedToken(comp.rawText).core : "";
  const includeLatinFallback =
    Boolean(latinCandidate) &&
    coreRaw.length >= 2 &&
    hasEnglishWordForm(coreRaw);
  const sinhalaLimit = includeLatinFallback
    ? Math.max(1, maxCandidates - 1)
    : maxCandidates;

  const contextInfo =
    !finalize && !trailing && comp.anchor > 0
      ? extractPrecedingSinhalaContext(
          committedText,
          comp.anchor,
          target,
          options,
        )
      : null;
  const contextWords = contextInfo?.precededBySpace ? contextInfo.words : null;

  // Promote up to 2 contextually expected next words matching the current
  // prefix right after Candidate #1 (works in both strict and fuzzy modes).
  if (
    !finalize &&
    !trailing &&
    contextWords?.length &&
    core &&
    !/[A-Za-z]/u.test(core) &&
    isStrictSinhalaWord(core) &&
    sinhalaUnicodes.length > 0
  ) {
    const seed = sinhalaUnicodes[0];
    const contextualHits = predictContextualPrefixWords(contextWords, seed, {
      limit: Math.min(2, Math.max(0, sinhalaLimit - 1)),
      exclude: new Set([seed]),
    });
    if (contextualHits.length) {
      const reordered = [];
      const reorderedSet = new Set();
      const addWord = (w) => {
        if (!w || reorderedSet.has(w)) return;
        reorderedSet.add(w);
        reordered.push(w);
      };
      addWord(seed);
      for (const word of contextualHits) addWord(word);
      for (const w of sinhalaUnicodes) addWord(w);
      sinhalaUnicodes.length = 0;
      sinhalaUnicodes.push(...reordered);
      seen.clear();
      for (const w of reorderedSet) seen.add(w);
    }
  }

  // Default always-on prefix predictions (active even when fuzzy matching is off),
  // boosted by preceding Sinhala word context when starting a fresh word.
  if (
    !finalize &&
    !trailing &&
    core &&
    !/[A-Za-z]/u.test(core) &&
    isStrictSinhalaWord(core) &&
    sinhalaUnicodes.length < sinhalaLimit
  ) {
    const remaining = sinhalaLimit - sinhalaUnicodes.length;
    const coreCharLen = Array.from(core).length;

    if (coreCharLen >= 2) {
      const fuzzyPrefixes =
        fuzzyEnabled && countSinhalaBaseLetters(core) >= 2
          ? searchSinhalaUnicodeFuzzyPrefixes(core, { maxPrefixes: 3 })
          : [];

      if (fuzzyPrefixes.length) {
        const seed = sinhalaUnicodes[0];
        const allPrefixes =
          seed && !fuzzyPrefixes.includes(seed)
            ? [seed, ...fuzzyPrefixes]
            : fuzzyPrefixes;
        for (const word of predictSinhalaWordsFromPrefixes(allPrefixes, {
          limit: remaining,
          exclude: seen,
          contextWords,
        })) {
          pushSinhala(word);
        }
      } else {
        const seed = sinhalaUnicodes[0];
        if (seed) {
          for (const word of predictSinhalaWords(seed, {
            limit: remaining,
            exclude: seen,
            contextWords,
          })) {
            pushSinhala(word);
          }
        }
      }
    }
  }

  const candidates = sinhalaUnicodes.slice(0, sinhalaLimit).map((u) => {
    const isExactLiteral = u === (core || finalizedUnicode);
    const wrapped = core ? `${leading}${u}${trailing}` : u;
    return {
      id: `si:${wrapped}`,
      display: wrapped,
      value: isExactLiteral
        ? finalized
        : formatTargetSinhalaText(wrapped, target, comp.prefixContext),
      kind: "sinhala",
    };
  });

  if (includeLatinFallback && candidates.length < maxCandidates) {
    candidates.push(latinCandidate);
  }

  return candidates;
}

export function getWijesekaraCandidates(
  state,
  committedText = "",
  target = "legacy",
  options = {},
  { fuzzyEnabled = true, maxCandidates = MAX_WIJESEKARA_CANDIDATES } = {},
) {
  const comp = state.composition;
  if (!comp || !comp.composedText) return [];
  if (
    state.pendingJoin ||
    state.pendingRepaya ||
    state.pendingAltGr ||
    comp.pendingPrebase
  ) {
    const liveUnicode =
      target === "unicode"
        ? comp.composedText
        : fmToUnicode(comp.composedText, options);
    if (!liveUnicode) return [];
    const hasSinhala = /[\u0d80-\u0dff]/u.test(liveUnicode);
    const hasLatin = Boolean(comp.rawText) && /\p{Script=Latin}/u.test(comp.rawText);
    if (!hasSinhala && !hasLatin) return [];
    return [
      {
        id: `si:${liveUnicode}`,
        display: liveUnicode,
        value: comp.composedText,
        kind: "sinhala",
      },
    ];
  }
  return buildWijesekaraCandidatesForComposition(
    comp,
    committedText,
    target,
    options,
    { fuzzyEnabled, maxCandidates },
  );
}

function syncWijesekaraCandidates(
  state,
  committedText,
  target,
  options,
  fuzzyEnabled = true,
) {
  const comp = state.composition;
  if (!comp) return;
  comp.rawUnicode =
    target === "unicode"
      ? comp.composedText
      : fmToUnicode(comp.composedText, options);
  comp.candidates = getWijesekaraCandidates(
    state,
    committedText,
    target,
    options,
    { fuzzyEnabled },
  );
  comp.activeIndex = 0;
  comp.userSelected = false;
}

export function refreshWijesekaraComposition(
  state,
  committedText = "",
  { target = "legacy", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  const comp = state.composition;
  if (!comp) return { handled: false };
  syncWijesekaraCandidates(
    state,
    committedText,
    target,
    conversionOptions,
    fuzzyEnabled,
  );
  const view = getWijesekaraCompositionView(state);
  return {
    handled: true,
    mode: "compose",
    caret: comp.anchor + (view?.composedText.length ?? comp.composedText.length),
  };
}

export function setWijesekaraCandidateIndex(state, nextIndex) {
  const comp = state.composition;
  if (!comp || !comp.candidates?.length) return { handled: false };
  const count = comp.candidates.length;
  const index = ((nextIndex % count) + count) % count;
  comp.activeIndex = index;
  comp.userSelected = true;
  const selected = comp.candidates[index];
  return {
    handled: true,
    mode: "compose",
    caret: comp.anchor + selected.value.length,
  };
}

export function resolveWijesekaraCommit(
  composition,
  committedText = "",
  target = "legacy",
  options = {},
  { fuzzyEnabled = true, candidateIndex = null } = {},
) {
  if (!composition) return "";
  if (
    candidateIndex !== null &&
    composition.candidates?.[candidateIndex]
  ) {
    return composition.candidates[candidateIndex].value;
  }
  if (
    composition.userSelected &&
    composition.candidates?.[composition.activeIndex]
  ) {
    return composition.candidates[composition.activeIndex].value;
  }
  const finalized = finalizeComposedText(composition, target);
  const candidates = buildWijesekaraCandidatesForComposition(
    composition,
    committedText,
    target,
    options,
    { fuzzyEnabled, finalize: true },
  );
  if (candidates.length) {
    return candidates[0].value;
  }
  return finalized;
}

export function applyWijesekaraAction(
  committedText,
  selection,
  action,
  state,
  {
    target = "legacy",
    rawChar = "",
    fuzzyEnabled = true,
    conversionOptions = {},
  } = {},
) {
  if (!action || action.type === "passthrough") {
    if (action?.clearAltGr) state.pendingAltGr = false;
    return { handled: false };
  }

  if (action.clearAltGr) {
    state.pendingAltGr = false;
  }

  syncPendingCaret(state, selection.start);

  if (action.type === "cancel-pending") {
    if (state.pendingAltGr || state.pendingJoin || state.pendingRepaya) {
      state.pendingAltGr = false;
      state.pendingJoin = null;
      state.pendingRepaya = null;
      syncWijesekaraCandidates(
        state,
        committedText,
        target,
        conversionOptions,
        fuzzyEnabled,
      );
      return { handled: true, mode: "pending" };
    }
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveWijesekaraCommit(
        comp,
        committedText,
        target,
        conversionOptions,
        { fuzzyEnabled },
      );
      state.composition = null;
      return {
        handled: true,
        mode: "commit",
        anchor: comp.anchor,
        committedText: committed,
        suffix: "",
      };
    }
    return { handled: false };
  }

  if (action.type === "noop") {
    return { handled: true, mode: "pending" };
  }

  if (action.type === "altgr-prefix") {
    state.pendingJoin = null;
    state.pendingAltGr = true;
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    return { handled: true, mode: "pending" };
  }

  // Word-boundary literals such as `(` and `)` commit any active word first
  // so wrapped Latin words like `(Zoom)` become `^Zoom&` / `(Zoom)`.
  if (action.type === "literal" && action.boundary) {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    const literalText = resolveLiteralText(action, target);
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveWijesekaraCommit(
        comp,
        committedText,
        target,
        conversionOptions,
        { fuzzyEnabled },
      );
      state.composition = null;
      return {
        handled: true,
        mode: "commit",
        anchor: comp.anchor,
        committedText: committed,
        suffix: literalText,
      };
    }
    return {
      handled: true,
      mode: "edit",
      edit: makeEdit(selection.start, selection.end, literalText),
    };
  }

  const anchor = state.composition ? state.composition.anchor : selection.start;
  const stepRaw = action.rawText !== undefined ? action.rawText : rawChar;
  const stepExplicit = Boolean(action.explicitSinhala);

  if (action.type === "reduced" && action.kind === "repaya") {
    state.pendingJoin = null;
    const caret = state.composition
      ? anchor + state.composition.composedText.length
      : selection.start;
    state.pendingRepaya = { caret };
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    if (!state.composition && selection.start !== selection.end) {
      return {
        handled: true,
        mode: "edit",
        edit: makeEdit(selection.start, selection.end, ""),
      };
    }
    return { handled: true, mode: "pending" };
  }

  if (action.type === "join") {
    state.pendingRepaya = null;
    if (!state.composition) {
      state.pendingJoin = null;
      return { handled: true, mode: "pending" };
    }
    const comp = state.composition;
    const localPos = comp.composedText.length;
    const edit = handleJoin(
      comp.composedText,
      { start: localPos, end: localPos },
      action.mode,
      state,
      target,
      comp,
    );
    if (edit) {
      commitCompositionStep(
        comp,
        edit,
        stepRaw,
        stepExplicit || action.mode === "zwnj",
      );
      syncWijesekaraCandidates(
        state,
        committedText,
        target,
        conversionOptions,
        fuzzyEnabled,
      );
      if (state.pendingJoin) {
        state.pendingJoin.caret = anchor + comp.composedText.length;
      }
      const view = getWijesekaraCompositionView(state);
      return {
        handled: true,
        mode: "compose",
        caret: anchor + (view?.composedText.length ?? comp.composedText.length),
      };
    }
    if (state.pendingJoin) {
      state.pendingJoin.caret = anchor + comp.composedText.length;
      if (stepExplicit) comp.explicitSinhala = true;
      syncWijesekaraCandidates(
        state,
        committedText,
        target,
        conversionOptions,
        fuzzyEnabled,
      );
    }
    return { handled: true, mode: "pending" };
  }

  const comp = getOrCreateComposition(state, committedText, anchor);
  const localPos = comp.composedText.length;
  const localSel = { start: localPos, end: localPos };
  const prevPendingPrebase = comp.pendingPrebase;
  const prevPendingPrebaseLength = comp.pendingPrebaseLength;
  let edit = null;
  let consumedExplicitGesture = false;

  if (action.type === "prebase") {
    state.pendingJoin = null;
    if (target === "unicode") {
      const nextCount = comp.pendingPrebase === 1 ? 2 : 1;
      const replaceStart =
        comp.pendingPrebase === 1 ? localPos - comp.pendingPrebaseLength : localPos;
      const prefix = comp.composedText.slice(0, replaceStart);
      const needsPlaceholder = endsWithConsonant(prefix);
      const glyph = `${needsPlaceholder ? DOTTED_CIRCLE : ""}${"ෙ".repeat(nextCount)}`;
      edit = makeEdit(replaceStart, localPos, glyph);
      comp.pendingPrebase = nextCount;
      comp.pendingPrebaseLength = glyph.length;
    } else {
      edit = makeEdit(localPos, localPos, action.char);
    }
    if (state.pendingRepaya) {
      state.pendingRepaya = { caret: anchor + edit.nextCaret };
    }
  } else if (action.type === "literal") {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    clearUnicodePendingPrebase(comp);
    edit = makeEdit(localPos, localPos, resolveLiteralText(action, target));
  } else if (action.type === "quote") {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    clearUnicodePendingPrebase(comp);
    const quoteChar = resolveSmartQuote(
      action.quoteType,
      `${comp.prefixContext}${comp.composedText}`,
      target,
    );
    edit = makeEdit(localPos, localPos, quoteChar);
  } else if (action.type === "consonant" || action.type === "syllable") {
    const hadJoin = Boolean(state.pendingJoin);
    const hadRepaya = Boolean(state.pendingRepaya);
    edit = handleConsonantOrSyllable(
      comp.composedText,
      localSel,
      action.unicode,
      action.type === "syllable",
      state,
      target,
      comp,
    );
    consumedExplicitGesture =
      (hadRepaya && !state.pendingRepaya) ||
      (hadJoin && !state.pendingJoin && Boolean(edit) && edit.start < localPos);
  } else if (action.type === "independent-vowel") {
    edit = handleIndependentVowel(
      comp.composedText,
      localSel,
      action.unicode,
      state,
      target,
      comp,
    );
  } else if (action.type === "dependent-sign") {
    edit = handleDependentSign(
      comp.composedText,
      localSel,
      action.unicode,
      state,
      target,
      comp,
    );
  } else if (action.type === "reduced") {
    edit = handleReduced(
      comp.composedText,
      localSel,
      action.kind,
      state,
      target,
      comp,
    );
    consumedExplicitGesture =
      action.kind === "rakaransaya" && Boolean(edit) && edit.start < localPos;
  } else {
    if (!comp.steps.length) state.composition = null;
    return { handled: false };
  }

  if (!edit) {
    comp.pendingPrebase = prevPendingPrebase;
    comp.pendingPrebaseLength = prevPendingPrebaseLength;
    if (!comp.steps.length) state.composition = null;
    return { handled: true, mode: "pending" };
  }

  // Snapshot the pre-step pendingPrebase so Backspace restores it cleanly.
  const nextPendingPrebase = comp.pendingPrebase;
  const nextPendingPrebaseLength = comp.pendingPrebaseLength;
  comp.pendingPrebase = prevPendingPrebase;
  comp.pendingPrebaseLength = prevPendingPrebaseLength;
  commitCompositionStep(
    comp,
    edit,
    stepRaw,
    stepExplicit || consumedExplicitGesture,
  );
  comp.pendingPrebase = nextPendingPrebase;
  comp.pendingPrebaseLength = nextPendingPrebaseLength;
  syncWijesekaraCandidates(
    state,
    committedText,
    target,
    conversionOptions,
    fuzzyEnabled,
  );
  const view = getWijesekaraCompositionView(state);

  return {
    handled: true,
    mode: "compose",
    caret: anchor + (view?.composedText.length ?? comp.composedText.length),
  };
}

export function applyWijesekaraBackspace(
  committedText,
  selection,
  state,
  { target = "legacy", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  if (state.pendingAltGr) {
    state.pendingAltGr = false;
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    return { handled: true, mode: "pending" };
  }

  syncPendingCaret(state, selection.start);

  if (state.pendingRepaya) {
    state.pendingRepaya = null;
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    return { handled: true, mode: "pending" };
  }

  if (state.pendingJoin && !state.pendingJoin.addedVirama) {
    state.pendingJoin = null;
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    return { handled: true, mode: "pending" };
  }

  if (state.composition) {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    const comp = state.composition;
    const prev = comp.steps.pop();
    if (!prev || (!prev.composedText && !prev.rawText)) {
      state.composition = null;
      return { handled: true, mode: "compose", caret: comp.anchor };
    }
    comp.rawText = prev.rawText;
    comp.composedText = prev.composedText;
    comp.explicitSinhala = prev.explicitSinhala;
    comp.pendingPrebase = prev.pendingPrebase;
    comp.pendingPrebaseLength = prev.pendingPrebaseLength;
    syncWijesekaraCandidates(
      state,
      committedText,
      target,
      conversionOptions,
      fuzzyEnabled,
    );
    const view = getWijesekaraCompositionView(state);
    return {
      handled: true,
      mode: "compose",
      caret: comp.anchor + (view?.composedText.length ?? comp.composedText.length),
    };
  }

  if (state.pendingJoin) {
    state.pendingJoin = null;
    return { handled: true, mode: "pending" };
  }

  if (selection.start !== selection.end || selection.start === 0) {
    return { handled: false };
  }

  const cluster = extractTrailingCluster(
    committedText.slice(0, selection.start),
    target,
  );
  if (!cluster || cluster.isBarePrebase) {
    return { handled: false };
  }

  const nextUnicode = stripLastLogicalInputStep(cluster.unicode);
  if (nextUnicode === null) {
    return { handled: false };
  }

  let replacement;
  if (target === "unicode") {
    replacement = nextUnicode === "ෙෙ" ? "ෙ" : nextUnicode;
  } else {
    replacement =
      nextUnicode === "ෙ"
        ? "f"
        : nextUnicode === "ෙෙ"
          ? "ff"
          : nextUnicode
            ? encodeSyllable(nextUnicode)
            : "";
  }

  return {
    handled: true,
    mode: "edit",
    edit: makeEdit(cluster.start, selection.end, replacement),
  };
}
