import {
  FM_QWERTY_PUNCTUATION_MAP,
  SINHALA_REPAYA,
  SINHALA_VIRAMA,
  ZERO_WIDTH_JOINER,
  encodeSyllable,
  extractTrailingFmCluster,
  extractTrailingUnicodeCluster,
  formatTargetSinhalaText,
  isSinglishRawWordNonSinhala,
  isStandardEnglishCasing,
  makeEdit,
  resolveSmartQuote,
  splitWrappedToken,
  stripLastLogicalInputStep,
} from "./ime-shared.js";
import {
  hasBareAspiratedHalantCluster,
  hasInvalidReducedFormVirama,
  isStrictSinhalaWord,
} from "./legacy-orthography.js";
import { hasEnglishWordForm } from "./lexicon.js";
import { extractPrecedingSinhalaContext } from "./sinhala-next-word.js";
import {
  predictContextualPrefixWords,
  predictSinhalaWords,
  predictSinhalaWordsFromPrefixes,
} from "./sinhala-predictions.js";
import {
  searchSinglishFuzzyMatches,
  searchSinglishFuzzyPrefixes,
} from "./singlish-fuzzy.js";
import {
  SINGLISH_CONSONANTS,
  SINGLISH_VOWELS,
} from "./singlish-keymap.js";

const SINGLISH_BOUNDARY_CHARS = new Set(["(", ")"]);
const MAX_SINGLISH_CANDIDATES = 5;

function matchTablePrefix(source, index, table) {
  for (const entry of table) {
    if (source.startsWith(entry.key, index)) {
      return entry;
    }
  }
  return null;
}

function mapPunctuationChar(char, context, target) {
  if (char === "'") return resolveSmartQuote("single", context, target);
  if (char === '"') return resolveSmartQuote("double", context, target);
  if (target === "legacy") {
    return FM_QWERTY_PUNCTUATION_MAP[char] ?? char;
  }
  return char;
}

