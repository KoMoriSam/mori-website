import {
  fmToUnicode,
  fmToUnicodePreservingNonSinhala,
  fmToUnicodeSegments,
  splitFmSourceClusters,
  unicodeToFm,
} from "./converter.js";
import {
  MOBILE_CHAR_TO_KEY_SPEC,
  WIJESEKARA_KEYMAP,
} from "./legacy-ime-keymap.js";

const ZERO_WIDTH_JOINER = "\u200d";
const SINHALA_VIRAMA = "්";
const SINHALA_REPAYA = "ර්‍";
const SINHALA_RAKAR = "්‍ර";
const SINHALA_YANSAYA = "්‍ය";
const SINHALA_CONSONANT_RE = /[\u0d9a-\u0dc6]/u;
const SINHALA_DEPENDENT_SIGN_RE = /[\u0dca\u0dcf-\u0ddf\u0df2-\u0df3]/u;
const SINHALA_MODIFIER_RE = /[\u0d82\u0d83]/u;
const TRAILING_PREBASE_F_RE = /(f{1,2})$/u;
const OPEN_QUOTE_CONTEXT_RE = /(?:^|[\s^z—([{])$/u;
const CLUSTER_WINDOW_LIMIT = 24;

const IME_ENCODE_OPTIONS = Object.freeze({
  preserveConjuncts: true,
  preserveRepaya: true,
  preserveYansaya: true,
  preserveRakaransaya: true,
  compactDaForms: false,
});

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

export function createLegacyImeState() {
  return {
    pendingJoin: null,
    pendingRepaya: null,
    pendingAltGr: false,
    composition: null,
  };
}

export function resetLegacyImeState(state) {
  const hadComposition = Boolean(state.composition);
  state.pendingJoin = null;
  state.pendingRepaya = null;
  state.pendingAltGr = false;
  state.composition = null;
  return hadComposition;
}

export function getLegacyImeCompositionView(state, textLength = Infinity) {
  const comp = state.composition;
  if (!comp || !comp.composedFm) return null;
  if (comp.anchor < 0 || comp.anchor > textLength) return null;
  return {
    anchor: comp.anchor,
    rawText: comp.rawText,
    composedFm: comp.composedFm,
    explicitSinhala: comp.explicitSinhala,
  };
}

function extractBeforeTokenContext(text, anchor) {
  const before = text.slice(0, anchor);
  const match = /(?:^|\s)(\S+[ \t]+)$/u.exec(before);
  return match ? match[1] : "";
}

function extractAfterTokenContext(text, anchor) {
  const after = text.slice(anchor);
  const match = /^([ \t]+\S+)(?=\s|$)/u.exec(after);
  return match ? match[1] : "";
}

function isRawWordNonSinhala(rawText, beforeContext, afterContext, options) {
  if (!rawText) return false;
  // Pure numeric / punctuation / math keystrokes (e.g. `100%`, `1+2=3`) have
  // no Latin letters; preserve the IME's explicit FM punctuation mapping.
  if (!/\p{Script=Latin}/u.test(rawText)) return false;
  // Two-letter lower+UPPER sequences (e.g. `rE` = රෑ, `uS` = මී) are Wijesekara
  // consonant + uppercase vowel signs, never English words.
  if (/^[a-z][A-Z]$/u.test(rawText)) return false;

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

export function resolveLegacyImeCommit(
  composition,
  committedFmText = "",
  options = {},
) {
  if (!composition) return "";
  const { anchor, rawText, composedFm, explicitSinhala } = composition;
  if (!rawText || explicitSinhala) return composedFm;
  if (rawText === composedFm) return composedFm;

  const beforeContext = extractBeforeTokenContext(committedFmText, anchor);
  const afterContext = extractAfterTokenContext(committedFmText, anchor);
  return isRawWordNonSinhala(rawText, beforeContext, afterContext, options)
    ? rawText
    : composedFm;
}

export function segmentFmWithImeComposition(
  committedText = "",
  composition = null,
  options = {},
) {
  const source = String(committedText ?? "");
  if (
    !composition ||
    !composition.composedFm ||
    composition.anchor < 0 ||
    composition.anchor > source.length
  ) {
    return fmToUnicodeSegments(source, options).map((segment) => ({
      ...segment,
      isComposing: false,
    }));
  }

  const { anchor, composedFm } = composition;
  const segments = [];
  if (anchor > 0) {
    segments.push(
      ...fmToUnicodeSegments(source.slice(0, anchor), options).map(
        (segment) => ({ ...segment, isComposing: false }),
      ),
    );
  }
  segments.push(
    ...fmToUnicodeSegments(composedFm, {
      ...options,
      assumeLegacySinhala: true,
    }).map((segment) => ({ ...segment, isComposing: true })),
  );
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
    !composition.composedFm ||
    composition.anchor < 0 ||
    composition.anchor > source.length
  ) {
    return fmToUnicodePreservingNonSinhala(source, options);
  }

  const { anchor, composedFm } = composition;
  const before =
    anchor > 0
      ? fmToUnicodePreservingNonSinhala(source.slice(0, anchor), options)
      : "";
  const composing = fmToUnicodePreservingNonSinhala(composedFm, {
    ...options,
    assumeLegacySinhala: true,
  });
  const after =
    anchor < source.length
      ? fmToUnicodePreservingNonSinhala(source.slice(anchor), options)
      : "";
  return `${before}${composing}${after}`;
}

export function describePendingImeState(state, caret = null) {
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

export function resolveLegacyImeKey(eventInfo, state) {
  const {
    code,
    shiftKey = false,
    altGrKey = false,
  } = eventInfo;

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
      return { type: "literal", text: "|", rawText: "|", clearAltGr: true };
    }
    if (code === "Space") {
      return { type: "literal", text: "|", rawText: "|", clearAltGr: true };
    }
    const entry = WIJESEKARA_KEYMAP[code];
    if (entry) {
      const altAction = shiftKey
        ? entry.shiftAltGr ?? entry.altGr
        : entry.altGr;
      if (altAction) {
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

function extractTrailingPrebase(before) {
  const match = TRAILING_PREBASE_F_RE.exec(before);
  if (!match) return null;
  const fm = match[1];
  return {
    fm,
    start: before.length - fm.length,
    unicode: fm.length === 2 ? "ෛ" : "ෙ",
  };
}

function extractTrailingFmCluster(before) {
  if (!before) return null;
  const prebase = extractTrailingPrebase(before);
  if (prebase) {
    return {
      fm: prebase.fm,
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
    fm,
    start: before.length - fm.length,
    unicode: fmToUnicode(fm, IME_ENCODE_OPTIONS),
    isBarePrebase: false,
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

function encodeSyllable(unicode) {
  return unicodeToFm(unicode, IME_ENCODE_OPTIONS);
}

function makeEdit(start, end, replacement) {
  return {
    start,
    end,
    replacement,
    nextCaret: start + replacement.length,
  };
}

function handleConsonantOrSyllable(text, selection, unicode, isSyllable, state) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  const before = text.slice(0, start);

  // 1. Active ZWJ join pending (C1 + \ + C2 or C1 + a + \ + C2)
  if (!hasSelection && state.pendingJoin && !isSyllable) {
    const cluster = extractTrailingFmCluster(before);
    state.pendingJoin = null;
    if (cluster && !cluster.isBarePrebase) {
      const { base, prebaseSign } = splitTrailingPrebaseSign(cluster.unicode);
      const stem = endsWithVirama(base) ? base.slice(0, -1) : base;
      if (endsWithConsonant(stem)) {
        const joinedUnicode = `${stem}${SINHALA_VIRAMA}${ZERO_WIDTH_JOINER}${unicode}${prebaseSign}`;
        return makeEdit(cluster.start, end, encodeSyllable(joinedUnicode));
      }
    }
  }
  state.pendingJoin = null;

  // 2. Active Repaya pending (~ + C, or ~ + f + C / f + ~ + C)
  if (!hasSelection && state.pendingRepaya) {
    const prebase = extractTrailingPrebase(before);
    const replaceStart = prebase ? prebase.start : start;
    const prebaseSign = prebase ? prebase.unicode : "";
    state.pendingRepaya = null;
    const combined = `${SINHALA_REPAYA}${unicode}${prebaseSign}`;
    return makeEdit(replaceStart, end, encodeSyllable(combined));
  }
  state.pendingRepaya = null;

  // 3. Bare prebase Kombuwa before consonant (f + l -> fl, ff + l -> ffl)
  if (!hasSelection) {
    const prebase = extractTrailingPrebase(before);
    if (prebase) {
      const combined = `${unicode}${prebase.unicode}`;
      return makeEdit(prebase.start, end, encodeSyllable(combined));
    }
  }

  // 4. Plain insertion
  return makeEdit(start, end, encodeSyllable(unicode));
}

function handleIndependentVowel(text, selection, unicode, state) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;

  // f + එ -> ඓ (ft)
  if (!hasSelection && unicode === "එ") {
    const prebase = extractTrailingPrebase(text.slice(0, start));
    if (prebase && prebase.fm === "f") {
      return makeEdit(prebase.start, end, encodeSyllable("ඓ"));
    }
  }

  return makeEdit(start, end, encodeSyllable(unicode));
}

function handleDependentSign(text, selection, signUnicode, state) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;

  if (hasSelection) {
    return makeEdit(start, end, encodeSyllable(signUnicode));
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingFmCluster(before);
  if (!cluster || cluster.isBarePrebase) {
    return makeEdit(start, end, encodeSyllable(signUnicode));
  }

  // Anusvara (ං) and Visarga (ඃ) can follow any vowel/syllable directly.
  if (SINHALA_MODIFIER_RE.test(signUnicode)) {
    return makeEdit(start, end, encodeSyllable(signUnicode));
  }

  // Independent vowel composition (e.g. අ+ා=ආ, ඔ+්=ඕ -> ´, එ+්=ඒ -> ta).
  const independentComposed = INDEPENDENT_VOWEL_COMBINATIONS.get(
    cluster.unicode + signUnicode,
  );
  if (independentComposed) {
    return makeEdit(cluster.start, end, encodeSyllable(independentComposed));
  }

  // Compound dependent vowel signs (e.g. ෙ+්=ේ, ෙ+ා=ො, ො+්=ෝ, ෙ+ෟ=ෞ, ෘ+ෘ=ෲ).
  const lastChar = Array.from(cluster.unicode).at(-1);
  if (lastChar) {
    const compoundSign = COMPOUND_VOWEL_SIGN_COMBINATIONS.get(
      lastChar + signUnicode,
    );
    if (compoundSign) {
      const nextUnicode = cluster.unicode.slice(0, -lastChar.length) + compoundSign;
      return makeEdit(cluster.start, end, encodeSyllable(nextUnicode));
    }
  }

  // Standard dependent sign / virama attached to consonant cluster.
  if (endsWithConsonant(cluster.unicode)) {
    const nextUnicode = cluster.unicode + signUnicode;
    return makeEdit(cluster.start, end, encodeSyllable(nextUnicode));
  }

  return makeEdit(start, end, encodeSyllable(signUnicode));
}

function handleReduced(text, selection, kind, state) {
  const { start, end } = selection;
  const hasSelection = start !== end;
  state.pendingJoin = null;
  state.pendingRepaya = null;
  const reducedSuffix = kind === "yansaya" ? SINHALA_YANSAYA : SINHALA_RAKAR;
  const fallbackFm = kind === "yansaya" ? "H" : "%";

  if (hasSelection) {
    return makeEdit(start, end, fallbackFm);
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingFmCluster(before);
  if (!cluster || cluster.isBarePrebase) {
    return makeEdit(start, end, fallbackFm);
  }

  const { base, prebaseSign } = splitTrailingPrebaseSign(cluster.unicode);
  if (endsWithConsonant(base)) {
    // Prevent chaining rakar onto a consonant already ending with ර/ය.
    if (
      kind === "rakaransaya" &&
      (base.endsWith("ර") || base.endsWith("ය"))
    ) {
      return makeEdit(start, end, fallbackFm);
    }
    const nextUnicode = `${base}${reducedSuffix}${prebaseSign}`;
    return makeEdit(cluster.start, end, encodeSyllable(nextUnicode));
  }

  // Also allow rakar typed right after a dependent sign (e.g. ටි + ` -> ට්‍රි).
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
      return makeEdit(cluster.start, end, encodeSyllable(nextUnicode));
    }
  }

  return makeEdit(start, end, fallbackFm);
}

function handleJoin(text, selection, mode, state) {
  const { start, end } = selection;
  state.pendingRepaya = null;

  if (mode === "zwnj") {
    state.pendingJoin = null;
    return null;
  }

  if (start !== end) {
    state.pendingJoin = null;
    return null;
  }

  const before = text.slice(0, start);
  const cluster = extractTrailingFmCluster(before);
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
      // Keep visual prebase intact until second consonant arrives (f + l + \ + I -> fCI).
      state.pendingJoin = { caret: start, addedVirama: false };
      return null;
    }
    const viramaFm = encodeSyllable(base + SINHALA_VIRAMA);
    const edit = makeEdit(cluster.start, end, viramaFm);
    state.pendingJoin = { caret: edit.nextCaret, addedVirama: true };
    return edit;
  }

  state.pendingJoin = null;
  return null;
}

function applyLocalEdit(source, edit) {
  return `${source.slice(0, edit.start)}${edit.replacement}${source.slice(edit.end)}`;
}

function getOrCreateComposition(state, committedText, anchor) {
  if (state.composition) return state.composition;
  state.composition = {
    anchor,
    prefixContext: anchor > 0 ? committedText.slice(anchor - 1, anchor) : "",
    rawText: "",
    composedFm: "",
    explicitSinhala: false,
    steps: [],
  };
  return state.composition;
}

function commitCompositionStep(comp, edit, rawAppend, explicitSinhala) {
  comp.steps.push({
    rawText: comp.rawText,
    composedFm: comp.composedFm,
    explicitSinhala: comp.explicitSinhala,
  });
  comp.composedFm = applyLocalEdit(comp.composedFm, edit);
  if (rawAppend) comp.rawText += rawAppend;
  if (explicitSinhala) comp.explicitSinhala = true;
}

export function applyLegacyImeAction(
  committedText,
  selection,
  action,
  state,
  { rawChar = "", conversionOptions = {} } = {},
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
      return { handled: true, mode: "pending" };
    }
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveLegacyImeCommit(
        comp,
        committedText,
        conversionOptions,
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
    return { handled: true, mode: "pending" };
  }

  // Word-boundary literals such as `(` and `)` commit any active word first
  // so wrapped Latin words like `(Zoom)` become `^Zoom&` instead of `^—oom&`.
  if (action.type === "literal" && action.boundary) {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveLegacyImeCommit(
        comp,
        committedText,
        conversionOptions,
      );
      state.composition = null;
      return {
        handled: true,
        mode: "commit",
        anchor: comp.anchor,
        committedText: committed,
        suffix: action.text,
      };
    }
    return {
      handled: true,
      mode: "edit",
      edit: makeEdit(selection.start, selection.end, action.text),
    };
  }

  const anchor = state.composition ? state.composition.anchor : selection.start;
  const stepRaw = action.rawText !== undefined ? action.rawText : rawChar;
  const stepExplicit = Boolean(action.explicitSinhala);

  if (action.type === "reduced" && action.kind === "repaya") {
    state.pendingJoin = null;
    const caret = state.composition
      ? anchor + state.composition.composedFm.length
      : selection.start;
    state.pendingRepaya = { caret };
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
    if (!state.composition || action.mode === "zwnj") {
      state.pendingJoin = null;
      return { handled: true, mode: "pending" };
    }
    const comp = state.composition;
    const localPos = comp.composedFm.length;
    const edit = handleJoin(
      comp.composedFm,
      { start: localPos, end: localPos },
      action.mode,
      state,
    );
    if (edit) {
      commitCompositionStep(comp, edit, stepRaw, stepExplicit);
      if (state.pendingJoin) {
        state.pendingJoin.caret = anchor + comp.composedFm.length;
      }
      return {
        handled: true,
        mode: "compose",
        caret: anchor + comp.composedFm.length,
      };
    }
    if (state.pendingJoin) {
      state.pendingJoin.caret = anchor + comp.composedFm.length;
      if (stepExplicit) comp.explicitSinhala = true;
    }
    return { handled: true, mode: "pending" };
  }

  const comp = getOrCreateComposition(state, committedText, anchor);
  const localPos = comp.composedFm.length;
  const localSel = { start: localPos, end: localPos };
  let edit = null;
  let consumedExplicitGesture = false;

  if (action.type === "prebase") {
    state.pendingJoin = null;
    edit = makeEdit(localPos, localPos, action.char);
    if (state.pendingRepaya) {
      state.pendingRepaya = { caret: anchor + edit.nextCaret };
    }
  } else if (action.type === "literal") {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    edit = makeEdit(localPos, localPos, action.text);
  } else if (action.type === "quote") {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    const isOpening = OPEN_QUOTE_CONTEXT_RE.test(
      `${comp.prefixContext}${comp.composedFm}`,
    );
    const fmQuote =
      action.quoteType === "single"
        ? isOpening
          ? "z"
          : "Z"
        : isOpening
          ? "—"
          : "˜";
    edit = makeEdit(localPos, localPos, fmQuote);
  } else if (action.type === "consonant" || action.type === "syllable") {
    const hadJoin = Boolean(state.pendingJoin);
    const hadRepaya = Boolean(state.pendingRepaya);
    edit = handleConsonantOrSyllable(
      comp.composedFm,
      localSel,
      action.unicode,
      action.type === "syllable",
      state,
    );
    consumedExplicitGesture =
      (hadRepaya && !state.pendingRepaya) ||
      (hadJoin && !state.pendingJoin && Boolean(edit) && edit.start < localPos);
  } else if (action.type === "independent-vowel") {
    edit = handleIndependentVowel(
      comp.composedFm,
      localSel,
      action.unicode,
      state,
    );
  } else if (action.type === "dependent-sign") {
    edit = handleDependentSign(
      comp.composedFm,
      localSel,
      action.unicode,
      state,
    );
  } else if (action.type === "reduced") {
    edit = handleReduced(comp.composedFm, localSel, action.kind, state);
    consumedExplicitGesture =
      action.kind === "rakaransaya" && Boolean(edit) && edit.start < localPos;
  } else {
    if (!comp.steps.length) state.composition = null;
    return { handled: false };
  }

  if (!edit) {
    if (!comp.steps.length) state.composition = null;
    return { handled: true, mode: "pending" };
  }

  commitCompositionStep(
    comp,
    edit,
    stepRaw,
    stepExplicit || consumedExplicitGesture,
  );
  return {
    handled: true,
    mode: "compose",
    caret: anchor + comp.composedFm.length,
  };
}

function stripLastLogicalInputStep(unicode) {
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

export function applyLegacyImeBackspace(committedText, selection, state) {
  if (state.pendingAltGr) {
    state.pendingAltGr = false;
    return { handled: true, mode: "pending" };
  }

  syncPendingCaret(state, selection.start);

  if (state.pendingRepaya) {
    state.pendingRepaya = null;
    return { handled: true, mode: "pending" };
  }

  if (state.pendingJoin && !state.pendingJoin.addedVirama) {
    state.pendingJoin = null;
    return { handled: true, mode: "pending" };
  }

  if (state.composition) {
    state.pendingJoin = null;
    state.pendingRepaya = null;
    const comp = state.composition;
    const prev = comp.steps.pop();
    if (!prev || (!prev.composedFm && !prev.rawText)) {
      state.composition = null;
      return { handled: true, mode: "compose", caret: comp.anchor };
    }
    comp.rawText = prev.rawText;
    comp.composedFm = prev.composedFm;
    comp.explicitSinhala = prev.explicitSinhala;
    return {
      handled: true,
      mode: "compose",
      caret: comp.anchor + comp.composedFm.length,
    };
  }

  if (state.pendingJoin) {
    state.pendingJoin = null;
    return { handled: true, mode: "pending" };
  }

  if (selection.start !== selection.end || selection.start === 0) {
    return { handled: false };
  }

  const cluster = extractTrailingFmCluster(committedText.slice(0, selection.start));
  if (!cluster || cluster.isBarePrebase) {
    return { handled: false };
  }

  // Only intercept when removing one logical step differs from a raw single-char delete
  // or when dealing with composed/non-ASCII FM forms.
  const nextUnicode = stripLastLogicalInputStep(cluster.unicode);
  if (nextUnicode === null) {
    return { handled: false };
  }

  const replacement =
    nextUnicode === "ෙ"
      ? "f"
      : nextUnicode === "ෙෙ"
        ? "ff"
        : nextUnicode
          ? encodeSyllable(nextUnicode)
          : "";

  return {
    handled: true,
    mode: "edit",
    edit: makeEdit(cluster.start, selection.end, replacement),
  };
}