// Deterministic greedy transliterator for Modern Standard Singlish.
// Returns Unicode Sinhala plus pending state & explicit Sinhala signal.
export function transliterateSinglish(
  rawInput = "",
  { finalize = false, target = "unicode", prefixContext = "" } = {},
) {
  const input = String(rawInput ?? "");
  let out = "";
  let index = 0;
  let lastTokenType = "none"; // "none" | "consonant" | "vowel" | "modifier"
  let lastConsonant = "";
  let pendingJoin = false;
  let pendingRepaya = false;
  let pendingEscape = false;
  let explicitSinhala = false;

  const emitConsonant = (unicode, { joined = false } = {}) => {
    if (pendingJoin) {
      out += `${ZERO_WIDTH_JOINER}${unicode}${SINHALA_VIRAMA}`;
      pendingJoin = false;
      explicitSinhala = true;
    } else if (pendingRepaya) {
      out += `${SINHALA_REPAYA}${unicode}${SINHALA_VIRAMA}`;
      pendingRepaya = false;
    } else if (joined) {
      out += `${ZERO_WIDTH_JOINER}${unicode}${SINHALA_VIRAMA}`;
    } else {
      out += `${unicode}${SINHALA_VIRAMA}`;
    }
    lastTokenType = "consonant";
    lastConsonant = unicode;
  };

  while (index < input.length) {
    const ch = input[index];

    // 1. Backslash: ZWJ joiner after consonant, or UCSC escape elsewhere.
    if (ch === "\\") {
      if (input[index + 1] === "\\") {
        // `\\` breaks auto-rakar/yansaya after a consonant, or emits literal `\` elsewhere.
        if (lastTokenType === "consonant" && !pendingJoin) {
          lastTokenType = "none";
          lastConsonant = "";
          explicitSinhala = true;
        } else {
          out += "\\";
          lastTokenType = "none";
          lastConsonant = "";
        }
        index += 2;
        continue;
      }

      if (lastTokenType === "consonant" && !pendingJoin) {
        // Allow `\L` / `\LL` dependent vowel sign after consonant without blocking joiner.
        if (input.startsWith("\\LL", index)) {
          if (target === "unicode") {
            out = `${out.slice(0, -1)}ෳ`;
            lastTokenType = "vowel";
            lastConsonant = "";
            explicitSinhala = true;
          }
          index += 3;
          continue;
        }
        if (input.startsWith("\\L", index)) {
          out = `${out.slice(0, -1)}ෟ`;
          lastTokenType = "vowel";
          lastConsonant = "";
          explicitSinhala = true;
          index += 2;
          continue;
        }
        pendingJoin = true;
        explicitSinhala = true;
        index += 1;
        continue;
      }

      // Word-start or post-vowel UCSC escapes: \n, \h, \r, \RR, \R, \LL, \L, \N, \aa, \a
      if (index === input.length - 1) {
        pendingEscape = true;
        index += 1;
        break;
      }
      if (input.startsWith("\\RR", index)) {
        out += "ඎ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 3;
        continue;
      }
      if (input.startsWith("\\R", index)) {
        out += "ඍ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\LL", index)) {
        out += "ඐ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 3;
        continue;
      }
      if (input.startsWith("\\L", index)) {
        out += "ඏ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\aa", index)) {
        out += "ඈ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 3;
        continue;
      }
      if (input.startsWith("\\a", index)) {
        out += "ඇ";
        lastTokenType = "vowel";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\n", index)) {
        out += "ං";
        lastTokenType = "modifier";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\h", index)) {
        out += "ඃ";
        lastTokenType = "modifier";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\r", index)) {
        pendingRepaya = true;
        lastTokenType = "none";
        lastConsonant = "";
        explicitSinhala = true;
        index += 2;
        continue;
      }
      if (input.startsWith("\\N", index)) {
        emitConsonant("ඞ");
        explicitSinhala = true;
        index += 2;
        continue;
      }
      out += "\\";
      lastTokenType = "none";
      lastConsonant = "";
      index += 1;
      continue;
    }

    // 2. Anusvara (`x`) and Visarga (`H`) modifiers.
    if (ch === "x" && !pendingJoin && !pendingRepaya) {
      out += "ං";
      lastTokenType = "modifier";
      lastConsonant = "";
      index += 1;
      continue;
    }
    if (ch === "H" && !pendingJoin && !pendingRepaya) {
      out += "ඃ";
      lastTokenType = "modifier";
      lastConsonant = "";
      index += 1;
      continue;
    }

    // 3. Uppercase `R`: `Ruu` -> ඎ, `Ru` -> ඍ, otherwise Repaya prefix (`ර්‍` + next C).
    if (ch === "R" && !pendingJoin) {
      if (input.startsWith("Ruu", index)) {
        pendingRepaya = false;
        out += "ඎ";
        lastTokenType = "vowel";
        lastConsonant = "";
        index += 3;
        continue;
      }
      if (input.startsWith("Ru", index)) {
        pendingRepaya = false;
        out += "ඍ";
        lastTokenType = "vowel";
        lastConsonant = "";
        index += 2;
        continue;
      }
      pendingRepaya = true;
      lastTokenType = "none";
      lastConsonant = "";
      index += 1;
      continue;
    }

    // 4. Explicit uppercase `Y` after a consonant forces Yansaya (`්‍ය`), even on `ර්‍ය` -> `ර්‍ය්‍ය`.
    if (ch === "Y") {
      if (lastTokenType === "consonant" && !pendingJoin && !pendingRepaya) {
        emitConsonant("ය", { joined: true });
      } else {
        emitConsonant("ය");
      }
      index += 1;
      continue;
    }

    // 5. After a bare consonant (not in pendingJoin/pendingRepaya):
    //    check vocalic `ruu`/`ru` (ෲ/ෘ), dependent vowels, auto-rakar (`r`), auto-yansaya (`y`).
    if (lastTokenType === "consonant" && !pendingJoin && !pendingRepaya) {
      if (
        lastConsonant !== "ර" &&
        lastConsonant !== "ය" &&
        input.startsWith("ruu", index)
      ) {
        out = `${out.slice(0, -1)}ෲ`;
        lastTokenType = "vowel";
        lastConsonant = "";
        index += 3;
        continue;
      }
      if (
        lastConsonant !== "ර" &&
        lastConsonant !== "ය" &&
        input.startsWith("ru", index)
      ) {
        out = `${out.slice(0, -1)}ෘ`;
        lastTokenType = "vowel";
        lastConsonant = "";
        index += 2;
        continue;
      }

      const vowelEntry = matchTablePrefix(input, index, SINGLISH_VOWELS);
      if (vowelEntry) {
        out = `${out.slice(0, -1)}${vowelEntry.sign}`;
        lastTokenType = "vowel";
        lastConsonant = "";
        index += vowelEntry.key.length;
        continue;
      }

      if (ch === "r" && lastConsonant !== "ර" && lastConsonant !== "ය") {
        emitConsonant("ර", { joined: true });
        index += 1;
        continue;
      }

      if (ch === "y" && lastConsonant !== "ය") {
        emitConsonant("ය", { joined: true });
        index += 1;
        continue;
      }
    }

    // 6. Match consonant (longest-first).
    const consonantEntry = matchTablePrefix(input, index, SINGLISH_CONSONANTS);
    if (consonantEntry) {
      if (consonantEntry.explicit) explicitSinhala = true;
      emitConsonant(consonantEntry.unicode);
      index += consonantEntry.key.length;
      continue;
    }

    // 7. Standalone / independent vowel (longest-first).
    if (!pendingJoin && !pendingRepaya) {
      const vowelEntry = matchTablePrefix(input, index, SINGLISH_VOWELS);
      if (vowelEntry) {
        out += vowelEntry.independent;
        lastTokenType = "vowel";
        lastConsonant = "";
        index += vowelEntry.key.length;
        continue;
      }
    }

    // 8. Non-Singlish character (punctuation, digits, unmapped Latin such as F/M/Q/V/W/Z).
    if (pendingRepaya) {
      out += `ර${SINHALA_VIRAMA}`;
      pendingRepaya = false;
    }
    pendingJoin = false;
    out += ch;
    lastTokenType = "none";
    lastConsonant = "";
    index += 1;
  }

  // Finalize dangling pending Repaya on commit (e.g. bare `kaR` + Space -> `කර්`).
  if (finalize && pendingRepaya) {
    out += `ර${SINHALA_VIRAMA}`;
    pendingRepaya = false;
  }

  let pendingKind = null;
  if (pendingJoin) pendingKind = "join";
  else if (pendingRepaya) pendingKind = "repaya";
  else if (pendingEscape) pendingKind = "escape";

  // Apply target-specific smart quotes & FM encoding when targeting Legacy.
  const outputText = formatTargetSinhalaText(out, target, prefixContext);

  return {
    unicode: out,
    output: outputText,
    pendingKind,
    explicitSinhala,
  };
}

export function buildSinglishCandidates(
  rawText,
  {
    committedText = "",
    anchor = 0,
    target = "unicode",
    prefixContext = "",
    fuzzyEnabled = true,
    conversionOptions = {},
    finalize = false,
    maxCandidates = MAX_SINGLISH_CANDIDATES,
  } = {},
) {
  const live = transliterateSinglish(rawText, {
    finalize,
    target,
    prefixContext,
  });
  const exact =
    !finalize && live.pendingKind
      ? transliterateSinglish(rawText, {
          finalize: true,
          target,
          prefixContext,
        })
      : live;

  const { leading, core, trailing } = splitWrappedToken(rawText);
  const hasLatin = /\p{Script=Latin}/u.test(core);

  if (live.pendingKind || !hasLatin) {
    const liveCandidates =
      live.pendingKind && live.unicode
        ? [
            {
              id: `si:${live.unicode}`,
              display: live.unicode,
              value: live.output,
              unicode: live.unicode,
              kind: "sinhala",
            },
          ]
        : [];
    return {
      live,
      exact,
      candidates: liveCandidates,
      composedUnicode: live.unicode,
      composedText: live.output,
      isLatin: false,
    };
  }

  const sinhalaUnicodes = [];
  const seenUnicode = new Set();
  const pushSinhala = (coreUnicode) => {
    if (!coreUnicode || seenUnicode.has(coreUnicode)) return;
    seenUnicode.add(coreUnicode);
    sinhalaUnicodes.push(coreUnicode);
  };

  if (
    fuzzyEnabled &&
    !exact.explicitSinhala &&
    core.length >= 2 &&
    /^[A-Za-z\\]+$/u.test(core)
  ) {
    for (const hit of searchSinglishFuzzyMatches(core, { maxCandidates })) {
      pushSinhala(hit.unicode);
    }
  }

  const coreExactUnicode = exact.unicode.slice(
    leading.length,
    trailing.length ? -trailing.length : undefined,
  );
  const exactIsValidSinhala =
    coreExactUnicode.length > 0 &&
    !/[A-Za-z]/u.test(coreExactUnicode) &&
    isStrictSinhalaWord(coreExactUnicode);

  if (sinhalaUnicodes.length === 0 || exactIsValidSinhala) {
    pushSinhala(coreExactUnicode);
  }

  const primaryUnicode = `${leading}${sinhalaUnicodes[0]}${trailing}`;
  const preferLatin =
    !exact.explicitSinhala &&
    isSinglishRawWordNonSinhala(
      rawText,
      primaryUnicode,
      committedText,
      anchor,
      target,
      { ...conversionOptions, allowIncompleteCluster: !finalize },
    );

  const latinCandidate = {
    id: `latin:${rawText}`,
    display: rawText,
    value: rawText,
    unicode: rawText,
    kind: "latin",
  };

  const sinhalaCandidates = [];
  const appendSinhalaCandidate = (u) => {
    if (
      !u ||
      /[A-Za-z]/u.test(u) ||
      !isStrictSinhalaWord(u) ||
      hasBareAspiratedHalantCluster(u) ||
      hasInvalidReducedFormVirama(u, { allowTrailing: !finalize })
    ) {
      return;
    }
    const wrapped = `${leading}${u}${trailing}`;
    sinhalaCandidates.push({
      id: `si:${wrapped}`,
      display: wrapped,
      value: formatTargetSinhalaText(wrapped, target, prefixContext),
      unicode: wrapped,
      kind: "sinhala",
    });
  };
  for (const u of sinhalaUnicodes) {
    appendSinhalaCandidate(u);
  }

  const candidates = [];
  if (preferLatin) {
    candidates.push(latinCandidate);
    for (const item of sinhalaCandidates) {
      if (candidates.length >= maxCandidates) break;
      if (item.display !== rawText) candidates.push(item);
    }
  } else {
    const includeLatinFallback =
      !exact.explicitSinhala &&
      /^[A-Za-z]+$/u.test(core) &&
      hasEnglishWordForm(core);
    const sinhalaLimit = includeLatinFallback
      ? Math.max(1, maxCandidates - 1)
      : maxCandidates;

    const contextInfo =
      !finalize && !trailing && anchor > 0
        ? extractPrecedingSinhalaContext(
            committedText,
            anchor,
            target,
            conversionOptions,
          )
        : null;
    const contextWords = contextInfo?.precededBySpace
      ? contextInfo.words
      : null;

    // Prioritize up to 2 contextually expected next words matching the current
    // prefix right after Candidate #1 (works in both strict and fuzzy modes).
    if (!finalize && !trailing && contextWords?.length && sinhalaCandidates.length > 0) {
      const seed = sinhalaUnicodes[0];
      if (seed && !/[A-Za-z]/u.test(seed)) {
        const contextualHits = predictContextualPrefixWords(contextWords, seed, {
          limit: Math.min(2, Math.max(0, sinhalaLimit - 1)),
          exclude: new Set([seed]),
          allowViramaFallback: true,
        });
        if (contextualHits.length) {
          const promoted = [];
          const promotedSet = new Set();
          const addPromoted = (u) => {
            if (!u || promotedSet.has(u) || /[A-Za-z]/u.test(u) || !isStrictSinhalaWord(u)) {
              return;
            }
            promotedSet.add(u);
            const wrapped = `${leading}${u}${trailing}`;
            promoted.push({
              id: `si:${wrapped}`,
              display: wrapped,
              value: formatTargetSinhalaText(wrapped, target, prefixContext),
              unicode: wrapped,
              kind: "sinhala",
            });
          };
          addPromoted(seed);
          for (const word of contextualHits) addPromoted(word);
          for (const u of sinhalaUnicodes) addPromoted(u);
          sinhalaCandidates.length = 0;
          sinhalaCandidates.push(...promoted);
          seenUnicode.clear();
          for (const u of promotedSet) seenUnicode.add(u);
        }
      }
    }

    // Default always-on prefix predictions (active even when fuzzy matching is off),
    // boosted by preceding Sinhala word context when starting a fresh word.
    if (!finalize && !trailing && sinhalaCandidates.length < sinhalaLimit) {
      const remaining = sinhalaLimit - sinhalaCandidates.length;

      if (core.length >= 2) {
        const fuzzyPrefixes =
          fuzzyEnabled && !exact.explicitSinhala && /^[A-Za-z\\]+$/u.test(core)
            ? searchSinglishFuzzyPrefixes(core, { maxPrefixes: 3 })
            : [];

        if (fuzzyPrefixes.length) {
          const seed = sinhalaUnicodes[0];
          const allPrefixes =
            seed && !/[A-Za-z]/u.test(seed) && !fuzzyPrefixes.includes(seed)
              ? [seed, ...fuzzyPrefixes]
              : fuzzyPrefixes;
          for (const word of predictSinhalaWordsFromPrefixes(allPrefixes, {
            limit: remaining,
            exclude: seenUnicode,
            contextWords,
          })) {
            pushSinhala(word);
            appendSinhalaCandidate(word);
          }
        } else {
          const seed = sinhalaUnicodes[0];
          if (seed && !/[A-Za-z]/u.test(seed)) {
            const directPredictions = predictSinhalaWords(seed, {
              limit: remaining,
              exclude: seenUnicode,
              allowViramaFallback: true,
              contextWords,
            });
            for (const word of directPredictions) {
              pushSinhala(word);
              appendSinhalaCandidate(word);
            }
          }
        }
      }
    }

    if (sinhalaCandidates.length) {
      candidates.push(...sinhalaCandidates.slice(0, sinhalaLimit));
    } else {
      candidates.push({
        id: `si:${exact.unicode}`,
        display: exact.unicode,
        value: exact.output,
        unicode: exact.unicode,
        kind: "sinhala",
      });
    }
    if (includeLatinFallback && candidates.length < maxCandidates) {
      candidates.push(latinCandidate);
    }
  }

  const top = candidates[0];
  // Avoid mid-word Sinhala -> Latin -> Sinhala flicker when a valid Sinhala
  // prefix happens to match an English word (e.g. `shri` on the way to `shrii`,
  // `he` on the way to `heta`), while showing Latin directly for acronyms,
  // mixed-case identifiers, and tokens that cannot form Sinhala (`BSc`, `PDF`, `Zoom`, `v2.0`).
  const livePreview =
    !finalize &&
    top?.kind === "latin" &&
    isStandardEnglishCasing(core) &&
    sinhalaCandidates.length > 0
      ? sinhalaCandidates[0]
      : top;
  return {
    live,
    exact,
    candidates,
    composedUnicode: livePreview ? livePreview.unicode : live.unicode,
    composedText: livePreview ? livePreview.value : live.output,
    isLatin: livePreview ? livePreview.kind === "latin" : false,
  };
}

function syncSinglishComposition(
  comp,
  committedText,
  target,
  { fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  const built = buildSinglishCandidates(comp.rawText, {
    committedText,
    anchor: comp.anchor,
    target,
    prefixContext: comp.prefixContext,
    fuzzyEnabled,
    conversionOptions,
    finalize: false,
  });
  comp.composedUnicode = built.composedUnicode;
  comp.composedText = built.composedText;
  comp.isLatin = built.isLatin;
  comp.pendingKind = built.live.pendingKind;
  comp.explicitSinhala = built.live.explicitSinhala;
  comp.candidates = built.candidates;
  comp.activeIndex = 0;
  comp.userSelected = false;
}

export function createSinglishState() {
  return {
    composition: null,
  };
}

export function resetSinglishState(state) {
  const hadComposition = Boolean(state.composition);
  state.composition = null;
  return hadComposition;
}

export function getSinglishCompositionView(state, textLength = Infinity) {
  const comp = state.composition;
  if (!comp || !comp.composedText) return null;
  if (comp.anchor < 0 || comp.anchor > textLength) return null;
  return {
    anchor: comp.anchor,
    rawText: comp.rawText,
    composedText: comp.composedText,
    composedUnicode: comp.composedUnicode,
    isLatin: Boolean(comp.isLatin),
    explicitSinhala: comp.explicitSinhala,
  };
}

export function describeSinglishPending(state) {
  const comp = state.composition;
  if (!comp || !comp.rawText) return null;
  if (comp.pendingKind === "join") {
    return { kind: "join", label: `${comp.rawText} · ්+ZWJ`, badge: "්+ZWJ" };
  }
  if (comp.pendingKind === "repaya") {
    return { kind: "repaya", label: `${comp.rawText} · ර්‍`, badge: "ර්‍" };
  }
  if (comp.pendingKind === "escape") {
    return { kind: "escape", label: comp.rawText, badge: "\\" };
  }
  return { kind: "singlish", label: comp.rawText, badge: "" };
}

export function setSinglishCandidateIndex(state, nextIndex) {
  const comp = state.composition;
  if (!comp || !comp.candidates?.length) return { handled: false };
  const count = comp.candidates.length;
  const index = ((nextIndex % count) + count) % count;
  const selected = comp.candidates[index];
  comp.activeIndex = index;
  comp.userSelected = true;
  comp.composedText = selected.value;
  comp.composedUnicode = selected.unicode;
  comp.isLatin = selected.kind === "latin";
  return {
    handled: true,
    mode: "compose",
    caret: comp.anchor + comp.composedText.length,
  };
}

export function refreshSinglishComposition(
  state,
  committedText = "",
  { target = "unicode", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  const comp = state.composition;
  if (!comp) return { handled: false };
  syncSinglishComposition(comp, committedText, target, {
    fuzzyEnabled,
    conversionOptions,
  });
  return {
    handled: true,
    mode: "compose",
    caret: comp.anchor + comp.composedText.length,
  };
}

export function resolveSinglishCommit(
  composition,
  committedText = "",
  target = "unicode",
  options = {},
  { fuzzyEnabled = true, candidateIndex = null } = {},
) {
  if (!composition || !composition.rawText) return "";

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

  const built = buildSinglishCandidates(composition.rawText, {
    committedText,
    anchor: composition.anchor,
    target,
    prefixContext: composition.prefixContext ?? "",
    fuzzyEnabled,
    conversionOptions: options,
    finalize: true,
  });

  return built.candidates[0]?.value ?? built.exact.output;
}

export function isSinglishComposingChar(char) {
  return (
    typeof char === "string" &&
    char.length === 1 &&
    /^[\x21-\x7e]$/u.test(char) &&
    !SINGLISH_BOUNDARY_CHARS.has(char)
  );
}

export function applySinglishChar(
  committedText,
  selection,
  char,
  state,
  { target = "unicode", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  if (!char || char.length !== 1) return { handled: false };

  // Word-boundary wrappers `(` and `)` commit any active word first
  // so `(Zoom)` -> `(Zoom)` / `^Zoom&` and `(sixhala)` -> `(සිංහල)` / `^isxy,&`.
  if (SINGLISH_BOUNDARY_CHARS.has(char)) {
    const mappedBoundary = mapPunctuationChar(char, "", target);
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveSinglishCommit(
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
        suffix: mappedBoundary,
      };
    }
    return {
      handled: true,
      mode: "edit",
      edit: makeEdit(selection.start, selection.end, mappedBoundary),
    };
  }

  if (!isSinglishComposingChar(char)) {
    if (state.composition) {
      const comp = state.composition;
      const committed = resolveSinglishCommit(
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
        suffix: char,
      };
    }
    return { handled: false };
  }

  const anchor = state.composition ? state.composition.anchor : selection.start;
  const prefixContext = state.composition
    ? state.composition.prefixContext
    : anchor > 0
      ? committedText.slice(anchor - 1, anchor)
      : "";
  const nextRaw = `${state.composition?.rawText ?? ""}${char}`;
  const comp = {
    anchor,
    prefixContext,
    rawText: nextRaw,
    composedUnicode: "",
    composedText: "",
    isLatin: false,
    pendingKind: null,
    explicitSinhala: false,
    candidates: [],
    activeIndex: 0,
    userSelected: false,
  };
  syncSinglishComposition(comp, committedText, target, {
    fuzzyEnabled,
    conversionOptions,
  });
  state.composition = comp;

  return {
    handled: true,
    mode: "compose",
    caret: anchor + comp.composedText.length,
  };
}

export function applySinglishEscape(
  committedText,
  state,
  { target = "unicode", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  const comp = state.composition;
  if (!comp) return { handled: false };

  // First Escape cancels a dangling `\` / `R` prefix if present; otherwise commits.
  if (
    comp.pendingKind &&
    (comp.rawText.endsWith("\\") || comp.rawText.endsWith("R"))
  ) {
    const trimmedRaw = comp.rawText.slice(0, -1);
    if (!trimmedRaw) {
      state.composition = null;
      return { handled: true, mode: "compose", caret: comp.anchor };
    }
    comp.rawText = trimmedRaw;
    syncSinglishComposition(comp, committedText, target, {
      fuzzyEnabled,
      conversionOptions,
    });
    return {
      handled: true,
      mode: "compose",
      caret: comp.anchor + comp.composedText.length,
    };
  }

  const committed = resolveSinglishCommit(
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

export function applySinglishBackspace(
  committedText,
  selection,
  state,
  { target = "unicode", fuzzyEnabled = true, conversionOptions = {} } = {},
) {
  if (state.composition) {
    const comp = state.composition;
    const nextRaw = comp.rawText.slice(0, -1);
    if (!nextRaw) {
      state.composition = null;
      return { handled: true, mode: "compose", caret: comp.anchor };
    }
    comp.rawText = nextRaw;
    syncSinglishComposition(comp, committedText, target, {
      fuzzyEnabled,
      conversionOptions,
    });
    return {
      handled: true,
      mode: "compose",
      caret: comp.anchor + comp.composedText.length,
    };
  }

  if (selection.start !== selection.end || selection.start === 0) {
    return { handled: false };
  }

  const before = committedText.slice(0, selection.start);
  const cluster =
    target === "unicode"
      ? extractTrailingUnicodeCluster(before)
      : extractTrailingFmCluster(before);
  if (!cluster || cluster.isBarePrebase) {
    return { handled: false };
  }

  const nextUnicode = stripLastLogicalInputStep(cluster.unicode);
  if (nextUnicode === null) {
    return { handled: false };
  }

  const replacement =
    target === "unicode"
      ? nextUnicode === "ෙෙ"
        ? "ෙ"
        : nextUnicode
      : nextUnicode === "ෙ"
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
