import assert from "node:assert/strict";
import { SINHALA_CONJUNCT_CATEGORIES } from "../../src/features/tools/sinhala/utils/conjuncts.js";
import { hasEnglishWordForm } from "../../src/features/tools/sinhala/utils/lexicon.js";
import {
  FM_ABHAYA_DERIVED_MAPPINGS,
  FM_ABHAYA_MAPPINGS,
  fmToUnicode,
  fmToUnicodePreservingNonSinhala,
  fmToUnicodeSegments,
  unicodeToFm,
  unicodeToFmPreservingNonSinhala,
  unicodeToFmSegments,
} from "../../src/features/tools/sinhala/utils/converter.js";
import {
  analyzeSinhalaTextEncoding,
  detectSinhalaEncoding,
} from "../../src/features/tools/sinhala/utils/detect-encoding.js";
import {
  applyCompositionOverlay,
  convertFmWithImeComposition,
  segmentFmWithImeComposition,
} from "../../src/features/tools/sinhala/utils/ime-shared.js";
import { searchSinhalaUnicodeFuzzyMatches } from "../../src/features/tools/sinhala/utils/sinhala-fuzzy.js";
import {
  buildNextWordState,
  extractPrecedingSinhalaContext,
  moveNextWordCandidate,
  resolveNextWordInsertion,
} from "../../src/features/tools/sinhala/utils/sinhala-next-word.js";
import {
  getSinhalaWordRank,
  hasSinhalaPrefix,
  predictNextSinhalaWords,
  predictSinhalaWords,
} from "../../src/features/tools/sinhala/utils/sinhala-predictions.js";
import { searchSinglishFuzzyMatches } from "../../src/features/tools/sinhala/utils/singlish-fuzzy.js";
import {
  applySinglishBackspace,
  applySinglishChar,
  applySinglishEscape,
  buildSinglishCandidates,
  createSinglishState,
  describeSinglishPending,
  getSinglishCompositionView,
  isSinglishComposingChar,
  resetSinglishState,
  resolveSinglishCommit,
  setSinglishCandidateIndex,
  transliterateSinglish,
} from "../../src/features/tools/sinhala/utils/singlish-ime.js";
import {
  applyWijesekaraAction,
  applyWijesekaraBackspace,
  createWijesekaraState,
  describeWijesekaraPending,
  getWijesekaraCandidates,
  getWijesekaraCompositionView,
  resetWijesekaraState,
  resolveMobileCharToKeyEvent,
  resolveWijesekaraCommit,
  resolveWijesekaraKey,
  setWijesekaraCandidateIndex,
} from "../../src/features/tools/sinhala/utils/wijesekara-ime.js";
import {
  WIJESEKARA_KEYBOARD_ROWS,
  WIJESEKARA_KEYMAP,
} from "../../src/features/tools/sinhala/utils/wijesekara-keymap.js";

const explicitFmForms = new Map(
  FM_ABHAYA_MAPPINGS.map(({ unicode, legacy }) => [unicode, legacy]),
);
const standaloneConjunctFallbacks = new Map([
  ["ක්‍", "la"],
  ["න්‍", "ka"],
  ["ත්‍", ";a"],
]);
for (const { unicode: base, legacy: baseLegacy } of FM_ABHAYA_MAPPINGS) {
  if (
    base === "ර" ||
    Array.from(base).length !== 1 ||
    !/[\u0d9a-\u0dc6]/u.test(base)
  )
    continue;
  for (const [sign, prefix, ending] of [
    ["ි", "", "s"],
    ["ී", "", "S"],
    ["ේ", "f", "a"],
  ]) {
    const core = explicitFmForms.get(base + sign);
    if (!core || core === prefix + baseLegacy + ending) continue;
    for (const [reduced, suffix] of [
      ["්‍ය", "H"],
      ["්‍ර", "%"],
    ]) {
      const unicode = base + reduced + sign;
      const legacy = explicitFmForms.get(unicode) ?? core + suffix;
      assert.equal(
        unicodeToFm(unicode),
        legacy,
        `${unicode}: dedicated vowel core must precede reduced suffix`,
      );
      assert.equal(
        fmToUnicode(legacy),
        unicode,
        `${legacy}: dedicated reduced-vowel core must decode as one cluster`,
      );
      assert.equal(
        fmToUnicodePreservingNonSinhala(legacy),
        unicode,
        `${legacy}: mixed reduced-vowel decoding`,
      );
    }
  }
}

for (const { unicode, legacy } of FM_ABHAYA_MAPPINGS) {
  if (!unicode.startsWith("ඳ")) {
    assert.equal(
      unicodeToFm(unicode),
      standaloneConjunctFallbacks.get(unicode) ?? legacy,
      `Unicode -> FM mismatch for ${JSON.stringify(unicode)}`,
    );
  }
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    `FM -> Unicode mismatch for ${JSON.stringify(legacy)}`,
  );
}

for (const { unicode, legacy } of FM_ABHAYA_DERIVED_MAPPINGS) {
  const normalizedUnicode = unicode
    .replace(
      /(?<![්\u0dcf-\u0ddf\u0df2-\u0df3])ෝ(?![්\u0dcf-\u0ddf\u0df2-\u0df3])/gu,
      "ෝ",
    )
    .replace(
      /(?<![්\u0dcf-\u0ddf\u0df2-\u0df3])ො(?![්\u0dcf-\u0ddf\u0df2-\u0df3])/gu,
      "ො",
    );
  assert.equal(
    fmToUnicode(legacy),
    normalizedUnicode,
    `derived FM decode: ${legacy}`,
  );
  assert.equal(
    fmToUnicode(unicodeToFm(unicode)),
    normalizedUnicode,
    `derived Unicode round trip: ${unicode}`,
  );
  assert.equal(
    legacy.includes("\u200d"),
    false,
    "legacy output must not contain ZWJ",
  );
  assert.equal(
    Array.from(legacy).some((character) => {
      const cp = character.codePointAt(0);
      return cp >= 0xff00 && cp <= 0xffef;
    }),
    false,
    "legacy output must not contain temporary fullwidth placeholders",
  );
}

assert.ok(
  FM_ABHAYA_DERIVED_MAPPINGS.filter(({ shapeTargets }) => shapeTargets)
    .length >= 1481,
  "all dedicated vowel-ending combinations must retain their shaped core",
);
assert.equal(
  FM_ABHAYA_DERIVED_MAPPINGS.some(({ legacy }) =>
    /[=+][qQ]|[qQ][=+]/u.test(legacy),
  ),
  false,
  "dedicated u/uu endings must not be combined with generic q/Q endings",
);

const cases = [
  ["ගු", ".="],
  ["තු", ";="],
  ["කූ", "l+"],
  ["කි", "ls"],
  ["ක්‍රි", "l%s"],
  ["ක්‍රී", "l%S"],
  ["ට්‍රි", "á%"],
  ["ට්‍රී", "à%"],
  ["ට්‍රේ", "fÜ%"],
  ["ක්‍ර්", "l%a"],
  ["ගෙු", "f.="],
  ["ගෙූ", "f.+"],
  ["කෙු", "fl="],
  ["තෙූ", "f;+"],
  ["දෙු", "fÿ"],
  ["රෙූ", "frE"],
  ["ලෙු", "f¨"],
  ["ළෙු", "f¿"],
  ["ළූ", "¿E"],
  ["ඛෙි", "fÅ"],
  ["ඛෙී", "fÇ"],
  ["ඛේා", "fÄd"],
  ["රෙැ", "f/"],
  ["රෙෑ", "f?"],
  ["ඟෛ", "ffÕ"],
  ["ඟෙෝ", "ffÕda"],
  ["කෙ", "fl"],
  ["කො", "fld"],
  ["ඛෙ", "fL"],
  ["ඪේ", "fVa"],
  ["ඬො", "f~d"],
  ["ලු", "¨"],
  ["ඪී", "Ð"],
  ["ඞ්", "Ù"],
  ["ඡි", "ý"],
  ["ඤූ", "ü"],
  ["ඪි", "Î"],
  ["ඎ", "RD"],
  ["ඏ", "Ì"],
  ["ද්‍ව", "„"],
  ["ද්‍ධ", "Š"],
  ["ද්‍ධි", "‹"],
  ["ද්‍වි", "‰"],
  ["ෆේ", "f*a"],
  ["ක්‍ව", "Cj"],
  ["ක්‍ෂ", "CI"],
  ["ත්‍ථ", "F:"],
  ["ත්‍ව", "Fj"],
  ["න්‍ථ", "J:"],
  ["න්‍ද", "Jo"],
  ["න්‍ධ", "JO"],
  ["න්‍ව", "Jj"],
  ["න්‍වි", "Jú"],
  ["ක්‍ෂ්‍යෙ", "fCIH"],
  ["(", "^"],
  [")", "&"],
  ["‘", "z"],
  ["’", "Z"],
  ["“", "—"],
  ["”", "˜"],
];

for (const [unicode, legacy] of cases) {
  assert.equal(unicodeToFm(unicode), legacy, `${unicode} -> ${legacy}`);
  assert.equal(fmToUnicode(legacy), unicode, `${legacy} -> ${unicode}`);
}

const noncanonicalLegacyCases = [
  ["\\", "ඳා"],
  ["œ", "\u0dca\u200d\u0dba\u0dbb\u0dca\u200d"],
  ["`.", "ඟ"],
  ["`c", "ඦ"],
  ["`v", "ඬ"],
  ["`o", "ඳ"],
  ["`j", "ද්‍ව"],
  ["`O", "ද්‍ධ"],
  ["`G", "ට්‍ඨ"],
  ["f`.", "ඟෙ"],
  ["`.s", "ඟි"],
  ["µ", "ද්‍ය"],
  ["μ", "ද්‍ය"],
  [")", "*"],
  ["_", "ර්‍"],
  ["–", "ර්‍"],
  ["‘", "ි"],
  ["’", "ී"],
  ["ls%", "ක්‍රි"],
  ["lS%", "ක්‍රී"],
  [";s%", "ත්‍රි"],
  [";S%", "ත්‍රී"],
  ["la%", "ක්‍ර්"],
  ["lA%", "ක්‍ර්"],
  [";a%", "ත්‍ර්"],
  [";A%", "ත්‍ර්"],
];

for (const [legacy, unicode] of noncanonicalLegacyCases) {
  assert.equal(fmToUnicode(legacy), unicode, `${legacy} -> ${unicode}`);
}

assert.equal(unicodeToFm("ර්‍ය"), "©");
assert.equal(unicodeToFm("ද්‍ය"), "oH");
assert.equal(unicodeToFm("ද්‍ය", { compactDaForms: true }), "µ");
assert.equal(fmToUnicode("µ"), "ද්‍ය");
assert.equal(fmToUnicode("μ"), "ද්‍ය");
assert.equal(unicodeToFm("‐"), "-");
assert.equal(fmToUnicode("- ‐"), "- -");
assert.equal(unicodeToFm("*"), ")");
assert.equal(fmToUnicode(")"), "*");
assert.equal(unicodeToFm("ෆ"), "*");
assert.equal(fmToUnicode("*"), "ෆ");
assert.equal(unicodeToFm("ඟ"), "Õ");
assert.equal(unicodeToFm("ඐ ඦ"), "Ï `c");
assert.equal(fmToUnicode("Ï `c"), "ඐ ඦ");
assert.equal(unicodeToFm("දා දැ"), "od oe");
assert.equal(unicodeToFm("ඤා ඥා"), "[d {d");
assert.equal(unicodeToFm("ඤා ඥා", { compactDaForms: true }), "Ø ×");
assert.equal(fmToUnicode("Ø ×"), "ඤා ඥා");
assert.equal(
  unicodeToFm("දු දූ න්‍දු න්‍දූ න්දු න්දූ"),
  "ÿ ¥ Jÿ J¥ kaÿ ka¥",
  "Da u/uu endings must use the dedicated FM Abhaya slots",
);
assert.equal(
  unicodeToFm("න්‍දු න්‍දූ", { compactDaForms: true }),
  "Jÿ J¥",
  "compact mode must preserve the dedicated Da u/uu endings",
);
assert.equal(
  unicodeToFm("ඳි ඳී ඳු ඳූ න්‍දි න්‍දී න්‍දු න්‍දූ"),
  "¢ £ ÷ ª Jos JoS Jÿ J¥",
  "i/ii/u/uu endings must not be controlled by compact Da mode",
);
assert.equal(
  unicodeToFm("ඳි ඳී ඳු ඳූ න්‍දි න්‍දී න්‍දු න්‍දූ", {
    compactDaForms: true,
  }),
  "¢ £ ÷ ª Jos JoS Jÿ J¥",
  "compact Da mode must leave i/ii/u/uu endings unchanged",
);
assert.equal(fmToUnicode("Jÿ J¥"), "න්‍දු න්‍දූ");
assert.equal(
  FM_ABHAYA_DERIVED_MAPPINGS.some(({ legacy }) =>
    ["Joq", "JoQ"].includes(legacy),
  ),
  false,
  "generic q/Q endings must not be generated for joined Nda",
);
assert.equal(
  unicodeToFm(
    "දා දැ ඳ ඳා ඳැ ඳෑ ඳි ඳී ඳු ඳූ ඳෙ ඳේ ඳෛ ඳො ඳෝ ඳෞ න්‍ද න්‍දා න්‍දැ න්‍දි න්‍දු න්‍දූ න්‍දෙ න්‍දේ න්‍දො න්‍දෝ ද්‍ය",
    { compactDaForms: true },
  ),
  "Þ ± | \\ ƒ |E ¢ £ ÷ ª fË f|a ff| f\\ f\\a f|! ‡ ˆ ‡e Jos Jÿ J¥ f‡ f‡a fˆ fˆa µ",
  "compact Da forms must use every dedicated FM slot",
);
assert.equal(
  unicodeToFm(
    "ඳ ඳා ඳැ ඳෑ ඳි ඳී ඳු ඳූ ඳෙ ඳේ ඳෛ ඳො ඳෝ ඳෞ න්‍ද න්‍දා න්‍දැ න්‍දි න්‍දු න්‍දූ න්‍දෙ න්‍දේ න්‍දො න්‍දෝ ද්‍ය",
  ),
  "| |d |e |E ¢ £ ÷ ª f| f|a ff| f|d f|da f|! Jo Jod Joe Jos Jÿ J¥ fJo fJoa fJod fJoda oH",
  "default Da forms must remain compositional",
);
assert.equal(unicodeToFm("ඳ"), "|");
assert.equal(unicodeToFm("ඳ", { compactDaForms: true }), "|");
assert.equal(unicodeToFm("ඳා ඳැ ඳි ඳු ඳො"), "|d |e ¢ ÷ f|d");
assert.equal(unicodeToFm("ඳු ඳූ"), "÷ ª");
assert.equal(unicodeToFm("ඳු ඳූ", { compactDaForms: true }), "÷ ª");
assert.equal(
  unicodeToFm("ක්‍ෂ ත්‍ථ", { preserveConjuncts: false }),
  "laI ;a:",
  "disabled conjunct preservation must emit decomposed FM sequences",
);
assert.equal(
  unicodeToFm("්‍රු ්‍රූ ද්‍රු ද්‍රූ ක්‍රු ක්‍රූ ත්‍රු ත්‍රූ"),
  "%e %E øe øE l%e l%E ;%e ;%E",
  "rakar u/uu forms must use the shared legacy ae/aae endings",
);
assert.equal(
  fmToUnicode("%e %E øe øE l%e l%E ;%e ;%E"),
  "්‍රැ ්‍රෑ ද්‍රැ ද්‍රෑ ක්‍රැ ක්‍රෑ ත්‍රැ ත්‍රෑ",
  "shared legacy endings must retain their canonical ae/aae reverse reading",
);
assert.equal(unicodeToFm("ක්‍රු ක්‍රූ ක්‍රැ ක්‍රෑ"), "l%e l%E l%e l%E");
assert.equal(
  unicodeToFm("ක්‍රු ක්‍රූ", { preserveRakaransaya: false }),
  "lare larE",
);
assert.equal(
  fmToUnicode("are arE oare oarE lare larE ;are ;arE"),
  "්‍රු ්‍රූ ද්‍රු ද්‍රූ ක්‍රු ක්‍රූ ත්‍රු ත්‍රූ",
  "non-ligated Legacy rakar u/uu components must restore joined Unicode",
);
assert.equal(
  unicodeToFm("ත්‍රෙු ත්‍රෙූ ක්‍රෙු ක්‍රෙූ"),
  "f;%e f;%E fl%e fl%E",
  "stacked rakar u/uu forms must also use shared legacy endings",
);
assert.equal(
  fmToUnicode(";afre ;afrE lafre lafrE"),
  "ත්‍රෙු ත්‍රෙූ ක්‍රෙු ක්‍රෙූ",
  "stacked non-ligated components must restore joined Unicode rakar forms",
);
for (const leadingSign of [
  "",
  "ා",
  "ැ",
  "ෑ",
  "ි",
  "ී",
  "ෘ",
  "ෲ",
  "ෙ",
  "ේ",
  "ෛ",
  "ො",
  "ෝ",
  "ෞ",
  "ෟ",
]) {
  for (const finalSign of ["ු", "ූ"]) {
    const joined = `ත්‍ර${leadingSign}${finalSign}`;
    const shared = `ත්‍ර${leadingSign}${finalSign === "ු" ? "ැ" : "ෑ"}`;
    const legacy = unicodeToFm(joined);
    assert.equal(
      legacy,
      unicodeToFm(shared),
      `${joined} must encode like its shared ae/aae spelling`,
    );
    assert.equal(
      /%[qQ]/u.test(legacy),
      false,
      `${joined} must not use a post-rakar q/Q sequence`,
    );
    const reverse = shared
      .replaceAll("ෝ", "ෝ")
      .replaceAll("ො", "ො")
      .replaceAll("ෞ", "ෞ");
    assert.equal(
      fmToUnicode(legacy),
      reverse,
      `${legacy} must use the unambiguous ae/aae reading`,
    );
  }
}
assert.equal(
  fmToUnicode("l%q l%Q ;%q ;%Q"),
  "l%q l%Q ;%q ;%Q",
  "invalid post-rakar q/Q sequences must remain unchanged",
);
assert.equal(
  fmToUnicode("CI F:", { preserveConjuncts: false }),
  "ක්ෂ ත්ථ",
  "disabled conjunct preservation must omit Sinhala ZWJ characters",
);
assert.equal(
  unicodeToFm("👩‍💻 ක්‍ෂ", { preserveConjuncts: false }),
  "👩‍💻 laI",
  "conjunct decomposition must preserve non-Sinhala ZWJ sequences",
);
assert.equal(
  unicodeToFm("්‍රී ක්‍රී ත්‍රී ්‍ය ර්‍ක", { preserveConjuncts: false }),
  "%S l%S ;%S H l_",
  "standard yansaya, rakaransaya and repaya forms must remain joined",
);
assert.equal(
  unicodeToFm("ක්ෂ ත්ථ න්ද", { normalizeConjuncts: true }),
  "CI F: Jo",
  "normalization must encode recognized decomposed clusters as conjuncts",
);
assert.equal(
  fmToUnicode("laI ;a: kao", { normalizeConjuncts: true }),
  "ක්‍ෂ ත්‍ථ න්‍ද",
  "normalization must emit joined Unicode conjuncts",
);
assert.equal(
  unicodeToFm("ක්ෂ ක්‍ෂ ක්‍රී", {
    preserveConjuncts: false,
    normalizeConjuncts: true,
  }),
  "CI CI l%S",
  "normalization must take priority without changing standard rakaransaya",
);
assert.equal(unicodeToFm("්‍යර්‍ ර්‍ත ර්‍බ ර්‍ම"), "œ ;_ n– u–");
assert.equal(fmToUnicode("œ ;_ n– u–"), "්‍යර්‍ ර්‍ත ර්‍බ ර්‍ම");
const tallRepayaBases = new Set(Array.from("ඛචඡජඣටඨඩඪණඬථධඵබමඹරව"));
for (const base of [
  ...new Set(
    FM_ABHAYA_MAPPINGS.map(({ unicode }) => unicode).filter(
      (unicode) =>
        Array.from(unicode).length === 1 && unicode >= "ක" && unicode <= "ෆ",
    ),
  ),
]) {
  const unicode = `ර්‍${base}`;
  const legacy = unicodeToFm(unicode);
  assert.equal(
    /^[_–]/u.test(legacy),
    false,
    `${unicode} must place its Legacy consonant before the repaya mark`,
  );
  if (base !== "ණ" && base !== "ය") {
    assert.equal(
      legacy.at(-1),
      tallRepayaBases.has(base) ? "–" : "_",
      `${unicode} must use the reph height of its consonant`,
    );
  }
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    `${legacy} must restore ${unicode}`,
  );

  const yansaya = `${unicode}්‍ය`;
  const baseLegacy = unicodeToFm(base);
  assert.equal(unicodeToFm(yansaya), `${baseLegacy}œ`);
  assert.equal(fmToUnicode(`${baseLegacy}œ`), yansaya);
  assert.equal(fmToUnicode(`${baseLegacy}H_`), yansaya);
}
assert.equal(unicodeToFm("ර්‍ය්‍ය"), "hœ");
assert.equal(fmToUnicode("hH_"), "ර්‍ය්‍ය");
assert.equal(fmToUnicode("H_"), "්‍යර්‍");
assert.equal(unicodeToFm("ර්‍ක", { preserveRepaya: false }), "¾l");
assert.equal(fmToUnicode("l_", { preserveRepaya: false }), "ර්ක");
assert.equal(fmToUnicode("hœ", { preserveRepaya: false }), "ර්ය්‍ය");
assert.equal(unicodeToFm("ක්‍ය", { preserveYansaya: false }), "lah");
assert.equal(fmToUnicode("lH", { preserveYansaya: false }), "ක්ය");
assert.equal(unicodeToFm("ක්‍ර", { preserveRakaransaya: false }), "lar");
assert.equal(fmToUnicode("l%", { preserveRakaransaya: false }), "ක්ර");
assert.equal(
  unicodeToFm("ර්‍ක ක්‍ය ක්‍ර", {
    preserveRepaya: false,
    preserveRakaransaya: false,
  }),
  "¾l lH lar",
  "reduced forms must be independently configurable",
);
assert.equal(
  unicodeToFm("ක්‍ය ක්‍ර", { preserveConjuncts: false }),
  "lH l%",
  "yansaya and rakaransaya remain reduced independently of ligated conjuncts",
);
assert.equal(
  unicodeToFm("ද‍්ධ", { normalizeConjuncts: true }),
  "Š",
  "unifying classified touching forms must use the available FM ligature",
);
assert.equal(
  unicodeToFm("ද‍්ධ"),
  "oaO",
  "preserving touching forms must keep the FM split fallback",
);
for (const pairs of Object.values(SINHALA_CONJUNCT_CATEGORIES)) {
  for (const pair of pairs) {
    for (const source of [
      pair.plain,
      pair.touching,
      pair.blocked,
      pair.joined,
    ]) {
      for (const sign of ["", "ා", "ි", "ෙ", "ේ", "ො", "ෝ", "ෞ"]) {
        const options = { normalizeConjuncts: true };
        const legacy = unicodeToFm(source + sign, options);
        const target = pair.unicode + sign;
        assert.equal(
          fmToUnicode(legacy, options),
          target,
          `${source + sign}: classified normalization`,
        );
        assert.equal(
          fmToUnicodePreservingNonSinhala(legacy, options),
          target,
          `${legacy}: mixed classified normalization`,
        );
      }
    }
  }
}
for (const text of ["“ඤ්‍ච”", "“ඤ්‍ඡො”", "“ණ්‍ඩ”"]) {
  const options = { normalizeConjuncts: true };
  assert.equal(
    fmToUnicodePreservingNonSinhala(unicodeToFm(text, options), options),
    text,
  );
}
assert.equal(
  unicodeToFm("ට්‍ඨ"),
  "`G",
  "an existing FM cluster alias must encode its base as well as its vowels",
);
assert.equal(
  unicodeToFm("ඤ්‍ච ඤ්‍ජ ඤ්‍ඡ ට්‍ඨ ණ්‍ඩ ද්‍ධ ද්‍ව ම්‍බ ඟ"),
  "`p `c `P `G `v Š „ U Õ",
  "all rare FM forms must use their existing glyph slots or braid combinations",
);
assert.equal(
  fmToUnicode("`c `v U Õ"),
  "ඦ ඬ ඹ ඟ",
  "shared codes retain their default prenasalized readings",
);
const commonOnly = {
  conjunctForms: { common: "normalize", rare: "decompose" },
};
const rareOnly = { conjunctForms: { common: "decompose", rare: "normalize" } };
const neitherJoined = {
  conjunctForms: { common: "decompose", rare: "decompose" },
};
const touchingOnly = { ...neitherJoined, touchingConjuncts: true };
for (const [source, legacy] of standaloneConjunctFallbacks) {
  const normal = source.slice(0, -1);
  for (const options of [
    {},
    neitherJoined,
    commonOnly,
    rareOnly,
    touchingOnly,
    { normalizeConjuncts: true },
    { compactDaForms: true },
  ]) {
    for (const suffix of ["", " ", "\n", ".", " English"]) {
      assert.equal(
        unicodeToFm(source + suffix, options),
        unicodeToFm(normal + suffix, options),
        "standalone halant must not select an open conjunct component",
      );
      assert.equal(
        unicodeToFmPreservingNonSinhala(source + suffix, options),
        unicodeToFmPreservingNonSinhala(normal + suffix, options),
      );
    }
    assert.equal(unicodeToFm(source, options), legacy);
    assert.equal(unicodeToFm(normal, options), legacy);
    assert.equal(
      unicodeToFm(source + "ක", options),
      unicodeToFm(normal + "ක", options),
      "an unsupported cluster must use ordinary letters instead of an open component",
    );
  }
}
assert.equal(
  fmToUnicode("iaiau iakaj", touchingOnly),
  "ස‍්ස‍්ම ස‍්න‍්ව",
  "touching chains must handle overlapping pairs",
);
assert.equal(fmToUnicode("CI Š", touchingOnly), "ක‍්ෂ ද‍්ධ");
assert.equal(
  fmToUnicode("CI Š", { ...commonOnly, touchingConjuncts: true }),
  "ක්‍ෂ ද‍්ධ",
);
assert.equal(
  fmToUnicode("CI Š", { ...rareOnly, touchingConjuncts: true }),
  "ක‍්ෂ ද්‍ධ",
);
assert.equal(
  unicodeToFm("ක්‍ෂ ද්‍ධ", touchingOnly),
  "laI oaO",
  "legacy touching forms must use split letters",
);
assert.equal(unicodeToFm("ක‍්ෂ ද‍්ධ", neitherJoined), "laI oaO");
assert.equal(
  fmToUnicode("lH l% l_", { ...touchingOnly, normalizeReducedForms: true }),
  "ක්‍ය ක්‍ර ර්‍ක",
  "touching normalization must respect independently enabled reduced forms",
);
const paliVowels = { removePaliHalForms: true };
assert.equal(
  fmToUnicode(unicodeToFm("ඒ ඕ කේ කෝ කේ කෝ ක්"), paliVowels),
  "එ ඔ කෙ කො කෙ කො ක්",
  "Pali hal removal must change long e/o vowels only, including decomposed signs",
);
assert.equal(unicodeToFm("ඒ ඕ කේ කෝ", paliVowels), unicodeToFm("එ ඔ කෙ කො"));
assert.equal(
  fmToUnicode(unicodeToFm("ඒ ඕ කේ කෝ")),
  "ඒ ඕ කේ කෝ",
  "Pali spelling remains opt-in",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala("English නමෝතස්ස භගවතෝ 2026", paliVowels),
    { ...touchingOnly, ...paliVowels },
  ),
  "English නමොතස‍්ස භගවතො 2026",
);
for (const pair of Object.values(SINHALA_CONJUNCT_CATEGORIES).flat()) {
  for (const source of [pair.plain, pair.touching, pair.blocked, pair.joined]) {
    for (const sign of ["", "ා", "ි", "ෙ", "ේ", "ො", "ෝ", "ෞ"]) {
      const legacy = unicodeToFm(source + sign, touchingOnly);
      assert.equal(fmToUnicode(legacy, touchingOnly), pair.touching + sign);
      assert.equal(
        fmToUnicodePreservingNonSinhala(legacy, touchingOnly),
        pair.touching + sign,
      );
    }
  }
}
assert.equal(unicodeToFm("ට්‍රේ"), "fÜ%");
assert.equal(
  fmToUnicode("fg%a fga% fÜ%").normalize("NFC"),
  "ට්‍රේ ට්‍රේ ට්‍රේ",
  "old generic spellings remain accepted",
);
assert.equal(unicodeToFm("ක්ෂ ද්ධ ඤ්ජ ම්බ", commonOnly), "CI oaO [ac ïn");
assert.equal(unicodeToFm("ක්ෂ ද්ධ ඤ්ජ ම්බ", rareOnly), "laI Š `c U");
assert.equal(fmToUnicode("CI Š `c U", commonOnly), "ක්‍ෂ ද්ධ ඦ ඹ");
assert.equal(fmToUnicode("CI Š `c U", rareOnly), "ක්ෂ ද්‍ධ ඤ්‍ජ ම්‍බ");
assert.equal(fmToUnicode("CI Š `p `P", neitherJoined), "ක්ෂ ද්ධ ඤ්ච ඤ්ඡ");
assert.equal(
  fmToUnicode("`c `v U", { normalizeConjuncts: true }),
  "ඤ්‍ජ ණ්‍ඩ ම්‍බ",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("CI Š `c U", rareOnly),
  "ක්ෂ ද්‍ධ ඤ්‍ජ ම්‍බ",
);
assert.equal(unicodeToFm("ඞ්ග", commonOnly), "Ù.");
assert.equal(unicodeToFm("ඞ්ග", rareOnly), "Õ");
assert.equal(
  unicodeToFm("ක්‍ය ක්‍ර ර්‍ක", neitherJoined),
  "lH l% l_",
  "category choices must not change reduced forms",
);
assert.equal(
  unicodeToFm("බ‍්භ", rareOnly),
  "íN",
  "unclassified touching letters remain separated",
);
assert.equal(unicodeToFm("ඞ්ග", { normalizeConjuncts: true }), "Õ");
assert.equal(
  unicodeToFm("ඞ්ග"),
  "Ù.",
  "the prenasalized substitution must require explicit normalization",
);
assert.equal(
  fmToUnicode(unicodeToFm("න්ද්ව්", { normalizeConjuncts: true }), {
    normalizeConjuncts: true,
  }),
  "න්‍ද්‍ව්",
  "overlapping consonant pairs must all normalize",
);
assert.equal(
  unicodeToFm("අර්ත්ථ ආර්ය්ය න්යාය බ්රූ", {
    normalizeConjuncts: true,
    normalizeReducedForms: true,
  }),
  "wF:– wdhœ kHdh n%E",
  "custom reduced forms must compose reph, yansaya and rakaransaya",
);
assert.equal(
  unicodeToFm("අර‍්ත්‍ථ ආර‍්ය‍්ය න‍්යාය බ‍්රූ", {
    normalizeConjuncts: true,
    normalizeReducedForms: true,
  }),
  "wF:– wdhœ kHdh n%E",
  "touching reduced forms must normalize before the FM split fallback",
);
assert.equal(
  fmToUnicode(
    unicodeToFm("අර්ත්ථ ආර්ය්ය න්යාය බ්රූ", {
      normalizeConjuncts: true,
      normalizeReducedForms: true,
      preserveYansaya: false,
    }),
    {
      normalizeConjuncts: true,
      normalizeReducedForms: true,
      preserveYansaya: false,
    },
  ),
  "අර්‍ත්‍ථ ආර්‍ය්ය න්යාය බ්‍රෑ",
  "expanding yansaya must preserve an independently enabled reph",
);
assert.equal(fmToUnicode("oaO"), "ද්ධ");
assert.equal(unicodeToFm("දො දො"), "fod fod");
assert.equal(unicodeToFm("දො දො", { compactDaForms: true }), "fÞ fÞ");
assert.equal(fmToUnicode("`"), "`");
assert.equal(
  fmToUnicode("Co"),
  "ක්‍ද",
  "the braid must change the complete visual core, not the unbraided spelling",
);
for (const [legacy, unicode] of [
  ["`Co", "ඤ"],
  ["`CÞ", "ඤා"],
  ["`C±", "ඤැ"],
  ["`CÈ", "ඤි"],
  ["`C§", "ඤී"],
  ["`Cÿ", "ඤු"],
  ["`C¥", "ඤූ"],
  ["`Ñ", "ඤ්‍චි"],
  ["`Ö", "ඤ්‍චී"],
  ["`É", "ඤ්‍ච්"],
  ["`ý", "ඤ්‍ඡි"],
  ["`Â", "ඤ්‍ඡී"],
  ["`þ", "ඤ්‍ඡ්"],
  ["`ð", "ඦි"],
  ["`Ô", "ඦී"],
  ["`Ê", "ඦ්"],
  ["`ä", "ඬි"],
  ["`ã", "ඬී"],
  ["`â", "ඬ්"],
  ["`À", "ට්‍ඨි"],
  ["`Á", "ට්‍ඨී"],
  ["`ú", "ද්‍වි"],
  ["`ù", "ද්‍වී"],
  ["`ê", "ද්‍ධි"],
  ["`ë", "ද්‍ධී"],
  ["`è", "ද්‍ධ්"],
  ["f`CÞ", "ඤො"],
  ["f`CÞa", "ඤෝ"],
  ["f`Cÿ", "ඤෙු"],
  ["f`C¥", "ඤෙූ"],
  ["f`CÈ", "ඤෙි"],
  ["f`Ê", "ඦේ"],
  ["f`É", "ඤ්‍චේ"],
]) {
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    `${legacy}: dedicated braided visual alternate`,
  );
  assert.equal(fmToUnicodePreservingNonSinhala(legacy), unicode);
  assert.equal(fmToUnicodePreservingNonSinhala(`^${legacy}&`), `(${unicode})`);
  assert.equal(detectSinhalaEncoding(legacy), "legacy");
}
for (const [sign, prefix, suffix, canonical] of [
  ["", "", "", "["],
  ["ා", "", "d", "[d"],
  ["ැ", "", "e", "[e"],
  ["ෑ", "", "E", "[E"],
  ["ි", "", "s", "[s"],
  ["ී", "", "S", "[S"],
  ["ු", "", "q", "û"],
  ["ූ", "", "Q", "ü"],
  ["ෘ", "", "D", "[D"],
  ["ෲ", "", "DD", "[DD"],
  ["ෙ", "f", "", "f["],
  ["ේ", "f", "a", "f[a"],
  ["ෛ", "ff", "", "ff["],
  ["ො", "f", "d", "f[d"],
  ["ෝ", "f", "da", "f[da"],
  ["ෞ", "f", "!", "f[!"],
  ["්", "", "a", "[a"],
]) {
  const legacy = prefix + "`Co" + suffix;
  assert.equal(fmToUnicode(legacy), "ඤ" + sign);
  assert.equal(fmToUnicodePreservingNonSinhala(legacy), "ඤ" + sign);
  assert.equal(
    unicodeToFm("ඤ" + sign),
    canonical,
    "new input aliases must preserve dedicated output slots",
  );
}
assert.equal(
  fmToUnicode("`ð `ä", { normalizeConjuncts: true }),
  "ඤ්‍ජි ණ්‍ඩි",
  "braided alternates must obey the rare-conjunct reading option",
);
assert.equal(unicodeToFm("ඤා", { compactDaForms: true }), "Ø");
assert.equal(
  fmToUnicode("`l"),
  "`ක",
  "an unrecognized braid combination must not acquire an invented letter mapping",
);
assert.equal(fmToUnicode("f`.d"), "ඟො");
assert.equal(fmToUnicode("ff`.d"), "ඟෛා");
assert.equal(unicodeToFm("ඟෛා"), "ffÕd");
assert.equal(
  fmToUnicode("`Þ `± `È `§ `ÿ `¥"),
  "ඳා ඳැ ඳි ඳී ඳු ඳූ",
  "the universal braid must support every dedicated Da vowel slot",
);
assert.equal(
  fmToUnicode("f`Þ f`± f`È f`§ f`ÿ f`¥"),
  "ඳො ඳෙැ ඳෙි ඳෙී ඳෙු ඳෙූ",
  "prebase vowels must remain outside every dedicated braided Nda slot",
);
for (const [legacy, unicode] of [
  ["`M", "ළු"],
  ["`ME", "ළූ"],
  ["f`M", "ළෙු"],
  ["f`ME", "ළෙූ"],
  ["l`M", "කළු"],
  ["l`ME", "කළූ"],
  ["`MKq", "ළුණු"],
  ["p`M", "චළු"],
  ["^`M&", "(ළු)"],
  ["z`MZ", "‘ළු’"],
]) {
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    `${legacy}: braided ළු/ළූ alias pure decode`,
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `${legacy}: braided ළු/ළූ alias mixed-text decode`,
  );
  assert.equal(
    detectSinhalaEncoding(legacy),
    "legacy",
    `${legacy}: braided ළු/ළූ alias encoding detection`,
  );
}
assert.equal(unicodeToFm("ළු"), "¿");
assert.equal(unicodeToFm("ළූ"), "¿E");
assert.equal(unicodeToFm("ළෙු"), "f¿");
assert.equal(
  fmToUnicode("Ÿ ¤ ¡ ¶ · ∙ » ¼ ½ ¸ ¹ º Ã ” • \u00a0"),
  "° _ ﹒ ¶ § § Ⅰ Ⅴ Ⅹ ⅰ ⅴ ⅹ ▲ ❏ ■ ▪",
);
assert.equal(
  unicodeToFm("° _ ﹒ ¶ § Ⅰ Ⅴ Ⅹ ⅰ ⅴ ⅹ ▲ ❏ ■ ▪"),
  "Ÿ ¤ ¡ ¶ · » ¼ ½ ¸ ¹ º Ã ” • \u00a0",
);
assert.equal(
  fmToUnicode("» »» »»» »¼ ¼ ¼» ¼»» ¼»»» »½ ½ ½» ½»»"),
  "Ⅰ Ⅱ Ⅲ Ⅳ Ⅴ Ⅵ Ⅶ Ⅷ Ⅸ Ⅹ Ⅺ Ⅻ",
);
assert.equal(
  unicodeToFm("Ⅰ Ⅱ Ⅲ Ⅳ Ⅴ Ⅵ Ⅶ Ⅷ Ⅸ Ⅹ Ⅺ Ⅻ"),
  "» »» »»» »¼ ¼ ¼» ¼»» ¼»»» »½ ½ ½» ½»»",
);
assert.equal(
  fmToUnicode("¸ ¸¸ ¸¸¸ ¸¹ ¹ ¹¸ ¹¸¸ ¹¸¸¸ ¸º º º¸ º¸¸"),
  "ⅰ ⅱ ⅲ ⅳ ⅴ ⅵ ⅶ ⅷ ⅸ ⅹ ⅺ ⅻ",
);
assert.equal(
  unicodeToFm("ⅰ ⅱ ⅲ ⅳ ⅴ ⅵ ⅶ ⅷ ⅸ ⅹ ⅺ ⅻ"),
  "¸ ¸¸ ¸¸¸ ¸¹ ¹ ¹¸ ¹¸¸ ¹¸¸¸ ¸º º º¸ º¸¸",
);
assert.equal(
  [...FM_ABHAYA_MAPPINGS, ...FM_ABHAYA_DERIVED_MAPPINGS].some(({ legacy }) =>
    legacy.includes("Û"),
  ),
  false,
  "contextual Û glyph must not be reused as the ඟ base in derived forms",
);

const stackedVowelForms = [
  ["ා", "", "d", "", "ා"],
  ["ැ", "", "e", "", "ැ"],
  ["ෑ", "", "E", "", "ෑ"],
  ["ි", "", "s", "", "ි"],
  ["ී", "", "S", "", "ී"],
  ["ෘ", "", "D", "", "ෘ"],
  ["ෲ", "", "DD", "", "ෲ"],
  ["ෙ", "f", "", "ෙ", ""],
  ["ේ", "f", "a", "ෙ", "්"],
  ["ෛ", "ff", "", "ෛ", ""],
  ["ො", "f", "d", "ෙ", "ා"],
  ["ෝ", "f", "da", "ෙ", "ා්"],
  ["ෞ", "f", "!", "ෙ", "ෟ"],
  ["ෟ", "", "!", "", "ෟ"],
];

for (const [, prefix, suffix, shapePrefix, shapeSuffix] of stackedVowelForms) {
  for (const [finalSign, specialEnding] of [
    ["ු", ".="],
    ["ූ", ".+"],
  ]) {
    const unicode = `ග${shapePrefix}${finalSign}${shapeSuffix}`;
    const legacy = `${prefix}${specialEnding}${suffix}`;
    assert.equal(unicodeToFm(unicode), legacy, `${unicode} -> ${legacy}`);
    assert.equal(fmToUnicode(legacy), unicode, `${legacy} -> ${unicode}`);
  }
}
for (const { unicode: base } of FM_ABHAYA_MAPPINGS) {
  if (Array.from(base).length !== 1 || !/[\u0d9a-\u0dc6]/u.test(base)) {
    continue;
  }
  const unicode = base + "ෞ";
  const legacy = unicodeToFm(unicode);
  assert.equal(
    /[\u0d80-\u0dff]/u.test(legacy),
    false,
    `${unicode} must not leave a Unicode vowel sign in FM output`,
  );
  assert.equal(fmToUnicode(legacy), unicode, `${legacy} -> ${unicode}`);
}
assert.equal(unicodeToFm("යෞ"), "fh!");

for (const [unicode, legacy] of [
  ["ය්‍යො", "fhHd"],
  ["ක්‍වො", "fCjd"],
  ["ත්‍ථො", "fF:d"],
  ["ත්‍වො", "fFjd"],
  ["න්‍වො", "fJjd"],
  ["න්‍ථො", "fJ:d"],
  ["න්‍දො", "fJod"],
  ["න්‍ධො", "fJOd"],
  ["අර්‍ත්‍ථ", "wF:–"],
  ["බ්‍රූ", "n%E"],
  ["බ්‍රහ්මචර්‍ය්‍යාව", "n%yauphœdj"],
  ["ඕස්ට්‍රේලියාවේ", "´iafÜ%,shdfõ"],
]) {
  assert.equal(
    unicodeToFm(unicode),
    legacy,
    `${unicode} must encode completely`,
  );
  const reverse = unicode.replace(/්‍රු/gu, "්‍රැ").replace(/්‍රූ/gu, "්‍රෑ");
  assert.equal(
    fmToUnicode(legacy),
    reverse,
    `${legacy} must preserve its cluster and shared-vowel reading`,
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    reverse,
    `${legacy} must not be mistaken for Latin text`,
  );
}
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala("බ‍්භො ම‍්පො ම‍්ඵො ම‍්හො ස‍්සො හ‍්වො"),
  ),
  "බ්භො ම්පො ම්ඵො ම්හො ස්සො හ්වො",
  "touching letters must keep their consonants and vowels when split for FM",
);
assert.equal(unicodeToFm("සම්‍බුද්‍ධස්ස"), "iUqŠiai");
assert.equal(fmToUnicode("iïnqŠiai"), "සම්බුද්‍ධස්ස");
assert.equal(
  unicodeToFm("ක්‍වො න්‍දො", { preserveConjuncts: false }),
  "lafjd kafod",
  "compositional vowels must respect the non-ligated option",
);
assert.equal(
  unicodeToFm("ක්වො න්දො", { normalizeConjuncts: true }),
  "fCjd fJod",
  "conjunct normalization must include vowels around the complete cluster",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("fidaodyrK"),
  "සෝදාහරණ",
  "a valid prebase vowel must outweigh superficial Latin casing",
);

assert.equal(fmToUnicode("f;=a f;a="), "තෙු් තේු");
assert.equal(fmToUnicode("f.=da f.a=da"), "ගෙුා් ගේුා්");
for (const legacy of ["f;=a", "f;a=", "f.=da", "f.a=da"]) {
  const unicode = fmToUnicode(legacy);
  assert.equal(
    unicodeToFm(unicode),
    legacy,
    `${legacy} must keep its vowel order`,
  );
  assert.equal(
    unicodeToFmPreservingNonSinhala(fmToUnicodePreservingNonSinhala(legacy)),
    legacy,
    `${legacy} must round trip through the mixed-text converter`,
  );
}

const repayaPassage = `“කරණීයං” යනු කළ යුතුය, කිරීමට සුදුසුය යන අර්‍ථයයි.
මහණෙනි, මේ ලෝකයෙහි ඇතැම් ධර්‍ම කථිකයෙක් අර්‍ථ සහිතව ස්වල්පයක් කියයි.
මාර්‍ග අතුරෙන් අෂ්ටාඞ්ගිකමාර්‍ගය ... උතුම් ය.
ආචාර්‍ය්‍ය පරම්පරාවෙන් ගෙනෙන ලද ඒ මේ (මඞ්ගල සූත්‍රය) අද දක්වා පවතී.
භවත් සෝණදණ්ඩ තෙමේ ... උතුම් වර්‍ණසෞන්‍දර්‍ය්‍යයෙන් සමන්‍විත ය, උතුම් රන්වන් පැහැත්තෙක.
බ්‍රාහ්මණය, භාවිත වූ බහුලීකෘත වූ යම් ධර්‍මයෙක් දිටුදැම් අර්‍ථ හා යම් සාම්පරායික අර්‍ථයෙක් වේ නම් ...`;
const repayaLegacy = unicodeToFmPreservingNonSinhala(repayaPassage);
assert.equal(
  /[\u0d80-\u0dff]/u.test(repayaLegacy),
  false,
  "repaya prose must not leave Sinhala Unicode in Legacy output",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(repayaLegacy),
  repayaPassage,
  "repaya prose must preserve logical Unicode order on return",
);
for (const unicode of ["ර්‍කෙ", "ර්‍කේ", "ර්‍කො", "ර්‍බෙ", "ර්‍ණෝ", "ර්‍යෛ"]) {
  const legacy = unicodeToFm(unicode);
  assert.equal(
    /[\u0d80-\u0dff]/u.test(legacy),
    false,
    `${unicode} must encode its vowel sign into Legacy text`,
  );
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    `${legacy} must restore ${unicode}`,
  );
}

// Straight quotes do not have distinct FM Abhaya slots; normalize them to the
// corresponding smart-quote slots instead of emitting hidden ZWJ placeholders.
assert.equal(unicodeToFm("'"), "z");
assert.equal(unicodeToFm('"'), "˜");

// Known unsupported FM Abhaya letters must remain untouched rather than being
// silently converted into another Sinhala character.
assert.equal(unicodeToFm("ඞී"), "ඞී");
assert.equal(unicodeToFm("ඞි"), "ඞි");
assert.equal(unicodeToFm("ඣ්"), "Cè");
assert.equal(fmToUnicode("Cè"), "ඣ්");

assert.equal(
  unicodeToFmPreservingNonSinhala("English 中文 සිංහල *"),
  "English 中文 isxy, )",
  "Unicode conversion must leave non-Sinhala writing systems unchanged",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("hello bkaÈhka 中文"),
  "hello ඉන්දියන් 中文",
  "Legacy conversion must preserve ordinary non-Sinhala text",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    "› ,xldj bkaÈhka id.rfha msysá ¥m;ls'\nSri Lanka is an island located in the Indian Ocean'",
  ),
  "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.\nSri Lanka is an island located in the Indian Ocean.",
  "Legacy token structure must recover ASCII-only Sinhala words without converting the English line",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("› English bkaÈhka"),
  "ශ්‍රී English ඉන්දියන්",
  "an English word between two Legacy Sinhala words must remain unchanged",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    "› ,xldj Indian Ocean ys msysá ¥m;ls'\nSri Lanka is an island located in the Indian Ocean'",
  ),
  "ශ්‍රී ලංකාව Indian Ocean හි පිහිටි දූපතකි.\nSri Lanka is an island located in the Indian Ocean.",
  "dictionary-backed token detection must distinguish ambiguous ASCII Legacy words from Latin prose",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("is ys"),
  "is හි",
  "an English dictionary hit must win over an otherwise valid FM decoding",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("TT l%uhg re ì,shk FCID"),
  "TT ක්‍රමයට රු බිලියන FCID",
  "a short FM syllable between confirmed Sinhala words must not be mistaken for Latin",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("English re English › go bkaÈhka"),
  "English re English ශ්‍රී go ඉන්දියන්",
  "Latin words must remain Latin outside the short-syllable context",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("wêm;s Lu Lei uy;d"),
  "අධිපති Lu Lei මහතා",
  "a short title-case name must remain Latin beside a confirmed Latin name",
);
const mixedBankExcerpt = `ඉදිරියේදී එය වඩාත් \u200dකාර්යක්ෂම කරමින් QR කේත භාවිත කරනු ඇත.
චීන අන්තර් දේශසීමා \u00a0RMB ගනුදෙනු ගැන Lu Lei මහතා පැවසීය.
සේවා කාලය පැය 22.5ක් දක්වා දීර්ඝ කෙරේ.`;
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedBankExcerpt),
  ),
  mixedBankExcerpt,
  "mixed bank prose must retain Latin names, acronyms, decimals, joiners and nonbreaking spaces",
);
const malformedMarket = "වෙ‍ෙළඳපොළට";
const normalizedMarket = "වෙළෙඳපොළට";
assert.equal(
  unicodeToFmPreservingNonSinhala(malformedMarket),
  unicodeToFmPreservingNonSinhala(normalizedMarket),
  "an orphan joiner beside vowel signs must not survive in FM output",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(malformedMarket),
  ),
  normalizedMarket,
);
const mixedAiExcerpt = `AI නිසා ඔබේ රැකියාව අනතුරේ ද?
ChatGPT සමග යෞවනයන්ගේ රැකියා නියුක්තිය 2.7%කින් පහත වැටී ඇත.`;
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedAiExcerpt),
  ),
  mixedAiExcerpt,
  "AI prose must retain Latin names and percentages while encoding au vowels",
);
assert.equal(
  fmToUnicodePreservingNonSinhala('wnq *,d" fudfyduâ'),
  "අබු ෆලා, මොහොමඩ්",
  "FM consonant punctuation inside a name must not split its final vowel as Latin",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("fudfyduâ róIa fudfyduâ idßla id*s"),
  "මොහොමඩ් රමීෂ් මොහොමඩ් සාරික් සාෆි",
  "FM-encoded names must not be mistaken for extended Latin or symbolic text",
);
for (const unicode of [
  "TT ක්‍රමයට රු බිලියන 24කට අධික මුදලක් රටින් යැවූ පුද්ගලයෙකු FCID අත්අඩංගුවට",
  "මොහොමඩ් අබ්දුල් හක් හෙවත් අබු ෆලා, මොහොමඩ් අන්වර්",
  "මොහොමඩ් රමීෂ් මොහොමඩ් සාරික්, අබ්දුල් ලතීෆ් මොහොමඩ් සාෆි හෙවත් සාෆි මවුලවි",
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(unicodeToFmPreservingNonSinhala(unicode)),
    unicode,
    "mixed news excerpts must round trip with Latin acronyms and FM punctuation",
  );
}
for (const [legacy, unicode] of [
  ["zfndahsx 747-8Z", "‘බෝයිං 747-8’"],
  ["zfydxÑZ", "‘හොංචි’"],
  ["frdaâ ^Tughlak Road&", "රෝඩ් (Tughlak Road)"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    "mixed quoted FM text and transliterated place names must decode completely",
  );
  assert.equal(unicodeToFmPreservingNonSinhala(unicode), legacy);
}
assert.equal(
  fmToUnicodePreservingNonSinhala(
    "Hormuz iy ^Strait of Hormuz&\nzebra iy zfndahsx 747-8Z",
  ),
  "Hormuz සහ (Strait of Hormuz)\nzebra සහ ‘බෝයිං 747-8’",
  "Latin words containing z must not start or span an FM quote pair",
);
const mixedTravelExcerpt = `Sep 13, 2026 02:55 PM
චීන ජනාධිපතිවරයාගේ 'හොංචි' (Hongqi) රාජ්‍ය රථය සහ 'බෝයිං 747-8' යානය.
තුග්ලක් රෝඩ් (Tughlak Road) පොලිස් ස්ථානය.`;
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedTravelExcerpt),
  ),
  `Sep 13, 2026 02:55 PM
චීන ජනාධිපතිවරයාගේ ‘හොංචි’ (Hongqi) රාජ්‍ය රථය සහ ‘බෝයිං 747-8’ යානය.
තුග්ලක් රෝඩ් (Tughlak Road) පොලිස් ස්ථානය.`,
  "news dates, mixed Sinhala quotes and Latin place names must round trip",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("wo"),
  "අද",
  "short bilingual dictionary collisions must default to Legacy Sinhala",
);
assert.equal(
  unicodeToFmPreservingNonSinhala("අද (19)"),
  "wo ^19&",
  "Arabic digits and their parentheses must use the Legacy punctuation slots",
);
assert.equal(
  unicodeToFmPreservingNonSinhala("\u200d2025 👩‍💻 ක්‍ෂ"),
  "2025 👩‍💻 CI",
  "orphan joiners must be removed without changing emoji or Sinhala conjuncts",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("wo ^19& ^video&"),
  "අද (19) (video)",
  "Legacy punctuation around digits and Latin words must still be decoded",
);
for (const [unicode, legacy] of [
  ["(19)", "^19&"],
  ["‘video’", "zvideoZ"],
  ["“video”", "—video˜"],
]) {
  assert.equal(
    unicodeToFmPreservingNonSinhala(unicode),
    legacy,
    `${unicode} must encode its punctuation around Latin text`,
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `${legacy} must decode its punctuation around Latin text`,
  );
}

const unicodePunctuationOrSymbol = /^[\p{P}\p{S}]+$/u;
for (const { unicode, legacy } of FM_ABHAYA_MAPPINGS.filter(({ unicode }) =>
  unicodePunctuationOrSymbol.test(unicode),
)) {
  assert.equal(
    unicodeToFmPreservingNonSinhala(unicode),
    legacy,
    `${unicode} must retain its canonical Legacy punctuation slot`,
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `${legacy} must decode from its canonical Legacy punctuation slot`,
  );
}

const mixedLegacyDocument = `3 la uerE uÜglal=,sh wk;=r zBYD Tfgda f¾ia jqKdZ ßhÿre lshk l;dj yd Tyq .xcd .eiQ l;dj ^video&
wo ^19& Beijing ys kj l%Svd /lshdjla Ndr .;af;ah'
Sri Lanka is an island located in the Indian Ocean'
› ,xldj Indian Ocean ys msysá ¥m;ls'`;
assert.equal(
  fmToUnicodePreservingNonSinhala(mixedLegacyDocument),
  `3 ක් මැරූ මට්ටක්කුලිය අනතුර ‘BYD ඔටෝ රේස් වුණා’ රියදුරු කියන කතාව හා ඔහු ගංජා ගැසූ කතාව (video)
අද (19) Beijing හි නව ක්‍රීඩා රැකියාවක් භාර ගත්තේය.
Sri Lanka is an island located in the Indian Ocean.
ශ්‍රී ලංකාව Indian Ocean හි පිහිටි දූපතකි.`,
  "mixed Legacy documents must convert Sinhala, digits and punctuation while preserving confirmed Latin words",
);

const mixedRoundTripExcerpt = `ගූගල් සමාගමේ 'ජෙමිනි' (Gemini) AI පද්ධතියක් 'Capture the Flag' පරීක්ෂණයකදී සිය ක්‍රියාව නතර කළේය.
OpenAI සමාගම හැක් කිරීමෙන් පසුව (The Wall Street Journal) (model misalignment) Anthropic, RubyGems සහ SpaceX පිළිබඳ පරිසරයන්ගෙන් සමාගම්ද පරීක්ෂණයේදීය. මෘදුකාංගවලින් විමසා ඇත.`;
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedRoundTripExcerpt),
  ),
  `ගූගල් සමාගමේ ‘ජෙමිනි’ (Gemini) AI පද්ධතියක් ‘Capture the Flag’ පරීක්ෂණයකදී සිය ක්‍රියාව නතර කළේය.
OpenAI සමාගම හැක් කිරීමෙන් පසුව (The Wall Street Journal) (model misalignment) Anthropic, RubyGems සහ SpaceX පිළිබඳ පරිසරයන්ගෙන් සමාගම්ද පරීක්ෂණයේදීය. මෘදුකාංගවලින් විමසා ඇත.`,
  "mixed Unicode round trips must preserve Sinhala inflections, acronyms, proper names and multiword Latin wrappers",
);
const mixedNewsNames = "ගුවැන්ෂෝ, ෆොෂාන්, ෂුහායි සහ Apple, RubyGems";
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedNewsNames),
  ),
  mixedNewsNames,
  "FM spelling structure must retain Sinhala place names without treating Latin names as Sinhala",
);
assert.equal(
  fmToUnicodePreservingNonSinhala('f*dIdka" Iqydhs'),
  "ෆොෂාන්, ෂුහායි",
  "FM punctuation and vowel patterns must identify unlisted Sinhala names",
);
const mixedSlashText = "පවර් / ලොක් (Power/lock) Apple iPhone 18 Pro";
assert.equal(
  unicodeToFmPreservingNonSinhala(mixedSlashText).includes("$"),
  true,
  "a slash between Sinhala words must retain its FM punctuation slot",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixedSlashText),
  ),
  mixedSlashText,
  "a slash inside a Latin word must not become an FM punctuation slot",
);
assert.equal(
  fmToUnicodePreservingNonSinhala('f,i hIa o"'),
  "ලෙස යෂ් ද,",
  "a case-coded FM consonant with a final halant must decode beside Sinhala text",
);
for (const latinPhrase of ["(Prime Focus Studios / DNEG)", "(Power / lock)"]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(
      unicodeToFmPreservingNonSinhala(latinPhrase),
    ),
    latinPhrase,
    "a slash between Latin words must remain Latin punctuation even with spaces",
  );
}
assert.equal(
  fmToUnicodePreservingNonSinhala("^Prime Focus Studios $ DNEG&"),
  "(Prime Focus Studios / DNEG)",
  "an existing FM slash slot inside a Latin wrapper must still decode",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("^Price $ 20&"),
  "(Price $ 20)",
  "a dollar sign before a number must not be mistaken for a Latin-word slash",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("café naïve"),
  "café naïve",
  "unconfirmed extended-Latin words must remain unchanged",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("WoEikla"),
  "උදෑසනක්",
  "Sinhala inflections must be recognized from their dictionary stem",
);
for (const [legacy, unicode] of [
  ["WoEikls", "උදෑසනකි"],
  ["WoEiklS", "උදෑසනකී"],
  ["WoEikld", "උදෑසනකා"],
  ["WoEiklD", "උදෑසනකෘ"],
  ["WoEiklE", "උදෑසනකෑ"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `${legacy} must be recognized through its terminal Sinhala inflection`,
  );
}
assert.equal(
  fmToUnicodePreservingNonSinhala("WoEiklaæ"),
  "උදෑසනක්!",
  "Legacy punctuation must remain attached to a recognized Sinhala inflection",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("iïnkaOfhkao"),
  "සම්බන්ධයෙන්ද",
  "a bare Sinhala consonant particle must remain attached to a dictionary stem",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("øeùlrKh"),
  "ද්‍රැවීකරණය",
  "distinctive Legacy letters must outweigh their superficial Latin casing",
);
for (const [legacy, unicode] of [
  ["B - n%iS,h ^Brazil&", "B - බ්‍රසීලය (Brazil)"],
  ["R - reishdj ^Russia&", "R - රුසියාව (Russia)"],
  ["I - bkaÈhdj ^India&", "I - ඉන්දියාව (India)"],
  ["C - Ökh ^China&", "C - චීනය (China)"],
  ["S - ol=Kq wm%sldj ^South Africa&", "S - දකුණු අප්‍රිකාව (South Africa)"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    "a Latin initial before a dash must remain outside the Legacy conversion",
  );
}
assert.equal(
  fmToUnicodePreservingNonSinhala("example.com foo.bar"),
  "example.com foo.bar",
  "Latin dotted tokens that do not form valid Sinhala spelling must remain unchanged",
);
assert.equal(
  fmToUnicodePreservingNonSinhala("f.=da\" ff.+'''"),
  "ගෙුා්, ගෛූ...",
  "strong FM structure must take priority over dotted-token ambiguity",
);
assert.equal(detectSinhalaEncoding("f.=da\" ff.+'''"), "legacy");
assert.equal(
  fmToUnicodePreservingNonSinhala(")"),
  "*",
  "known standalone legacy symbols must remain convertible",
);
assert.deepEqual(
  unicodeToFmSegments("English සිංහල").map(({ text, useLegacyFont }) => [
    text,
    useLegacyFont,
  ]),
  [
    ["English", false],
    [" isxy,", true],
  ],
  "only converted Sinhala segments should use the Legacy font",
);
assert.deepEqual(
  fmToUnicodeSegments("hello bkaÈhka").map(({ source, useLegacyFont }) => [
    source,
    useLegacyFont,
  ]),
  [
    ["hello ", false],
    ["bkaÈhka", true],
  ],
  "Legacy preview must keep ordinary Latin text out of the Legacy font",
);
assert.equal(detectSinhalaEncoding("සිංහල"), "unicode");
assert.equal(detectSinhalaEncoding("bkaÈhka"), "legacy");
assert.equal(detectSinhalaEncoding("WoEikla"), "legacy");
assert.equal(detectSinhalaEncoding("WoEikls"), "legacy");
assert.equal(detectSinhalaEncoding("WoEiklaæ"), "legacy");
assert.equal(detectSinhalaEncoding("iïnkaOfhkao"), "legacy");
assert.equal(detectSinhalaEncoding("hello 中文"), null);

// CJK-adjacent Legacy Sinhala must be both detected and converted accurately.
assert.equal(detectSinhalaEncoding("中文isxy,中文bkaÈhka"), "legacy");
assert.equal(
  fmToUnicodePreservingNonSinhala("中文isxy,中文bkaÈhka"),
  "中文සිංහල中文ඉන්දියන්",
);
assert.equal(detectSinhalaEncoding("标题：isxy,（bkaÈhka）"), "legacy");
assert.equal(
  fmToUnicodePreservingNonSinhala("标题：isxy,（bkaÈhka）"),
  "标题：සිංහල（ඉන්දියන්）",
);
assert.equal(detectSinhalaEncoding("“你好”isxy,"), "legacy");
assert.equal(fmToUnicodePreservingNonSinhala("“你好”isxy,"), "“你好”සිංහල");
assert.equal(fmToUnicodePreservingNonSinhala("“කරණීයං”"), "“කරණීයං”");

// Mixed Unicode + Legacy passages must follow dominant Sinhala character share.
const mostlyLegacyWithUnicodeLead =
  "ශ්‍රී ලංකාව\n› ,xldj bkaÈhka id.rfha msysá ¥m;ls' wo ^19& kj l%Svd /lshdjla Ndr .;af;ah'";
assert.equal(detectSinhalaEncoding(mostlyLegacyWithUnicodeLead), "legacy");
const mostlyLegacyAnalysis = analyzeSinhalaTextEncoding(
  mostlyLegacyWithUnicodeLead,
);
assert.equal(mostlyLegacyAnalysis.encoding, "legacy");
assert.equal(mostlyLegacyAnalysis.dominant, "legacy");
assert.equal(mostlyLegacyAnalysis.isMixed, true);
assert.equal(mostlyLegacyAnalysis.ambiguous, false);

const cjkLegacyWithUnicodeLead =
  "සිංහල\n中文 isxy, bkaÈhka ,xldj id.rfha msysá ¥m;ls'";
assert.equal(detectSinhalaEncoding(cjkLegacyWithUnicodeLead), "legacy");

const mostlyUnicodeWithLegacyWord =
  "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි. bkaÈhka";
assert.equal(detectSinhalaEncoding(mostlyUnicodeWithLegacyWord), "unicode");
const mostlyUnicodeAnalysis = analyzeSinhalaTextEncoding(
  mostlyUnicodeWithLegacyWord,
);
assert.equal(mostlyUnicodeAnalysis.encoding, "unicode");
assert.equal(mostlyUnicodeAnalysis.isMixed, true);
assert.equal(mostlyUnicodeAnalysis.ambiguous, false);

const balancedMixed = analyzeSinhalaTextEncoding("සිංහල = isxy,");
assert.equal(balancedMixed.encoding, null);
assert.equal(balancedMixed.dominant, null);
assert.equal(balancedMixed.isMixed, true);
assert.equal(balancedMixed.ambiguous, true);

const closeMixed = analyzeSinhalaTextEncoding("ශ්‍රී ලංකාව\n,xldj bkaÈhka");
assert.equal(closeMixed.encoding, null);
assert.equal(closeMixed.dominant, "legacy");
assert.equal(closeMixed.isMixed, true);
assert.equal(closeMixed.ambiguous, true);

// Non-Sinhala text (CJK, digits, punctuation, English abbreviations, URLs,
// breadcrumbs, Pinyin, Romaji and accented European prose) must not be mistaken
// for Legacy Sinhala.
for (const nonSinhala of [
  "你好世界",
  "第 1 课 2026 年 — “你好世界” —— …… 简介",
  "Hello - World (2026) v1.2.3",
  "The distance is 10 km and weight is 5 kg (id: 123, fig 1, ch 2).",
  "Visit https://komori.cc/tools or mail@example.com",
  "Home › Tools › Sinhala © 2026 § 12",
  "前端开发指南：本文介绍 ui、ux、msg 和 cjk 字体渲染 (user_name, foo_bar)",
  "nihao shijie zhongguo laoshi xuesheng sumimasen wakarimasu",
  "Bonjour, ceci est un problème général à l'école en été, vraiment parler français.",
  "München Zürich Köln sprechen machen haben Arbeit Sprache",
  "Buenos días amigos, hablar español gracias siempre",
]) {
  const analysis = analyzeSinhalaTextEncoding(nonSinhala);
  assert.equal(
    analysis.encoding,
    null,
    `non-Sinhala text must not trigger encoding detection: ${nonSinhala}`,
  );
  assert.equal(analysis.unicodeCount, 0);
  assert.equal(analysis.legacyCount, 0);
}

const unicodeWithNoise = analyzeSinhalaTextEncoding(
  "ශ්‍රී ලංකාව 2026 - 10 km 中文 (id: 1, ui/cjk)",
);
assert.equal(unicodeWithNoise.encoding, "unicode");
assert.equal(unicodeWithNoise.isMixed, false);
assert.equal(unicodeWithNoise.legacyCount, 0);

const sentence = "(‘ගු’ සහ “තු”)";
assert.equal(fmToUnicode(unicodeToFm(sentence)), sentence);

for (const [legacy, unicode] of [
  ["oGd", "දඨා"],
  ["oGdla", "දඨාක්"],
  ["^oGd&", "(දඨා)"],
  ["zoGdZ", "‘දඨා’"],
  ["Wvrxpduvu", "උඩරංචාමඩම"],
  ["NglKavdhula", "භටකණ්ඩායමක්"],
  ["pkaouqL", "චන්දමුඛ"],
  ["pkaouqLs", "චන්දමුඛි"],
  ["pkaouqLla", "චන්දමුඛක්"],
  ["iqKs", "සුණි"],
  ["iqKl", "සුණක"],
  ["^u:qrd-uOQrd&", "(මථුරා-මධූරා)"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `${legacy}: FM spelling must outweigh superficial Latin casing`,
  );
  assert.equal(detectSinhalaEncoding(legacy), "legacy");
}
for (const stem of ["oG", "mG", "nG", "iG", "gL", "vK"]) {
  for (const ending of ["", "d", "s", "S", "e", "E", "q", "Q", "a", "la"]) {
    const legacy = stem + ending;
    if (hasEnglishWordForm(legacy)) continue;
    assert.equal(
      fmToUnicodePreservingNonSinhala(legacy),
      fmToUnicode(legacy),
      `${legacy}: unknown FM words must not be rejected for mixed case`,
    );
    assert.equal(
      fmToUnicodePreservingNonSinhala(`^${legacy}&`),
      `(${fmToUnicode(legacy)})`,
    );
  }
}
assert.equal(
  fmToUnicodePreservingNonSinhala("English oGd English"),
  "English දඨා English",
  "a nearby English word alone must not override an FM token",
);
for (const english of [
  "Where did they come?",
  "Where did they come?!",
  "unearthing",
  "urns",
  "urns!",
  "unearthings",
  "Unearthing urns.",
  "iPhone OpenAI RubyGems ChatGPT FaceTime AirPods iPad",
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(english),
    english,
    "English word forms and ordinary punctuation must remain Latin",
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala(unicodeToFmPreservingNonSinhala(english)),
    english,
  );
}
assert.equal(
  fmToUnicodePreservingNonSinhala("come@ urnsæ"),
  "come? urns!",
  "FM punctuation attached to an English word must decode without changing the word",
);
assert.equal(
  fmToUnicodePreservingNonSinhala(
    "Wvrxpduvu Where did they come? ^u:qrd-uOQrd& unearthing urns iqKs",
  ),
  "උඩරංචාමඩම Where did they come? (මථුරා-මධූරා) unearthing urns සුණි",
  "mixed runs must classify FM names, English sentences and hyphenated wrappers independently",
);
assert.deepEqual(
  fmToUnicodeSegments("iqKs urns?").map(({ text, useLegacyFont }) => [
    text,
    useLegacyFont,
  ]),
  [
    ["සුණි", true],
    [" urns?", false],
  ],
);

// Orthographic gate: dependent-sign-initial words, standalone bare signs,
// malformed FM encoding sequences, URLs, code, units and paired punctuation
// must remain non-Sinhala while explicit `◌` typographic signs & valid FM
// compounds/syllables convert accurately.
for (const preserved of [
  "a d e E s S q Q D DD f ff x # H % ! = + _ –",
  "da de se si su sa ad ed es ef ex eq dd aa ee ss qq fa fd fe fs fq fx f_ Ca Fa Ja",
  "deepseek antigravity docker eslint svelte shijie src sql svg qwen xiaomi ayubowan stuti",
  "Huawei Hongqi Hormuz Cloudflare FMAbhaya Claude csrf utf8 pdf gif nuxt tailwind",
  "github notion mongodb http https prettier jwt webp webpack chatgpt gitlab vite",
  "crazy lazy cozy quiz jazz buzz fizz baz organize realize optimize normalize",
  "https://komori.cc/tools user@example.com foo_bar user_name item_1 MAX_RETRY key=value id=123",
  "UTF-8 SHA-256 gpt-4o claude-3.5 Vue.js Next.js Node.js example.com index.html",
  "hello/world Power/lock UI/UX a/b 3.14 100% 10km 5kg 100px 500mb 60hz 1st 2nd 3rd 4th 4K 5G 3D",
  "mp3 mp4 h264 x86 arm64 v1.2.3 C++ C# A+ S+ B- #1 #heading `code`",
  "Hello – World 2020 – 2026 Hello — World Hello … World",
  "“Hello” ‘Hello’ “English phrase” ‘English phrase’ (hello world) (2026)",
  "Vitamin D Vitamin B Plan B Option A, B, C, D, E, F a, b, c, d, e, f",
  "x = 1 + 2 a + b = c 1 + 2 = 3 Hello ! 50 %",
  "Hello komori world",
  "Please check pnpm and nginx",
  "nihao shijie zhongguo laoshi xuesheng",
  "Using vercel and supabase with docker",
  "BSc MSc PhD DSc MBA MBBS BCom BTech BEd BEng DPhil MPhil PgD BMus MMus ThD ThM MDiv",
  "PhD. MSc. BSc. GPU. LLM. APIs GPUs LLMs KPIs VPNs MoUs PhDs MScs",
  "GeLU cDNA tvOS GoSL VoIP NaOH McDonald RMSNorm MLOps vLLM MoU ToS GeV MeV MPa GPa pH",
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(preserved),
    preserved,
    `non-Sinhala or orthographically invalid Legacy text must stay untouched: ${preserved}`,
  );
}
for (const [legacy, unicode] of [
  [
    "◌d ◌e ◌E ◌s ◌S ◌q ◌Q ◌D ◌DD ◌f ◌ff ◌a ◌x ◌# ◌H ◌% ◌_ ◌! ◌fa ◌fd ◌fda ◌f!",
    "◌ා ◌ැ ◌ෑ ◌ි ◌ී ◌ු ◌ූ ◌ෘ ◌ෲ ◌ෙ ◌ෛ ◌් ◌ං ◌ඃ ◌්‍ය ◌්‍ර ◌ර්‍ ◌ෟ ◌ේ ◌ො ◌ෝ ◌ෞ",
  ],
  ["œ", "්‍යර්‍"],
  ["isxy, + English = Sinhala 100% _test_", "සිංහල + English = Sinhala 100% _test_"],
  ["isxy, BSc MBA MBBS PhD", "සිංහල BSc MBA MBBS PhD"],
  ['isxy, BSc" MBA" MBBS" PhD\'', "සිංහල BSc, MBA, MBBS, PhD."],
  ["isxy, ^PhD& (PhD) zPhDZ —MSc˜ GPU' PhD@", "සිංහල (PhD) (PhD) ‘PhD’ “MSc” GPU. PhD?"],
  [
    "w;awvx.=jg tlatla wkawfhla uyweu;s u,aWhk rkawdNrK fjk;awh",
    "අත්අඩංගුවට එක්එක් අන්අයෙක් මහඇමති මල්උයන රන්ආභරණ වෙනත්අය",
  ],
  ["f, f: f; f. f? m. k; l:", "ලෙ ථෙ තෙ ගෙ රෙෑ පග නත කථ"],
  ["rE uS wE mE hE", "රූ මී ඈ පෑ යෑ"],
  ["24lg 22'5la 2'7]lska 1990§ 10jeks 3la 100] 1¬2}3", "24කට 22.5ක් 2.7%කින් 1990දී 10වැනි 3ක් 100% 1+2=3"],
  ["f‡ f‡a fˆ fˆa", "න්‍දෙ න්‍දේ න්‍දො න්‍දෝ"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    `valid FM spelling or dotted-circle sign must convert accurately: ${legacy}`,
  );
}
assert.equal(detectSinhalaEncoding("w;awvx.=jg"), "legacy");
assert.equal(
  detectSinhalaEncoding(
    "Cloudflare FMAbhaya deepseek antigravity crazy quiz 3.14 10km UTF-8 Vue.js foo_bar BSc MBA MBBS PhD MSc GeLU cDNA tvOS GoSL APIs GPUs",
  ),
  null,
);
for (const [legacy, unicode] of [
  ["fm%a", "ප්‍රේ"],
  ["fma%", "ප්‍රේ"],
  ["fmHa", "ප්‍යේ"],
  ["f;%a", "ත්‍රේ"],
  ["f;a%", "ත්‍රේ"],
  ["fg%a", "ට්‍රේ"],
  ["fÜ%", "ට්‍රේ"],
]) {
  assert.equal(
    fmToUnicode(legacy),
    unicode,
    "ordinary long-e output must use U+0DDA, not e + virama",
  );
  assert.equal(fmToUnicodePreservingNonSinhala(legacy), unicode);
  assert.ok(unicode.includes("\u0dda"));
  assert.equal(unicodeToFm(fmToUnicode(legacy)), unicodeToFm(unicode));
}
assert.equal(
  fmToUnicode("f;a= f.a=da"),
  "තේු ගේුා්",
  "nonstandard stacked sign order must not be normalized away",
);

for (const compactDaForms of [false, true]) {
  const options = { compactDaForms };
  for (const [unicode, legacy] of [
    ["ද්‍ර", "ø"],
    ["ද්‍රා", "ød"],
    ["ද්‍රැ", "øe"],
    ["ද්‍රෑ", "øE"],
    ["ද්‍රි", "øs"],
    ["ද්‍රී", "øS"],
    ["ද්‍ර්", "øa"],
    ["ද්‍රෘ", "øD"],
    ["ද්‍රෲ", "øDD"],
    ["ද්‍රෙ", "fø"],
    ["ද්‍රේ", "føa"],
    ["ද්‍රෛ", "ffø"],
    ["ද්‍රො", "fød"],
    ["ද්‍රෝ", "føda"],
    ["ද්‍රෞ", "fø!"],
  ]) {
    assert.equal(
      unicodeToFm(unicode, options),
      legacy,
      `${unicode}: dedicated da-rakar core`,
    );
    assert.equal(fmToUnicode(legacy, options), unicode);
    assert.equal(fmToUnicodePreservingNonSinhala(legacy, options), unicode);
    assert.equal(unicodeToFm(unicode.normalize("NFD"), options), legacy);
  }
}
assert.equal(
  fmToUnicode("È% §%"),
  "ද්‍රි ද්‍රී",
  "older generic da-rakar vowel spellings remain accepted",
);
for (const [legacy, unicode] of [
  ["mySkx", "පහීනං"],
  ["wixySrx", "අසංහීරං"],
  ["mySkxls", "පහීනංකි"],
]) {
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy),
    unicode,
    "FM vowel casing must not imply a Latin word",
  );
}

const paliPassage = `නමොතස‍්ස භගවතො අරහතො සම‍්මා සම්‍බුද්‍ධස‍්ස
බ‍්භො ම‍්පො ම‍්ඵො ම‍්හො ය්‍යො ය‍්හො ල‍්ලො ල‍්හො ව‍්හො ස‍්මො ස‍්වො ස‍්සො හ‍්මො හ‍්වො
ක්‍වො ක්‍ෂො ත්‍ථො ත්‍වො න්‍වො න්‍ථො න්‍දො න්‍ධො
අර්‍ත්‍ථ ආර්‍ය්‍ය න්‍යාය බ්‍රූ බ්‍රහ‍්මචර්‍ය්‍යාව

අතීතං නාන‍්වාගමෙය්‍ය, නප‍්පටිකඞ‍්ඛෙ අනාගතං; යදතීතං පහීනං තං, අප‍්පත‍්තඤ්‍ච අනාගතං.

පච‍්චුප‍්පන‍්නඤ්‍ච යො ධම‍්මං, තත්‍ථ තත්‍ථ විපස‍්සති; අසංහීරං අසංකුප‍්පං, තං විද්‍වා මනුබ්‍රූහයෙ.

“සම‍්මා සම‍්බුද‍්ධස‍්ස” - “සීගිරි පර්‍වත මස්තකාරූඪ මනුෂ්‍යයෙකුට සෝදාහරණ සහිත ව හෙළයා ගේ ශෛල, වාරි, ගෘහ නිර්මාණ ශක්‍යතාව ද සෙල්බිතෙහි තැවරූ මඩස්තරයක ඇඳි නාරි චිත්‍රයන් ගෙන් සහ කැටපත්පවුරෙහි ලිඛිත කුරුටු ගීවලින් හෙළයා ගේ සෞන්දර්ය හැකියාව දු මනා සේ දැකගත හැක.”

ආර්‍ය්‍ය. වජ්‍රාසන ආරූඪ වූ ශ්‍රී ශක්‍ර දිව්‍ය
බුද්‍ධි “සම‍්මා සම‍්බුද‍්ධස‍්ස” ආර්‍ය්‍ය. වජ්‍රාසන ආරූඪ වූ ශ්‍රී ශක්‍ර දිව්‍ය රාජයා.
සීගිරි පර්‍වත මස්තකාරූඪ මනුෂ්‍යයෙකුට සෝදාහරණ සහිත ව හෙළයා ගේ ශෛල, වාරි, ගෘහ නිර්මාණ ශක්‍යතාව ඕස්ට්‍රේලියාවේ මජ්ඣිම ඉන්ද්‍රිය ඇඳි නාරි චිත්‍රයන්`;
const expectedPaliPassage = paliPassage
  .replaceAll("‍්", "්") // Touching spacing has no legacy slot.
  .replaceAll("ම්‍බ", "ඹ") // Shared legacy slot defaults to prenasalized reading.
  .replaceAll("්‍රූ", "්‍රෑ"); // Shared legacy vowel shape.
assert.equal(
  fmToUnicodePreservingNonSinhala(unicodeToFmPreservingNonSinhala(paliPassage)),
  expectedPaliPassage,
  "Pali passage round trip must retain spelling apart from documented legacy ambiguities",
);
for (const options of [
  {},
  { compactDaForms: true },
  { normalizeConjuncts: true },
  {
    conjunctForms: { common: "decompose", rare: "decompose" },
    touchingConjuncts: true,
  },
]) {
  const legacy = unicodeToFmPreservingNonSinhala(paliPassage, options);
  assert.equal(
    fmToUnicodePreservingNonSinhala(legacy, options),
    fmToUnicode(legacy, options),
  );
  const mixed = `Pali ${paliPassage}\nDeepSeek ChatGPT Linux SpaceX 2026`;
  const result = fmToUnicodePreservingNonSinhala(
    unicodeToFmPreservingNonSinhala(mixed, options),
    options,
  );
  assert.ok(
    result.startsWith("Pali ") &&
      result.endsWith("DeepSeek ChatGPT Linux SpaceX 2026"),
  );
}

// Dual-target Wijesekara (SLS 1134 / KBDSW09) & Singlish IME unit tests
{
  assert.equal(
    WIJESEKARA_KEYBOARD_ROWS.flat().length,
    Object.keys(WIJESEKARA_KEYMAP).length,
    "keyboard layout rows must cover every mapped physical key",
  );

  function simulateWijesekara(
    steps,
    {
      target = "legacy",
      fuzzyEnabled = false,
      initialText = "",
      initialSelection = null,
    } = {},
  ) {
    let text = initialText;
    let selection = initialSelection ?? {
      start: initialText.length,
      end: initialText.length,
    };
    const state = createWijesekaraState();

    const commitActive = (suffix = "", candidateIndex = null) => {
      const comp = state.composition;
      if (!comp) return false;
      const committed = resolveWijesekaraCommit(comp, text, target, {}, {
        fuzzyEnabled,
        candidateIndex,
      });
      resetWijesekaraState(state);
      const replacement = `${committed}${suffix}`;
      text = text.slice(0, comp.anchor) + replacement + text.slice(comp.anchor);
      const caret = comp.anchor + replacement.length;
      selection = { start: caret, end: caret };
      return true;
    };

    for (const step of steps) {
      if (typeof step === "object" && step.moveCandidate !== undefined) {
        const res = setWijesekaraCandidateIndex(state, step.moveCandidate);
        if (res.handled && res.mode === "compose") {
          selection = { start: res.caret, end: res.caret };
        }
        continue;
      }
      if (typeof step === "object" && step.selectCandidate !== undefined) {
        commitActive("", step.selectCandidate);
        continue;
      }
      if (step === "Enter") {
        commitActive("");
        continue;
      }
      if (step === "Backspace") {
        const res = applyWijesekaraBackspace(text, selection, state, {
          target,
          fuzzyEnabled,
        });
        if (res.handled && res.mode === "compose") {
          selection = { start: res.caret, end: res.caret };
        } else if (res.handled && res.mode === "edit") {
          text =
            text.slice(0, res.edit.start) +
            res.edit.replacement +
            text.slice(res.edit.end);
          selection = { start: res.edit.nextCaret, end: res.edit.nextCaret };
        } else if (!res.handled) {
          if (selection.start !== selection.end) {
            text = text.slice(0, selection.start) + text.slice(selection.end);
            selection = { start: selection.start, end: selection.start };
          } else if (selection.start > 0) {
            text =
              text.slice(0, selection.start - 1) + text.slice(selection.start);
            selection = {
              start: selection.start - 1,
              end: selection.start - 1,
            };
          }
        }
        continue;
      }
      if (typeof step === "object" && step.moveCaret !== undefined) {
        commitActive("");
        selection = { start: step.moveCaret, end: step.moveCaret };
        continue;
      }
      if (typeof step === "object" && step.select) {
        commitActive("");
        selection = step.select;
        continue;
      }
      if (step === " " && !state.pendingAltGr) {
        if (!commitActive(" ")) {
          text = text.slice(0, selection.start) + " " + text.slice(selection.end);
          selection = { start: selection.start + 1, end: selection.start + 1 };
        }
        continue;
      }
      const keyEvent =
        typeof step === "string"
          ? step === " "
            ? { code: "Space" }
            : step === "Escape"
              ? { code: "Escape" }
              : resolveMobileCharToKeyEvent(step)
          : step;
      assert.ok(keyEvent, `unmapped test key: ${JSON.stringify(step)}`);
      const action = resolveWijesekaraKey(keyEvent, state, target);
      if (
        !state.composition &&
        selection.start !== selection.end &&
        action.type !== "passthrough" &&
        action.type !== "noop" &&
        action.type !== "cancel-pending" &&
        action.type !== "altgr-prefix" &&
        !(action.type === "literal" && action.boundary) &&
        !(action.type === "reduced" && action.kind === "repaya")
      ) {
        text = text.slice(0, selection.start) + text.slice(selection.end);
        selection = { start: selection.start, end: selection.start };
      }
      const rawChar = typeof step === "string" && step.length === 1 ? step : "";
      const res = applyWijesekaraAction(text, selection, action, state, {
        target,
        rawChar,
        fuzzyEnabled,
      });
      if (res.handled && res.mode === "compose") {
        selection = { start: res.caret, end: res.caret };
      } else if (res.handled && res.mode === "commit") {
        const replacement = `${res.committedText}${res.suffix}`;
        text =
          text.slice(0, res.anchor) + replacement + text.slice(res.anchor);
        const caret = res.anchor + replacement.length;
        selection = { start: caret, end: caret };
      } else if (res.handled && res.mode === "edit") {
        text =
          text.slice(0, res.edit.start) +
          res.edit.replacement +
          text.slice(res.edit.end);
        selection = { start: res.edit.nextCaret, end: res.edit.nextCaret };
      } else if (!res.handled && keyEvent.code === "Space") {
        text = text.slice(0, selection.start) + " " + text.slice(selection.end);
        selection = { start: selection.start + 1, end: selection.start + 1 };
      }
    }
    const comp = getWijesekaraCompositionView(state, text.length);
    const previewText = applyCompositionOverlay(text, comp);
    return {
      text: previewText,
      committedText: text,
      composition: comp,
      selection,
      state,
    };
  }

  const simulateIme = (steps, initialText = "", initialSelection = null) =>
    simulateWijesekara(steps, { target: "legacy", initialText, initialSelection });
  const simulateUnicodeWij = (
    steps,
    initialText = "",
    initialSelection = null,
  ) =>
    simulateWijesekara(steps, { target: "unicode", initialText, initialSelection });

  const type = (sequence) => simulateIme([...sequence]).text;
  const typeCommitted = (sequence, initialText = "") =>
    simulateIme([...sequence, "Enter"], initialText).committedText;
  const typeUnicodeWij = (sequence) => simulateUnicodeWij([...sequence]).text;
  const typeUnicodeWijCommitted = (sequence, initialText = "") =>
    simulateUnicodeWij([...sequence, "Enter"], initialText).committedText;

  // 1. Direct visual typing & full real sentence round trip
  assert.equal(type("isxy,"), "isxy,");
  const sampleSentenceFm = type(
    "Y`S ,xldj bkaoshka id.rfha msysgs oQm;ls'",
  );
  assert.equal(sampleSentenceFm, "› ,xldj bkaÈhka id.rfha msysá ¥m;ls'");
  assert.equal(
    fmToUnicode(sampleSentenceFm),
    "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
  );

  // 2. Shaped non-ASCII / special vowel & virama combinations
  for (const [keys, expectedFm, expectedUnicode] of [
    ["os", "È", "දි"],
    ["oS", "§", "දී"],
    ["oq", "ÿ", "දු"],
    ["oQ", "¥", "දූ"],
    ["lq", "l=", "කු"],
    ["lQ", "l+", "කූ"],
    [".q", ".=", "ගු"],
    [";q", ";=", "තු"],
    ["Nq", "N=", "භු"],
    ["Yq", "Y=", "ශු"],
    [",q", "¨", "ලු"],
    [",Q", "Æ", "ලූ"],
    ["<q", "¿", "ළු"],
    ["<Q", "¿E", "ළූ"],
    ["J", "¿", "ළු"],
    ["[q", "û", "ඤු"],
    ["[Q", "ü", "ඤූ"],
    ["rq", "re", "රු"],
    ["rQ", "rE", "රූ"],
    ["re", "/", "රැ"],
    ["rE", "?", "රෑ"],
    ["ra", "¾", "ර්"],
    ["rs", "ß", "රි"],
    ["rS", "Í", "රී"],
    ["ua", "ï", "ම්"],
    ["fua", "fï", "මේ"],
    ["na", "í", "බ්"],
    ["fna", "fí", "බේ"],
    ["ga", "Ü", "ට්"],
    ["fga", "fÜ", "ටේ"],
    ["va", "â", "ඩ්"],
    ["ja", "õ", "ව්"],
    ["js", "ú", "වි"],
    ["jS", "ù", "වී"],
    ["fja", "fõ", "වේ"],
    ["Ta", "´", "ඕ"],
    ["wd", "wd", "ආ"],
    ["we", "we", "ඇ"],
    ["wE", "wE", "ඈ"],
    ["WA", "W!", "ඌ"],
    ["RD", "RD", "ඎ"],
    ["ta", "ta", "ඒ"],
    ["ft", "ft", "ඓ"],
    ["TA", "T!", "ඖ"],
    ["flA", "fl!", "කෞ"],
    ["ffl", "ffl", "කෛ"],
    ["flda", "flda", "කෝ"],
    ["lDD", "lDD", "කෲ"],
    ["F", "*", "ෆ"],
    ["X", "#", "ඃ"],
    ["C", "CO", "ඣ"],
    ["Ca", "Cè", "ඣ්"],
    ["Cs", "ˉ", "ඣි"],
  ]) {
    const actual = type(keys);
    assert.equal(actual, expectedFm, `IME ${JSON.stringify(keys)} -> FM`);
    assert.equal(
      fmToUnicode(actual),
      expectedUnicode,
      `IME ${JSON.stringify(keys)} -> Unicode`,
    );
  }

  // 3. ZWJ conjuncts (both KBDSW09 `C+\+C` and KBDSN1 `C+a+\+C`, plus AltGr+J)
  for (const [keys, expectedFm, expectedUnicode] of [
    ["l\\I", "CI", "ක්‍ෂ"],
    ["la\\I", "CI", "ක්‍ෂ"],
    ["fl\\I", "fCI", "ක්‍ෂෙ"],
    ["fl\\Ia", "fCIa", "ක්‍ෂේ"],
    ["fl\\IHda", "fCIHda", "ක්‍ෂ්‍යෝ"],
    ["l\\j", "Cj", "ක්‍ව"],
    [";\\:", "F:", "ත්‍ථ"],
    [";\\j", "Fj", "ත්‍ව"],
    ["k\\:", "J:", "න්‍ථ"],
    ["k\\o", "Jo", "න්‍ද"],
    ["k\\oq", "Jÿ", "න්‍දු"],
    ["k\\oQ", "J¥", "න්‍දූ"],
    ["k\\O", "JO", "න්‍ධ"],
    ["k\\j", "Jj", "න්‍ව"],
    ["k\\js", "Jú", "න්‍වි"],
    ["o\\j", "„", "ද්‍ව"],
    ["o\\js", "‰", "ද්‍වි"],
    ["o\\O", "Š", "ද්‍ධ"],
    ["o\\Os", "‹", "ද්‍ධි"],
    ["[\\p", "`p", "ඤ්‍ච"],
    ["[\\P", "`P", "ඤ්‍ඡ"],
    ["g\\G", "`G", "ට්‍ඨ"],
    ["u\\n", "U", "ඹ"],
    ["ua\\n", "U", "ඹ"],
    ["o\\r", "ø", "ද්‍ර"],
    ["o`", "ø", "ද්‍ර"],
    ["fo`", "fø", "ද්‍රෙ"],
    ["fo`a", "føa", "ද්‍රේ"],
    ["fo`da", "føda", "ද්‍රෝ"],
    ["fo`A", "fø!", "ද්‍රෞ"],
    ["fg`a", "fÜ%", "ට්‍රේ"],
    ["fv`a", "fâ%", "ඩ්‍රේ"],
    ["fO`a", "fè%", "ධ්‍රේ"],
    ["fn`a", "fí%", "බ්‍රේ"],
    ["g`s", "á%", "ට්‍රි"],
    ["g`S", "à%", "ට්‍රී"],
    ["gs`", "á%", "ට්‍රි"],
    ["Y\\rS", "›", "ශ්‍රී"],
    ["l\\h", "lH", "ක්‍ය"],
    ["flHda", "flHda", "ක්‍යෝ"],
  ]) {
    const actual = type(keys);
    assert.equal(actual, expectedFm, `IME ZWJ ${JSON.stringify(keys)} -> FM`);
    assert.equal(fmToUnicode(actual), expectedUnicode);
  }
  assert.equal(
    simulateIme([
      { code: "KeyL" },
      { code: "KeyA" },
      { code: "KeyJ", altGrKey: true },
      { code: "KeyI", shiftKey: true },
    ]).text,
    "CI",
    "AltGr+J pure ZWJ must join virama consonant cluster",
  );

  // 4. Repaya (~ prefix and r+\+C, including tall bases & prebase Kombuwa)
  for (const [keys, expectedFm, expectedUnicode] of [
    ["~l", "l_", "ර්‍ක"],
    ["r\\l", "l_", "ර්‍ක"],
    ["ra\\l", "l_", "ර්‍ක"],
    ["l~uh", "lu–h", "කර්‍මය"],
    ["~fu", "fu–", "ර්‍මෙ"],
    ["f~u", "fu–", "ර්‍මෙ"],
    ["~fua", "fï–", "ර්‍මේ"],
    ["f~ua", "fï–", "ර්‍මේ"],
    ["~K", "“", "ර්‍ණ"],
    ["~h", "©", "ර්‍ය"],
    ["~lH", "lœ", "ර්‍ක්‍ය"],
    ["~hH", "hœ", "ර්‍ය්‍ය"],
  ]) {
    const actual = type(keys);
    assert.equal(actual, expectedFm, `IME Repaya ${JSON.stringify(keys)}`);
    assert.equal(fmToUnicode(actual), expectedUnicode);
  }

  // 5. Prenasalized consonants & AltGr layer (both Right Alt/AltGr and | prefix)
  assert.equal(type("|o|.|v|c|,|b"), "|Õ~`cÌÏ");
  assert.equal(fmToUnicode(type("|o|.|v|c|,|b")), "ඳඟඬඦඏඐ");
  assert.equal(type("|os|oq|.q|vaf|va"), "¢÷Õ=åfå");
  assert.equal(fmToUnicode(type("|os|oq|.q|vaf|va")), "ඳිඳුඟුඬ්ඬේ");
  assert.equal(type("||"), "|", "pressing | twice must emit literal pipe");
  assert.equal(
    simulateIme([
      { code: "KeyO", altGrKey: true },
      { code: "Period", altGrKey: true },
      { code: "KeyV", altGrKey: true },
      { code: "KeyC", altGrKey: true },
      { code: "KeyL", altGrKey: true },
      { code: "KeyF", altGrKey: true },
      { code: "Equal", altGrKey: true },
      { code: "Equal", altGrKey: true, shiftKey: true },
    ]).text,
    "|Õ~`c´wd«\u00ad",
  );
  assert.equal(
    simulateIme([
      { code: "KeyU" },
      { code: "KeyR", altGrKey: true },
    ]).text,
    "fï",
    "AltGr compound vowel ේ must place prebase Kombuwa automatically",
  );
  assert.equal(
    simulateIme([
      { code: "KeyA", altGrKey: true },
      { code: "Quote", altGrKey: true },
    ]).text,
    "",
    "unsupported FM slots ෳ and ෴ must not emit bare Unicode Sinhala",
  );

  // 6. Punctuation, smart curly quotes & assumeLegacySinhala mode (IME active vs normal mixed mode)
  assert.equal(type("Zisxy,Z zisxy,z"), "—isxy,˜ zisxy,Z");
  assert.equal(fmToUnicode(type("Zisxy,Z zisxy,z")), "“සිංහල” ‘සිංහල’");
  assert.equal(type("']}\"/?! =+-*()"), "'¦(\"$@æ }¬-)^&");
  assert.equal(fmToUnicode(type("']}\"/?! =+-*()")), ".;:,/?! =+-*()");
  for (const [fmWord, expectedUnicode] of [
    ["is", "සි"],
    ["we", "ඇ"],
    ["re", "රු"],
    ["my", "පහ"],
    ["he", "යැ"],
    ["me", "පැ"],
    ["or", "දර"],
    ["no", "බද"],
    ["hi", "යස"],
  ]) {
    assert.equal(
      fmToUnicodePreservingNonSinhala(fmWord, { assumeLegacySinhala: true }),
      expectedUnicode,
      `IME active mode must decode ${JSON.stringify(fmWord)} as Sinhala without English heuristic`,
    );
    const segments = fmToUnicodeSegments(fmWord, { assumeLegacySinhala: true });
    assert.equal(segments.length, 1);
    assert.equal(segments[0].useLegacyFont, true);
  }
  assert.equal(
    fmToUnicodePreservingNonSinhala("中文 is we 2026", {
      assumeLegacySinhala: true,
    }),
    "中文 සි ඇ 2026",
    "IME active mode must still preserve non-Latin scripts such as CJK",
  );
  assert.equal(
    fmToUnicodePreservingNonSinhala("Zoom Link tl fï Group", {
      assumeLegacySinhala: false,
    }),
    "Zoom Link එක මේ Group",
    "normal mode (IME off) must continue preserving recognized English words",
  );

  // 7. Pending state badges, Escape cancel, caret movement & phonetic Backspace
  {
    const pendingState = createWijesekaraState();
    let res = applyWijesekaraAction(
      "",
      { start: 0, end: 0 },
      resolveWijesekaraKey({ code: "KeyL" }, pendingState, "legacy"),
      pendingState,
      { target: "legacy", rawChar: "l" },
    );
    assert.equal(res.mode, "compose");
    res = applyWijesekaraAction(
      "",
      { start: 1, end: 1 },
      resolveWijesekaraKey({ code: "Backslash" }, pendingState, "legacy"),
      pendingState,
      { target: "legacy", rawChar: "\\" },
    );
    assert.equal(res.mode, "compose");
    assert.equal(pendingState.composition.composedText, "la");
    assert.equal(describeWijesekaraPending(pendingState, 2)?.kind, "join");
    assert.equal(describeWijesekaraPending(pendingState, 1), null);
    applyWijesekaraAction(
      "",
      { start: 2, end: 2 },
      resolveWijesekaraKey({ code: "Escape" }, pendingState, "legacy"),
      pendingState,
      { target: "legacy" },
    );
    assert.equal(describeWijesekaraPending(pendingState), null);
    resetWijesekaraState(pendingState);
  }
  assert.equal(simulateIme(["o", "s", "Backspace"]).text, "o");
  assert.equal(simulateIme(["o", "q", "Backspace"]).text, "o");
  assert.equal(simulateIme(["l", "q", "Backspace"]).text, "l");
  assert.equal(simulateIme(["r", "q", "Backspace"]).text, "r");
  assert.equal(simulateIme(["Y", "`", "S", "Backspace"]).text, "Y%");
  assert.equal(simulateIme(["Y", "`", "S", "Backspace", "Backspace"]).text, "Y");
  assert.equal(simulateIme(["f", "u", "a", "Backspace"]).text, "fu");
  assert.equal(simulateIme(["f", "u", "a", "Backspace", "Backspace"]).text, "f");
  assert.equal(simulateIme(["f", "o", "`", "Backspace"]).text, "fo");
  assert.equal(simulateIme(["f", "l", "\\", "I", "Backspace"]).text, "fl");
  assert.equal(simulateIme(["l", "\\", "I", "Backspace"]).text, "la");
  assert.equal(simulateIme(["l", "\\", "Backspace"]).text, "l");
  assert.equal(simulateIme(["l", "a", "\\", "Backspace"]).text, "la");
  assert.equal(
    simulateIme(["|", "Backspace", "o"]).text,
    "o",
    "Backspace during pending AltGr must cancel prefix without eating text",
  );
  assert.equal(
    simulateIme(["~", "Backspace", "l"]).text,
    "l",
    "Backspace during pending Repaya must cancel prefix without eating text",
  );
  assert.equal(
    simulateIme(["l", "\\", { moveCaret: 0 }, "I"]).text,
    "Ila",
    "moving caret must commit active word and invalidate stale pending ZWJ state",
  );
  assert.equal(
    simulateIme([{ select: { start: 1, end: 3 } }, "o", "s"], "wxyz").text,
    "wÈz",
    "typing with a selection must replace the selected span cleanly",
  );
  assert.equal(
    simulateIme(["Backspace"], "È").committedText,
    "o",
    "phonetic Backspace must still strip one step on already-committed FM syllables",
  );

  // 8. Word-level preedit buffer: source untouched before commit, non-Sinhala preserved on commit
  {
    // Source remains untouched while composing; left preview shows shaped Sinhala glyphs with isComposing
    const midWord = simulateIme(["i", "s"], "Zoom Link ");
    assert.equal(
      midWord.committedText,
      "Zoom Link ",
      "underlying FM source must not change before commit",
    );
    assert.equal(midWord.text, "Zoom Link is");
    assert.deepEqual(midWord.composition, {
      anchor: 10,
      rawText: "is",
      composedText: "is",
      isLatin: false,
      explicitSinhala: false,
    });
    assert.equal(
      convertFmWithImeComposition(midWord.committedText, midWord.composition),
      "Zoom Link සි",
      "composing span must default to Sinhala while committed prefix keeps normal English judgment",
    );
    const midSegments = segmentFmWithImeComposition(
      midWord.committedText,
      midWord.composition,
    );
    assert.deepEqual(
      midSegments.map(({ source, useLegacyFont, isComposing }) => ({
        source,
        useLegacyFont,
        isComposing,
      })),
      [
        { source: "Zoom Link ", useLegacyFont: false, isComposing: false },
        { source: "is", useLegacyFont: true, isComposing: true },
      ],
      "only the active composing segment may be marked isComposing",
    );

    // Mid-word English that produces shaped FM glyphs during typing (`host` -> preview `hÈt`, source untouched!)
    const typingHost = simulateIme(["h", "o", "s", "t"], "isxy, ");
    assert.equal(
      typingHost.committedText,
      "isxy, ",
      "typing `host` must not mutate source before commit",
    );
    assert.equal(typingHost.composition.rawText, "host");
    assert.equal(typingHost.composition.composedText, "hÈt");
    assert.equal(
      typeCommitted("host", "isxy, "),
      "isxy, host",
      "committing `host` must preserve raw English instead of mutated `hÈt`",
    );

    // Comprehensive non-Sinhala words that would otherwise be corrupted by eager FM conversion
    for (const nonSinhalaWord of [
      "name",
      "game",
      "post",
      "host",
      "cost",
      "lost",
      "most",
      "first",
      "read",
      "react",
      "java",
      "Zoom",
      "zero",
      "size",
      "Facebook",
      "PDF",
      "DOCX",
      "ChatGPT",
      "don't",
      "hello.",
      "hello,",
      "what?",
      "first!",
      "e-mail",
      "v2.0",
      "https://example.com/a-b",
      "user@mail.com",
      "deepseek",
      "antigravity",
      "docker",
      "eslint",
      "crazy",
      "lazy",
      "quiz",
      "jazz",
      "UTF-8",
      "Vue.js",
      "foo_bar",
      "3.14",
    ]) {
      const committed = typeCommitted(nonSinhalaWord);
      assert.equal(
        committed,
        nonSinhalaWord,
        `word-level commit must preserve non-Sinhala word ${JSON.stringify(nonSinhalaWord)}`,
      );
      assert.equal(
        fmToUnicodePreservingNonSinhala(committed),
        nonSinhalaWord,
        `committed ${JSON.stringify(nonSinhalaWord)} must decode intact`,
      );
    }

    // Backspace typo recovery inside English word (`namr` -> Backspace -> `e` -> `name`)
    assert.equal(
      simulateIme(["n", "a", "m", "r", "Backspace", "e", "Enter"]).committedText,
      "name",
      "Backspace inside composing buffer must restore raw English spelling cleanly",
    );

    // Context-aware proper noun preservation after committed English (`Hello Gana`)
    assert.equal(
      typeCommitted("Gana", "Hello "),
      "Hello Gana",
      "proper noun following English word must not be mangled into FM glyphs",
    );

    // Parenthesized words commit cleanly for both English and Sinhala
    assert.equal(typeCommitted("(Zoom)"), "^Zoom&");
    assert.equal(fmToUnicodePreservingNonSinhala(typeCommitted("(Zoom)")), "(Zoom)");
    assert.equal(typeCommitted("(first)"), "^first&");
    assert.equal(fmToUnicodePreservingNonSinhala(typeCommitted("(first)")), "(first)");
    assert.equal(typeCommitted("(isxy,)"), "^isxy,&");
    assert.equal(
      fmToUnicodePreservingNonSinhala(typeCommitted("(isxy,)")),
      "(සිංහල)",
    );
    assert.equal(
      fmToUnicodePreservingNonSinhala(typeCommitted("Zoom(isxy,)")),
      "Zoom(සිංහල)",
    );

    // Real Sinhala words (including shaped forms, ZWJ, Repaya, AltGr, quotes, math, punctuation) commit proper FM
    for (const [rawKeys, expectedFm, expectedUnicode] of [
      ["isxy,", "isxy,", "සිංහල"],
      ["msysgs", "msysá", "පිහිටි"],
      ["bkaoshka", "bkaÈhka", "ඉන්දියන්"],
      ["oQm;ls'", "¥m;ls'", "දූපතකි."],
      ["Y`S", "›", "ශ්‍රී"],
      ["l\\I", "CI", "ක්‍ෂ"],
      ["fua", "fï", "මේ"],
      ["os", "È", "දි"],
      ["oq", "ÿ", "දු"],
      ["rE", "?", "රෑ"],
      ["uS", "ó", "මී"],
      ["reia", "/ia", "රැස්"],
      ["~l", "l_", "ර්‍ක"],
      ["|o", "|", "ඳ"],
      ["|os", "¢", "ඳි"],
      ["Zisxy,Z", "—isxy,˜", "“සිංහල”"],
      ["l;d?", "l;d@", "කතා?"],
      ["100%", "100]", "100%"],
      ["1+2=3", "1¬2}3", "1+2=3"],
    ]) {
      const committed = typeCommitted(rawKeys);
      assert.equal(
        committed,
        expectedFm,
        `Sinhala word ${JSON.stringify(rawKeys)} must commit FM ${JSON.stringify(expectedFm)}`,
      );
      assert.equal(
        fmToUnicodePreservingNonSinhala(committed),
        expectedUnicode,
        `committed ${JSON.stringify(rawKeys)} must decode to ${expectedUnicode}`,
      );
    }

    // Continuous mixed-language sentence typed with IME ON throughout
    const mixedSentence = typeCommitted(
      "Zoom Link isxy, name oQm;ls' first! (Zoom) (isxy,)",
    );
    assert.equal(
      mixedSentence,
      "Zoom Link isxy, name ¥m;ls' first! ^Zoom& ^isxy,&",
    );
    assert.equal(
      fmToUnicodePreservingNonSinhala(mixedSentence),
      "Zoom Link සිංහල name දූපතකි. first! (Zoom) (සිංහල)",
    );

    // Mid-sentence composing overlay between two committed English spans
    assert.equal(
      convertFmWithImeComposition("Zoom Link  Group", {
        anchor: 10,
        rawText: "we",
        composedText: "we",
        explicitSinhala: false,
      }),
      "Zoom Link ඇ Group",
      "surrounding committed English spans must remain unaffected during mid-sentence composition",
    );
    assert.equal(
      getWijesekaraCompositionView(
        { composition: { anchor: 9, rawText: "a", composedText: "a" } },
        5,
      ),
      null,
      "out-of-bounds composition anchor must be ignored safely",
    );

    // Backspace empties composition cleanly without touching committed prefix
    const backspacedOnce = simulateIme(["i", "s", "Backspace"], "Zoom Link ");
    assert.equal(backspacedOnce.committedText, "Zoom Link ");
    assert.equal(backspacedOnce.text, "Zoom Link i");
    assert.equal(backspacedOnce.composition?.composedText, "i");
    const backspacedAll = simulateIme(
      ["i", "s", "Backspace", "Backspace"],
      "Zoom Link ",
    );
    assert.equal(backspacedAll.committedText, "Zoom Link ");
    assert.equal(backspacedAll.text, "Zoom Link ");
    assert.equal(
      backspacedAll.composition,
      null,
      "backspacing the entire composing span must exit composition state",
    );

    // Shaped single-char cluster (`o` + `s` -> `È`) rolls back cleanly inside composition
    const shaped = simulateIme(["o", "s"], "Zoom ");
    assert.equal(shaped.committedText, "Zoom ");
    assert.equal(shaped.text, "Zoom È");
    const shapedBack = simulateIme(["o", "s", "Backspace"], "Zoom ");
    assert.equal(shapedBack.text, "Zoom o");
    assert.equal(shapedBack.composition?.rawText, "o");
    const shapedCleared = simulateIme(
      ["o", "s", "Backspace", "Backspace"],
      "Zoom ",
    );
    assert.equal(shapedCleared.text, "Zoom ");
    assert.equal(shapedCleared.composition, null);

    // First Escape cancels pending join while preserving composition; second Escape commits composition
    const escState = createWijesekaraState();
    applyWijesekaraAction(
      "",
      { start: 0, end: 0 },
      resolveWijesekaraKey({ code: "KeyL" }, escState, "legacy"),
      escState,
      { target: "legacy", rawChar: "l" },
    );
    applyWijesekaraAction(
      "",
      { start: 1, end: 1 },
      resolveWijesekaraKey({ code: "Backslash" }, escState, "legacy"),
      escState,
      { target: "legacy", rawChar: "\\" },
    );
    assert.equal(escState.composition?.composedText, "la");
    assert.equal(describeWijesekaraPending(escState, 2)?.kind, "join");
    const firstEsc = applyWijesekaraAction(
      "",
      { start: 2, end: 2 },
      resolveWijesekaraKey({ code: "Escape" }, escState, "legacy"),
      escState,
      { target: "legacy" },
    );
    assert.equal(firstEsc.handled, true);
    assert.equal(firstEsc.mode, "pending");
    assert.equal(describeWijesekaraPending(escState, 2), null);
    assert.equal(
      escState.composition?.composedText,
      "la",
      "first Escape must only cancel pending join state",
    );
    const secondEsc = applyWijesekaraAction(
      "",
      { start: 2, end: 2 },
      resolveWijesekaraKey({ code: "Escape" }, escState, "legacy"),
      escState,
      { target: "legacy" },
    );
    assert.equal(secondEsc.handled, true);
    assert.equal(secondEsc.mode, "commit");
    assert.equal(secondEsc.committedText, "la");
    assert.equal(escState.composition, null);

    // resetWijesekaraState reports whether composition was active
    const resetState = createWijesekaraState();
    assert.equal(resetWijesekaraState(resetState), false);
    applyWijesekaraAction(
      "",
      { start: 0, end: 0 },
      resolveWijesekaraKey({ code: "KeyI" }, resetState, "legacy"),
      resetState,
      { target: "legacy", rawChar: "i" },
    );
    assert.equal(resetWijesekaraState(resetState), true);
    assert.equal(resetState.composition, null);
  }

  // 9. Unicode Wijesekara (SLS 1134 / Wij 9) unit tests
  {
    assert.equal(
      typeUnicodeWij("Y`S ,xldj bkaoshka id.rfha msysgs oQm;ls'"),
      "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
    );
    assert.equal(
      typeUnicodeWij("uf.a"),
      "මගේ",
      "mid-word prebase Kombuwa must attach to the following consonant, not the preceding one",
    );
    assert.equal(typeUnicodeWij("uff."), "මගෛ");
    assert.equal(typeUnicodeWij("fua"), "මේ");
    assert.equal(typeUnicodeWij("flda"), "කෝ");
    assert.equal(typeUnicodeWij("flA"), "කෞ");
    assert.equal(typeUnicodeWij("ft"), "ඓ");
    assert.equal(typeUnicodeWij("l\\I"), "ක්‍ෂ");
    assert.equal(typeUnicodeWij("fl\\IHda"), "ක්‍ෂ්‍යෝ");
    assert.equal(typeUnicodeWij("f~ua"), "ර්‍මේ");
    assert.equal(typeUnicodeWij("~fua"), "ර්‍මේ");
    assert.equal(typeUnicodeWij("fg`a"), "ට්‍රේ");
    assert.equal(typeUnicodeWij("fo`da"), "ද්‍රෝ");
    assert.equal(typeUnicodeWij("gs`"), "ට්‍රි");
    assert.equal(typeUnicodeWij("|o|.|v|c|,|b"), "ඳඟඬඦඏඐ");
    assert.equal(typeUnicodeWij("Zisxy,Z zisxy,z"), "“සිංහල” ‘සිංහල’");
    assert.equal(typeUnicodeWij("']}\"/?! =+-*()"), ".;:,/?! =+-*()");
    // Unicode-only SLS 1134 keys: ZWNJ (AltGr+N), ෳ (AltGr+A), ෴ (AltGr+')
    assert.equal(
      simulateUnicodeWij([
        { code: "KeyL" },
        { code: "KeyA" },
        { code: "KeyN", altGrKey: true },
        { code: "KeyI", shiftKey: true },
      ]).text,
      "ක්\u200cෂ",
      "Unicode Wij 9 AltGr+N must emit ZWNJ after virama",
    );
    assert.equal(
      simulateUnicodeWij([
        { code: "KeyL" },
        { code: "KeyA", altGrKey: true },
        { code: "Quote", altGrKey: true },
      ]).text,
      "කෳ෴",
      "Unicode Wij 9 must support SLS 1134 ෳ and ෴",
    );
    // Mid-word prebase Backspace rolls back cleanly
    assert.equal(simulateUnicodeWij(["u", "f", ".", "a", "Backspace"]).text, "මගෙ");
    assert.equal(
      simulateUnicodeWij(["u", "f", ".", "a", "Backspace", "Backspace", "Backspace"]).text,
      "ම",
    );
    assert.equal(
      simulateUnicodeWij(["Backspace"], "දි").committedText,
      "ද",
      "phonetic Backspace on committed Unicode syllable",
    );
    // Unified word-level English preservation matches Legacy Wij 9 identically
    assert.equal(
      typeUnicodeWijCommitted(
        "Zoom Link isxy, name oQm;ls' first! (Zoom) (isxy,)",
      ),
      "Zoom Link සිංහල name දූපතකි. first! (Zoom) (සිංහල)",
    );
    assert.equal(
      typeUnicodeWijCommitted("Gana", "Hello "),
      "Hello Gana",
    );
  }

  // 10. Dual-target Singlish (Modern Standard Phonetic) IME unit tests
  {
    function simulateSinglish(
      steps,
      {
        target = "unicode",
        fuzzyEnabled = false,
        initialText = "",
        initialSelection = null,
      } = {},
    ) {
      let text = initialText;
      let selection = initialSelection ?? {
        start: initialText.length,
        end: initialText.length,
      };
      const state = createSinglishState();

      const commitActive = (suffix = "", candidateIndex = null) => {
        const comp = state.composition;
        if (!comp) return false;
        const committed = resolveSinglishCommit(comp, text, target, {}, {
          fuzzyEnabled,
          candidateIndex,
        });
        resetSinglishState(state);
        const replacement = `${committed}${suffix}`;
        text = text.slice(0, comp.anchor) + replacement + text.slice(comp.anchor);
        const caret = comp.anchor + replacement.length;
        selection = { start: caret, end: caret };
        return true;
      };

      for (const step of steps) {
        if (step && typeof step === "object" && step.type === "move") {
          const res = setSinglishCandidateIndex(state, step.index);
          if (res.handled && res.mode === "compose") {
            selection = { start: res.caret, end: res.caret };
          }
          continue;
        }
        if (step && typeof step === "object" && step.type === "select") {
          commitActive("", step.index);
          continue;
        }
        if (step === "Enter") {
          commitActive("");
          continue;
        }
        if (step === "Escape") {
          const res = applySinglishEscape(text, state, {
            target,
            fuzzyEnabled,
          });
          if (res.handled && res.mode === "compose") {
            selection = { start: res.caret, end: res.caret };
          } else if (res.handled && res.mode === "commit") {
            const replacement = `${res.committedText}${res.suffix}`;
            text =
              text.slice(0, res.anchor) + replacement + text.slice(res.anchor);
            const caret = res.anchor + replacement.length;
            selection = { start: caret, end: caret };
          }
          continue;
        }
        if (step === "Backspace") {
          const res = applySinglishBackspace(text, selection, state, {
            target,
            fuzzyEnabled,
          });
          if (res.handled && res.mode === "compose") {
            selection = { start: res.caret, end: res.caret };
          } else if (res.handled && res.mode === "edit") {
            text =
              text.slice(0, res.edit.start) +
              res.edit.replacement +
              text.slice(res.edit.end);
            selection = { start: res.edit.nextCaret, end: res.edit.nextCaret };
          } else if (!res.handled && selection.start > 0) {
            text =
              text.slice(0, selection.start - 1) + text.slice(selection.start);
            selection = {
              start: selection.start - 1,
              end: selection.start - 1,
            };
          }
          continue;
        }
        if (step === " ") {
          if (!commitActive(" ")) {
            text =
              text.slice(0, selection.start) + " " + text.slice(selection.end);
            selection = { start: selection.start + 1, end: selection.start + 1 };
          }
          continue;
        }
        if (
          !state.composition &&
          selection.start !== selection.end &&
          isSinglishComposingChar(step)
        ) {
          text = text.slice(0, selection.start) + text.slice(selection.end);
          selection = { start: selection.start, end: selection.start };
        }
        const res = applySinglishChar(text, selection, step, state, {
          target,
          fuzzyEnabled,
        });
        if (res.handled && res.mode === "compose") {
          selection = { start: res.caret, end: res.caret };
        } else if (res.handled && res.mode === "commit") {
          const replacement = `${res.committedText}${res.suffix}`;
          text =
            text.slice(0, res.anchor) + replacement + text.slice(res.anchor);
          const caret = res.anchor + replacement.length;
          selection = { start: caret, end: caret };
        } else if (res.handled && res.mode === "edit") {
          text =
            text.slice(0, res.edit.start) +
            res.edit.replacement +
            text.slice(res.edit.end);
          selection = { start: res.edit.nextCaret, end: res.edit.nextCaret };
        }
      }

      const comp = getSinglishCompositionView(state, text.length);
      return {
        text: applyCompositionOverlay(text, comp),
        committedText: text,
        composition: comp,
        pending: describeSinglishPending(state),
        state,
      };
    }

    const typeSinglish = (seq, target = "unicode", initialText = "") =>
      simulateSinglish([...seq, "Enter"], { target, initialText }).committedText;

    // 10a. Vowels, doubled long vowels & compatible aliases
    for (const [input, expected] of [
      ["a", "අ"],
      ["aa", "ආ"],
      ["ae", "ඇ"],
      ["A", "ඇ"],
      ["aae", "ඈ"],
      ["AA", "ඈ"],
      ["Aa", "ඈ"],
      ["i", "ඉ"],
      ["ii", "ඊ"],
      ["I", "ඊ"],
      ["ie", "ඊ"],
      ["u", "උ"],
      ["uu", "ඌ"],
      ["U", "ඌ"],
      ["e", "එ"],
      ["ee", "ඒ"],
      ["E", "ඒ"],
      ["ea", "ඒ"],
      ["ai", "ඓ"],
      ["o", "ඔ"],
      ["oo", "ඕ"],
      ["O", "ඕ"],
      ["oe", "ඕ"],
      ["au", "ඖ"],
      ["ou", "ඖ"],
      ["Ru", "ඍ"],
      ["Ruu", "ඎ"],
      ["\\L", "ඏ"],
      ["\\LL", "ඐ"],
      ["ka", "ක"],
      ["kaa", "කා"],
      ["kae", "කැ"],
      ["kA", "කැ"],
      ["kaae", "කෑ"],
      ["ki", "කි"],
      ["kii", "කී"],
      ["ku", "කු"],
      ["kuu", "කූ"],
      ["ke", "කෙ"],
      ["kee", "කේ"],
      ["kea", "කේ"],
      ["kai", "කෛ"],
      ["ko", "කො"],
      ["koo", "කෝ"],
      ["koe", "කෝ"],
      ["kau", "කෞ"],
      ["kru", "කෘ"],
      ["kruu", "කෲ"],
      ["k\\ru", "ක්‍රු"],
      ["guru", "ගුරු"],
      ["rupiyal", "රුපියල්"],
    ]) {
      assert.equal(
        transliterateSinglish(input, { finalize: true }).unicode,
        expected,
        `Singlish vowel ${JSON.stringify(input)} -> ${expected}`,
      );
    }

    // 10b. Consonants, prenasalized (Sanyaka), reduced forms & ZWJ conjuncts
    for (const [input, expected] of [
      ["sixhala", "සිංහල"],
      ["si\\nhala", "සිංහල"],
      ["dhuHkha", "දුඃඛ"],
      ["dhu\\hkha", "දුඃඛ"],
      ["shrii", "ශ්‍රී"],
      ["prashnaya", "ප්‍රශ්නය"],
      ["sathya", "සත්‍ය"],
      ["widhyaawa", "විද්‍යාව"],
      ["nyaaya", "න්‍යාය"],
      ["kaRma", "කර්‍ම"],
      ["ka\\rma", "කර්‍ම"],
      ["DhaRma", "ධර්‍ම"],
      ["Dharma", "ධර්ම"],
      ["aaRyYa", "ආර්‍ය්‍ය"],
      ["ayya", "අය්ය"],
      ["k\\Sha", "ක්‍ෂ"],
      ["k\\Shyoo", "ක්‍ෂ්‍යෝ"],
      ["dh\\wi", "ද්‍වි"],
      ["dh\\Dhi", "ද්‍ධි"],
      ["n\\dhu", "න්‍දු"],
      ["k\\\\ra", "ක්ර"],
      ["k\\\\ya", "ක්ය"],
      ["gannga", "ගඟ"],
      ["gazga", "ගඟ"],
      ["hanndha", "හඳ"],
      ["hannda", "හඬ"],
      ["koLammba", "කොළඹ"],
      ["nnja", "ඦ"],
      ["ammaa", "අම්මා"],
      ["inna", "ඉන්න"],
      ["indhiyan", "ඉන්දියන්"],
      ["sambanDha", "සම්බන්ධ"],
      ["wiGNaana", "විඥාන"],
      ["saKNaa", "සඤා"],
      ["kruShi", "කෘෂි"],
      ["kaLu", "කළු"],
      ["tree", "ට්‍රේ"],
      ["dhroo", "ද්‍රෝ"],
    ]) {
      assert.equal(
        typeSinglish(input, "unicode"),
        expected,
        `Unicode Singlish ${JSON.stringify(input)} -> ${expected}`,
      );
    }

    // 10c. Full Sinhala & Pali sentences on BOTH Unicode and Legacy Singlish
    const singlishSentence =
      "shrii laxkaawa indhiyan saagarayee pihiti dhuupathaki.";
    assert.equal(
      typeSinglish(singlishSentence, "unicode"),
      "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
    );
    const legacySinglishSentence = typeSinglish(singlishSentence, "legacy");
    assert.equal(
      legacySinglishSentence,
      "› ,xldj bkaÈhka id.rfha msysá ¥m;ls'",
    );
    assert.equal(
      fmToUnicode(legacySinglishSentence),
      "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
    );
    assert.equal(
      typeSinglish(
        "namoo thassa bhagawathoo arahathoo sammaa sambudhDhassa",
        "unicode",
      ),
      "නමෝ තස්ස භගවතෝ අරහතෝ සම්මා සම්බුද්ධස්ස",
    );

    // 10d. Legacy Singlish shaped FM forms & smart quotes
    for (const [input, expectedFm, expectedUnicode] of [
      ["dhu", "ÿ", "දු"],
      ["dhuu", "¥", "දූ"],
      ["tree", "fÜ%", "ට්‍රේ"],
      ["k\\Sha", "CI", "ක්‍ෂ"],
      ["dh\\wi", "‰", "ද්‍වි"],
      ["kaRma", "lu–", "කර්‍ම"],
      ['"sixhala"', "—isxy,˜", "“සිංහල”"],
      ["100%", "100]", "100%"],
      ["1+2=3", "1¬2}3", "1+2=3"],
      ["3.14", "3'14", "3.14"],
    ]) {
      const actualFm = typeSinglish(input, "legacy");
      assert.equal(
        actualFm,
        expectedFm,
        `Legacy Singlish ${JSON.stringify(input)} -> FM ${JSON.stringify(expectedFm)}`,
      );
      assert.equal(fmToUnicode(actualFm), expectedUnicode);
    }

    // 10e. Character-by-character composing Backspace, Escape & pending badge
    const composingShrii = simulateSinglish([..."shrii"], { target: "unicode" });
    assert.equal(composingShrii.committedText, "");
    assert.equal(composingShrii.text, "ශ්‍රී");
    assert.equal(composingShrii.pending?.label, "shrii");
    assert.equal(
      simulateSinglish([..."shrii", "Backspace"], { target: "unicode" }).text,
      "ශ්‍රි",
    );
    assert.equal(
      simulateSinglish([..."shrii", "Backspace", "Backspace"], {
        target: "unicode",
      }).text,
      "ශ්‍ර්",
    );
    assert.equal(
      simulateSinglish([..."kru", "Backspace", "a"], { target: "unicode" }).text,
      "ක්‍ර",
    );
    assert.equal(
      simulateSinglish([..."k\\", "Escape"], { target: "unicode" }).text,
      "ක්",
      "first Escape cancels dangling backslash joiner while preserving composing word",
    );
    assert.equal(
      simulateSinglish(["Backspace"], {
        target: "legacy",
        initialText: "¥",
      }).committedText,
      "o",
      "phonetic Backspace on already-committed Legacy Singlish text",
    );

    // 10f. Unified word-level English preservation & bilingual overlap disambiguation
    for (const target of ["unicode", "legacy"]) {
      for (const nonSinhalaWord of [
        "Zoom",
        "Link",
        "Facebook",
        "PDF",
        "DOCX",
        "ChatGPT",
        "DeepSeek",
        "GitHub",
        "URL",
        "RGB",
        "hello",
        "hello.",
        "hello,",
        "what?",
        "first!",
        "name",
        "game",
        "post",
        "host",
        "text",
        "example",
        "read",
        "react",
        "docker",
        "antigravity",
        "crazy",
        "lazy",
        "quiz",
        "jazz",
        "zero",
        "size",
        "don't",
        "e-mail",
        "v2.0",
        "UTF-8",
        "Vue.js",
        "foo_bar",
        "https://example.com/a-b",
        "user@mail.com",
        "BSc",
        "MSc",
        "PhD",
        "DSc",
        "MBA",
        "MBBS",
        "BCom",
        "BTech",
        "BEd",
        "BEng",
        "DPhil",
        "BArch",
        "BSc.",
        "APIs",
        "GPUs",
        "CPUs",
        "IDs",
        "LEDs",
        "PyTorch",
        "DevOps",
        "SaaS",
        "TikTok",
        "Cloudflare",
        "ESLint",
        "NaCl",
      ]) {
        const actual = typeSinglish(nonSinhalaWord, target);
        assert.equal(
          actual,
          nonSinhalaWord,
          `${target} Singlish must preserve non-Sinhala ${JSON.stringify(nonSinhalaWord)}`,
        );
      }

      // Live Singlish preview must display acronyms directly instead of flashing invalid clusters
      for (const liveAcronym of ["BSc", "PhD", "BEd", "APIs", "PyTorch"]) {
        const preview = simulateSinglish([...liveAcronym], {
          target,
          fuzzyEnabled: true,
        });
        assert.equal(
          preview.composition?.composedText,
          liveAcronym,
          `${target} Singlish live preview must preserve ${liveAcronym}`,
        );
      }

      // Sinhala words that overlap English lexicon stay Sinhala standalone / in Sinhala context
      assert.equal(
        typeSinglish("mama gama yanawaa", target),
        target === "unicode" ? "මම ගම යනවා" : unicodeToFm("මම ගම යනවා"),
      );
      assert.equal(
        typeSinglish("api sixhala", target),
        target === "unicode" ? "අපි සිංහල" : unicodeToFm("අපි සිංහල"),
      );
      // Overlap words in English context (before or after English) stay English
      assert.equal(
        typeSinglish("copy link", target),
        "copy link",
        `${target} Singlish must keep overlap words as English after English prose`,
      );
      assert.equal(
        typeSinglish("tell his", target),
        "tell his",
        `${target} Singlish must keep overlap words as English after English prose`,
      );
      assert.equal(
        simulateSinglish([..."his", "Enter"], {
          target,
          initialText: " name",
          initialSelection: { start: 0, end: 0 },
        }).committedText,
        "his name",
        `${target} Singlish must keep overlap words as English before English prose`,
      );
      assert.equal(typeSinglish("Hello mama", target), "Hello mama");
      assert.equal(typeSinglish("Hello Gana", target), "Hello Gana");
    }

    // Continuous mixed sentence produces identical decoded text across Unicode & Legacy Singlish
    const mixedInput =
      "Zoom Link sixhala name dhuupathaki. first! (Zoom) (sixhala)";
    const unicodeMixed = typeSinglish(mixedInput, "unicode");
    const legacyMixed = typeSinglish(mixedInput, "legacy");
    assert.equal(
      unicodeMixed,
      "Zoom Link සිංහල name දූපතකි. first! (Zoom) (සිංහල)",
    );
    assert.equal(
      legacyMixed,
      "Zoom Link isxy, name ¥m;ls' first! ^Zoom& ^isxy,&",
    );
    assert.equal(fmToUnicodePreservingNonSinhala(legacyMixed), unicodeMixed);

    // 11. Singlish 3-phase fuzzy matching & unified candidate selection
    const typeFuzzySinglish = (seq, target = "unicode", initialText = "") =>
      simulateSinglish([...seq, "Enter"], {
        target,
        fuzzyEnabled: true,
        initialText,
      }).committedText;

    // 11a. Phase 1 whole-word fuzzy hits
    for (const [input, expected] of [
      ["kohomada", "කොහොමද"],
      ["sinhala", "සිංහල"],
      ["lanka", "ලංකා"],
      ["lankawa", "ලංකාව"],
      ["gedara", "ගෙදර"],
      ["kolamba", "කොළඹ"],
      ["ayubowan", "ආයුබෝවන්"],
      ["sagaraye", "සාගරයේ"],
      ["krushi", "කෘෂි"],
      ["buddha", "බුද්ධ"],
      ["sri", "ශ්‍රී"],
      ["doopatha", "දූපත"],
      ["honda", "හොඳ"],
    ]) {
      assert.equal(
        typeFuzzySinglish(input, "unicode"),
        expected,
        `Fuzzy Phase 1 ${JSON.stringify(input)} -> ${expected}`,
      );
    }

    // Multi-candidate phonetic ambiguities
    const handaCandidates = searchSinglishFuzzyMatches("handa").map(
      (item) => item.unicode,
    );
    for (const expected of ["හන්ද", "හඳ", "හඬ"]) {
      assert.equal(
        handaCandidates.includes(expected),
        true,
        `Fuzzy "handa" candidates must include ${expected}`,
      );
    }
    const ammaCandidates = searchSinglishFuzzyMatches("amma").map(
      (item) => item.unicode,
    );
    assert.equal(ammaCandidates.includes("අම්ම"), true);
    assert.equal(ammaCandidates.includes("අම්මා"), true);
    const shreeCandidates = searchSinglishFuzzyMatches("shree").map(
      (item) => item.unicode,
    );
    assert.equal(shreeCandidates.includes("ශ්‍රේ"), true);
    assert.equal(shreeCandidates.includes("ශ්‍රී"), true);

    // 11b. Phase 2 universal 2-layer morphological inflections & clitics
    for (const [input, expected] of [
      ["dupathaki", "දූපතකි"],
      ["dupathakata", "දූපතකට"],
      ["dupathakin", "දූපතකින්"],
      ["kolambin", "කොළඹින්"],
      ["kolambada", "කොළඹද"],
      ["gedarada", "ගෙදරද"],
      ["lankaweda", "ලංකාවේද"],
      ["lankawath", "ලංකාවත්"],
      ["hondaineda", "හොඳයිනේද"],
      ["vishwavidyalayaki", "විශ්වවිද්‍යාලයකි"],
    ]) {
      assert.equal(
        typeFuzzySinglish(input, "unicode"),
        expected,
        `Fuzzy Phase 2 morphology ${JSON.stringify(input)} -> ${expected}`,
      );
    }
    assert.equal(
      searchSinglishFuzzyMatches("pasalwalin").some(
        (item) => item.unicode === "පාසල්වලින්",
      ),
      true,
      'Fuzzy Phase 2 "pasalwalin" must include පාසල්වලින්',
    );
    assert.equal(
      searchSinglishFuzzyMatches("yanawaneda").some(
        (item) => item.unicode === "යනවානේද",
      ),
      true,
      'Fuzzy Phase 2 "yanawaneda" must include යනවානේද',
    );

    // 11c. Phase 3 2-part compound word segmentation
    assert.equal(
      typeFuzzySinglish("sinhalabhashawa", "unicode"),
      "සිංහලභාෂාව",
      'Fuzzy Phase 3 compound "sinhalabhashawa" -> සිංහලභාෂාව',
    );

    // 11d. Full casual Singlish sentence across BOTH Unicode and Legacy targets
    const casualSentence =
      "sri lankawa indiyan sagaraye pihiti dupathaki.";
    assert.equal(
      typeFuzzySinglish(casualSentence, "unicode"),
      "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
    );
    const casualLegacy = typeFuzzySinglish(casualSentence, "legacy");
    assert.equal(casualLegacy, "› ,xldj bkaÈhka id.rfha msysá ¥m;ls'");
    assert.equal(
      fmToUnicode(casualLegacy),
      "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
    );

    // 11e. Explicit Shift / backslash markers stay exact & English tokens stay protected
    for (const [input, expected] of [
      ["kaRma", "කර්‍ම"],
      ["DhaRma", "ධර්‍ම"],
      ["koLammba", "කොළඹ"],
      ["k\\Sha", "ක්‍ෂ"],
      ["kruShi", "කෘෂි"],
      ["kaLu", "කළු"],
    ]) {
      assert.equal(
        typeFuzzySinglish(input, "unicode"),
        expected,
        `Fuzzy mode must respect explicit markers in ${JSON.stringify(input)}`,
      );
    }

    for (const target of ["unicode", "legacy"]) {
      for (const nonSinhala of [
        "Zoom",
        "hello.",
        "v2.0",
        "UTF-8",
        "https://example.com/a-b",
        "my name",
        "copy link",
      ]) {
        assert.equal(
          typeFuzzySinglish(nonSinhala, target),
          nonSinhala,
          `${target} fuzzy Singlish must preserve ${JSON.stringify(nonSinhala)}`,
        );
      }
    }

    // Legacy Latin composition preview must not decode Latin letters as FM Sinhala
    const legacyZoomComposing = simulateSinglish([..."Zoom"], {
      target: "legacy",
      fuzzyEnabled: true,
    });
    assert.equal(legacyZoomComposing.composition?.isLatin, true);
    assert.equal(
      convertFmWithImeComposition("", legacyZoomComposing.composition),
      "Zoom",
    );
    assert.deepEqual(
      segmentFmWithImeComposition("", legacyZoomComposing.composition).map(
        ({ source, useLegacyFont, isComposing }) => ({
          source,
          useLegacyFont,
          isComposing,
        }),
      ),
      [{ source: "Zoom", useLegacyFont: false, isComposing: true }],
    );

    // 11f. Candidate selection & ArrowUp/ArrowDown override on both Unicode and Legacy
    const handaBuilt = buildSinglishCandidates("handa", {
      target: "unicode",
      fuzzyEnabled: true,
    });
    const handaIdx = handaBuilt.candidates.findIndex(
      (item) => item.display === "හඳ",
    );
    assert.equal(handaIdx > 0, true);
    assert.equal(
      simulateSinglish(
        [..."handa", { type: "move", index: handaIdx }, "Enter"],
        { target: "unicode", fuzzyEnabled: true },
      ).committedText,
      "හඳ",
      "moving highlight to හඳ and committing must output හඳ",
    );
    assert.equal(
      simulateSinglish([..."handa", { type: "select", index: handaIdx }], {
        target: "legacy",
        fuzzyEnabled: true,
      }).committedText,
      unicodeToFm("හඳ"),
      "selecting candidate directly on Legacy side must output FM-encoded Sinhala",
    );
    const mamaBuilt = buildSinglishCandidates("mama", {
      target: "unicode",
      fuzzyEnabled: true,
    });
    const mamaLatinIdx = mamaBuilt.candidates.findIndex(
      (item) => item.kind === "latin",
    );
    assert.equal(mamaLatinIdx > 0, true);
    assert.equal(
      simulateSinglish([..."mama", { type: "select", index: mamaLatinIdx }], {
        target: "unicode",
        fuzzyEnabled: true,
      }).committedText,
      "mama",
      "bilingual overlap must allow overriding to Latin via candidate selection",
    );

    // 11g. Unified Wij 9 ambiguity candidates & user override
    {
      const unicodeHostState = createWijesekaraState();
      let uText = "";
      let uSel = { start: 0, end: 0 };
      for (const ch of "host") {
        const keyEvent = resolveMobileCharToKeyEvent(ch);
        const action = resolveWijesekaraKey(keyEvent, unicodeHostState, "unicode");
        const res = applyWijesekaraAction(uText, uSel, action, unicodeHostState, {
          target: "unicode",
          rawChar: ch,
        });
        if (res.mode === "compose") uSel = { start: res.caret, end: res.caret };
      }
      const uHostCandidates = getWijesekaraCandidates(
        unicodeHostState,
        uText,
        "unicode",
      );
      assert.equal(uHostCandidates.length, 2);
      assert.equal(uHostCandidates[0].kind, "latin");
      assert.equal(uHostCandidates[0].display, "host");
      assert.equal(uHostCandidates[1].kind, "sinhala");
      // Override from English default to Sinhala via unified candidate index
      setWijesekaraCandidateIndex(unicodeHostState, 1);
      assert.equal(
        resolveWijesekaraCommit(unicodeHostState.composition, uText, "unicode"),
        uHostCandidates[1].value,
      );

      // Strict Wij 9 provides default prefix predictions with exact word #1
      // (zero English fallback), while exact words with no completions (`කොහොමද`) stay silent.
      const normalWijState = createWijesekaraState();
      let nSel = { start: 0, end: 0 };
      for (const ch of "isxy,") {
        const keyEvent = resolveMobileCharToKeyEvent(ch);
        const action = resolveWijesekaraKey(keyEvent, normalWijState, "legacy");
        const res = applyWijesekaraAction("", nSel, action, normalWijState, {
          target: "legacy",
          rawChar: ch,
          fuzzyEnabled: false,
        });
        if (res.mode === "compose") nSel = { start: res.caret, end: res.caret };
      }
      const strictSinhalaCandidates = getWijesekaraCandidates(
        normalWijState,
        "",
        "legacy",
        {},
        { fuzzyEnabled: false },
      );
      assert.equal(strictSinhalaCandidates[0]?.display, "සිංහල");
      assert.equal(strictSinhalaCandidates[0]?.value, "isxy,");
      assert.equal(
        strictSinhalaCandidates.some((item) => item.display === "සිංහලෙන්"),
        true,
        "strict Wij 9 must offer always-on Sinhala prefix predictions",
      );
      assert.equal(
        strictSinhalaCandidates.every((item) => item.kind === "sinhala"),
        true,
        "ordinary Wij 9 Sinhala word must not add an English fallback candidate",
      );

      // 11h. Wij 9 3-phase fuzzy matching (reusing shared morphology & lattice engine)
      for (const [input, expected] of [
        ["සින්හල", "සිංහල"],
        ["ලන්කාව", "ලංකාව"],
        ["ලන්කව", "ලංකාව"],
        ["කොලඹ", "කොළඹ"],
        ["කොලම්බ", "කොළඹ"],
        ["බුද්ද", "බුද්ධ"],
        ["භාශාව", "භාෂාව"],
        ["දර්ම", "ධර්ම"],
        ["ස්‍රි", "ශ්‍රී"],
        ["ශ්‍රි", "ශ්‍රී"],
        ["ප්‍රස්නය", "ප්‍රශ්නය"],
        ["සම්බන්ද", "සම්බන්ධ"],
        ["අර්ත", "අර්ථ"],
        ["කෘශි", "කෘෂි"],
        ["සාගරයෙ", "සාගරයේ"],
        ["දුපත", "දූපත"],
        ["දුපතකි", "දූපතකි"],
        ["දුපතකට", "දූපතකට"],
        ["දුපතකින්", "දූපතකින්"],
        ["කොලඹින්", "කොළඹින්"],
        ["කොලඹද", "කොළඹද"],
        ["ලන්කාවෙද", "ලංකාවේද"],
        ["ලන්කාවත්", "ලංකාවත්"],
        ["හොන්දයිනෙද", "හොඳයිනේද"],
        ["විස්වවිද්‍යාලයකි", "විශ්වවිද්‍යාලයකි"],
        ["සින්හලභාශාව", "සිංහලභාෂාව"],
      ]) {
        const hits = searchSinhalaUnicodeFuzzyMatches(input);
        assert.equal(
          hits[0]?.unicode,
          expected,
          `Wij 9 Unicode fuzzy ${JSON.stringify(input)} -> ${expected}`,
        );
      }

      // Multi-candidate Wij 9 suggestions preserve exact word #1 while offering alternatives
      assert.equal(
        searchSinhalaUnicodeFuzzyMatches("හන්ද").some((x) => x.unicode === "හඳ"),
        true,
      );
      assert.equal(
        searchSinhalaUnicodeFuzzyMatches("මගෙ").some((x) => x.unicode === "මගේ"),
        true,
      );
      assert.equal(
        searchSinhalaUnicodeFuzzyMatches("හොද").some((x) => x.unicode === "හොඳ"),
        true,
      );

      // End-to-end lazy Wij 9 sentence across BOTH Unicode and Legacy
      const lazyWijKeys = "i`s ,kaldj bkaoshka id.rfh msysgs oqm;ls'";
      assert.equal(
        simulateWijesekara([...lazyWijKeys, "Enter"], {
          target: "unicode",
          fuzzyEnabled: true,
        }).committedText,
        "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
        "Unicode Wij 9 fuzzy must recover lazy unshifted/short-vowel sentence",
      );
      const lazyWijLegacy = simulateWijesekara([...lazyWijKeys, "Enter"], {
        target: "legacy",
        fuzzyEnabled: true,
      }).committedText;
      assert.equal(lazyWijLegacy, "› ,xldj bkaÈhka id.rfha msysá ¥m;ls'");
      assert.equal(
        fmToUnicode(lazyWijLegacy),
        "ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.",
      );

      // Muscle-memory exact typing (`uf.a` -> `මගේ`) stays lossless under fuzzy mode
      assert.equal(
        simulateWijesekara([..."uf.a", "Enter"], {
          target: "unicode",
          fuzzyEnabled: true,
        }).committedText,
        "මගේ",
      );
      assert.equal(
        simulateWijesekara([..."uf.a", "Enter"], {
          target: "legacy",
          fuzzyEnabled: true,
        }).committedText,
        "uf.a",
      );

      // Exact word with zero extra alternatives (`කොහොමද`) still yields 1 stable
      // candidate matching Singlish's uniform 2-row layout (no mid-word flicker).
      const kohomadaWij = simulateWijesekara([..."fldfyduo"], {
        target: "unicode",
        fuzzyEnabled: true,
      });
      assert.deepEqual(
        getWijesekaraCandidates(kohomadaWij.state, "", "unicode", {}, {
          fuzzyEnabled: true,
        }).map((x) => x.display),
        ["කොහොමද"],
      );

      // Wij 9 fuzzy candidate cycling & direct selection (Unicode & Legacy)
      const handaWij = simulateWijesekara([..."ykao"], {
        target: "unicode",
        fuzzyEnabled: true,
      });
      const handaWijCandidates = getWijesekaraCandidates(
        handaWij.state,
        "",
        "unicode",
        {},
        { fuzzyEnabled: true },
      );
      const handaWijIdx = handaWijCandidates.findIndex(
        (item) => item.display === "හඳ",
      );
      assert.equal(handaWijIdx > 0, true);
      assert.equal(
        simulateWijesekara(
          [..."ykao", { moveCandidate: handaWijIdx }, "Enter"],
          { target: "unicode", fuzzyEnabled: true },
        ).committedText,
        "හඳ",
      );
      assert.equal(
        simulateWijesekara(
          [..."ykao", { selectCandidate: handaWijIdx }],
          { target: "legacy", fuzzyEnabled: true },
        ).committedText,
        unicodeToFm("හඳ"),
      );
      // Literal fallback stays selectable when user actually wants un-corrected spelling
      assert.equal(
        simulateWijesekara([..."fld,U", { selectCandidate: 1 }], {
          target: "unicode",
          fuzzyEnabled: true,
        }).committedText,
        "කොලඹ",
      );

      // English preservation stays intact in Wij 9 fuzzy mode
      for (const target of ["unicode", "legacy"]) {
        for (const enWord of ["Zoom", "host", "hello.", "v2.0"]) {
          assert.equal(
            simulateWijesekara([...enWord, "Enter"], {
              target,
              fuzzyEnabled: true,
            }).committedText,
            enWord,
            `${target} fuzzy Wij 9 must preserve ${JSON.stringify(enWord)}`,
          );
        }
      }

      // 12. Always-on Sinhala prefix predictions (active even when fuzzyEnabled = false)
      assert.equal(hasSinhalaPrefix("සිංහ"), true);
      assert.equal(hasSinhalaPrefix("ලංක"), true);
      assert.equal(getSinhalaWordRank("සිංහල") < 128, true);
      assert.equal(
        predictSinhalaWords("සිංහ", { limit: 4 })[0],
        "සිංහල",
        "top frequency completion for සිංහ must be සිංහල",
      );
      assert.equal(
        predictSinhalaWords("සිංහ්", {
          limit: 4,
          allowViramaFallback: true,
        })[0],
        "සිංහල",
        "Singlish trailing virama fallback must predict සිංහල from සිංහ්",
      );
      assert.equal(
        predictSinhalaWords("කොළ", { limit: 4 })[0],
        "කොළඹ",
      );
      assert.equal(
        predictSinhalaWords("විශ්වවි", { limit: 4 }).includes("විශ්වවිද්‍යාලය"),
        true,
      );
      assert.equal(
        predictSinhalaWords("ප්‍රශ්", { limit: 4 }).includes("ප්‍රශ්නය"),
        true,
      );
      assert.equal(
        predictSinhalaWords("දූප", { limit: 4 }).includes("දූපත"),
        true,
      );

      // 12a. Strict Singlish (`fuzzyEnabled: false`): exact #1 protected + frequency completions #2-#5
      const strictSixh = buildSinglishCandidates("sixh", {
        target: "unicode",
        fuzzyEnabled: false,
      }).candidates;
      assert.equal(strictSixh[0]?.display, "සිංහ්");
      assert.equal(strictSixh[1]?.display, "සිංහල");
      assert.equal(
        simulateSinglish([..."sixh", "Enter"], {
          target: "unicode",
          fuzzyEnabled: false,
        }).committedText,
        "සිංහ්",
        "strict Singlish Enter must keep exact #1 without hijacking to prediction",
      );
      assert.equal(
        simulateSinglish([..."sixh", { type: "select", index: 1 }], {
          target: "unicode",
          fuzzyEnabled: false,
        }).committedText,
        "සිංහල",
      );
      assert.equal(
        simulateSinglish([..."sixh", { type: "select", index: 1 }], {
          target: "legacy",
          fuzzyEnabled: false,
        }).committedText,
        "isxy,",
      );

      // 12b. Strict Wij 9 (`fuzzyEnabled: false`): exact #1 protected + frequency completions #2-#5
      const strictWijPrash = simulateWijesekara([..."m`Ya"], {
        target: "unicode",
        fuzzyEnabled: false,
      });
      const prashCandidates = getWijesekaraCandidates(
        strictWijPrash.state,
        "",
        "unicode",
        {},
        { fuzzyEnabled: false },
      );
      assert.equal(prashCandidates[0]?.display, "ප්‍රශ්");
      assert.equal(
        prashCandidates.some((item) => item.display === "ප්‍රශ්නය"),
        true,
      );
      const strictWijKola = simulateWijesekara([..."fld<"], {
        target: "legacy",
        fuzzyEnabled: false,
      });
      const kolaCandidates = getWijesekaraCandidates(
        strictWijKola.state,
        "",
        "legacy",
        {},
        { fuzzyEnabled: false },
      );
      assert.equal(kolaCandidates[0]?.display, "කොළ");
      assert.equal(kolaCandidates[1]?.display, "කොළඹ");
      assert.equal(
        simulateWijesekara([..."fld<", { selectCandidate: 1 }], {
          target: "legacy",
          fuzzyEnabled: false,
        }).committedText,
        unicodeToFm("කොළඹ"),
      );

      // 12c. Fuzzy + prediction synergy on mid-word prefixes (Singlish & Wij 9)
      const fuzzySinh = buildSinglishCandidates("sinh", {
        target: "unicode",
        fuzzyEnabled: true,
      }).candidates;
      assert.equal(
        fuzzySinh.some((item) => item.display === "සිංහල"),
        true,
      );
      const fuzzyKolamb = buildSinglishCandidates("kolamb", {
        target: "unicode",
        fuzzyEnabled: true,
      }).candidates;
      assert.equal(fuzzyKolamb[1]?.display, "කොළඹ");
      const fuzzyWijLank = simulateWijesekara([...",kal"], {
        target: "unicode",
        fuzzyEnabled: true,
      });
      const wijLankCandidates = getWijesekaraCandidates(
        fuzzyWijLank.state,
        "",
        "unicode",
        {},
        { fuzzyEnabled: true },
      );
      assert.equal(
        wijLankCandidates.some((item) => item.display === "ලංකාව"),
        true,
      );

      // 12d. Punctuated word-end & English words do not trigger Sinhala prefix predictions
      assert.equal(
        buildSinglishCandidates("sixhala.", {
          target: "unicode",
          fuzzyEnabled: false,
        }).candidates.length,
        1,
      );
      assert.deepEqual(
        buildSinglishCandidates("Zoom", {
          target: "unicode",
          fuzzyEnabled: false,
        }).candidates.map((x) => x.display),
        ["Zoom"],
      );
      const wijPunctEnd = simulateWijesekara([..."isxy,'"], {
        target: "legacy",
        fuzzyEnabled: false,
      });
      assert.deepEqual(
        getWijesekaraCandidates(wijPunctEnd.state, "", "legacy", {}, {
          fuzzyEnabled: false,
        }).map((x) => x.display),
        ["සිංහල."],
      );
      // Pure numeric Wij 9 tokens stay silent (0 candidates)
      const wijNumeric = simulateWijesekara([..."123"], {
        target: "unicode",
        fuzzyEnabled: true,
      });
      assert.deepEqual(
        getWijesekaraCandidates(wijNumeric.state, "", "unicode", {}, {
          fuzzyEnabled: true,
        }),
        [],
      );

      // 13. Continuous next-word prediction (Bigram + Trigram chaining & context reranking)
      assert.equal(
        predictNextSinhalaWords(["ශ්‍රී"]).includes("ලංකා"),
        true,
        "Bigram next-word lookup must recommend ලංකා after ශ්‍රී",
      );
      assert.equal(
        predictNextSinhalaWords(["ඒ"]).length > 0,
        true,
        "Standalone 1-character Sinhala word ඒ must support next-word prediction",
      );
      assert.equal(
        predictNextSinhalaWords(["මේ", "වන"])[0],
        "විට",
        "Trigram next-word lookup must prioritize විට after මේ වන",
      );
      assert.equal(
        predictNextSinhalaWords(["සිදු", "වී"]).some((w) =>
          ["ඇත", "ඇති", "ඇත්තේ", "තිබේ"].includes(w),
        ),
        true,
        "Trigram next-word lookup must recommend auxiliary verb after සිදු වී",
      );
      assert.equal(
        predictNextSinhalaWords(["ටික", "ටික"]).includes("ටික"),
        false,
        "Anti-repeat guard must block A -> A -> A loops",
      );

      for (const seed of [["ශ්‍රී"], ["මේ"]]) {
        const chain = [...seed];
        for (let step = 0; step < 5; step += 1) {
          const next = predictNextSinhalaWords(chain.slice(-2), { limit: 1 })[0];
          if (!next) break;
          chain.push(next);
        }
        assert.equal(
          chain.length >= 4,
          true,
          `Continuous chaining from ${seed[0]} must chain multiple steps`,
        );
        for (let i = 1; i < chain.length; i += 1) {
          assert.notEqual(
            chain[i],
            chain[i - 1],
            "Greedy chain must not self-loop consecutively",
          );
          if (i >= 3) {
            assert.equal(
              chain[i] === chain[i - 2] && chain[i - 1] === chain[i - 3],
              false,
              "Greedy chain must not ping-pong in a 2-word cycle",
            );
          }
        }
      }

      // 13a. Preceding context extraction across Unicode & Legacy (punctuation/English/spacing boundaries)
      assert.deepEqual(
        extractPrecedingSinhalaContext("ශ්‍රී", 5, "unicode"),
        { words: ["ශ්‍රී"], hasTrailingSpace: false, precededBySpace: false },
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("ශ්‍රී ලංකා ", 11, "unicode"),
        { words: ["ශ්‍රී", "ලංකා"], hasTrailingSpace: true, precededBySpace: true },
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("ශ්‍රී  ", 7, "unicode").words,
        [],
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("සිංහල. ", 7, "unicode").words,
        [],
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("Zoom ", 5, "unicode").words,
        [],
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("Y%S ", 4, "legacy"),
        { words: ["ශ්‍රී"], hasTrailingSpace: true, precededBySpace: true },
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("isxy,' ", 7, "legacy").words,
        [],
        "Legacy FM period `'` must break Sinhala next-word context",
      );
      assert.deepEqual(
        extractPrecedingSinhalaContext("Zoom ", 5, "legacy").words,
        [],
      );

      // 13b. Next-word state lifecycle, focus movement, spacing safety & Legacy encoding
      const nwNoSpace = buildNextWordState("ශ්‍රී", 5, "unicode");
      assert.ok(nwNoSpace && nwNoSpace.candidates.length > 0);
      assert.equal(nwNoSpace.activeIndex, -1);
      assert.equal(nwNoSpace.hasTrailingSpace, false);
      assert.equal(moveNextWordCandidate(nwNoSpace, 1), true);
      assert.equal(nwNoSpace.activeIndex, 0);
      assert.equal(moveNextWordCandidate(nwNoSpace, -1), true);
      assert.equal(nwNoSpace.activeIndex, nwNoSpace.candidates.length - 1);

      const lankaIdx = nwNoSpace.candidates.findIndex((c) => c.display === "ලංකා");
      assert.equal(lankaIdx >= 0, true);
      const insertedFromNoSpace = resolveNextWordInsertion(nwNoSpace, lankaIdx);
      assert.equal(insertedFromNoSpace.replacement, " ලංකා");
      assert.equal(insertedFromNoSpace.nextCaret, 10);

      const chainedText = `ශ්‍රී${insertedFromNoSpace.replacement}`;
      const nwChained = buildNextWordState(
        chainedText,
        chainedText.length,
        "unicode",
      );
      assert.ok(nwChained && nwChained.candidates.length > 0);
      assert.equal(nwChained.label, "ශ්‍රී ලංකා");

      const nwWithSpace = buildNextWordState("ශ්‍රී ", 6, "unicode");
      assert.ok(nwWithSpace && nwWithSpace.hasTrailingSpace);
      const lankaSpaceIdx = nwWithSpace.candidates.findIndex(
        (c) => c.display === "ලංකා",
      );
      assert.equal(
        resolveNextWordInsertion(nwWithSpace, lankaSpaceIdx).replacement,
        "ලංකා",
        "Next-word insertion after trailing space must not insert double space",
      );

      const nwLegacy = buildNextWordState("Y%S ", 4, "legacy");
      assert.ok(nwLegacy && nwLegacy.candidates.length > 0);
      const legacyLanka = nwLegacy.candidates.find((c) => c.display === "ලංකා");
      assert.equal(legacyLanka?.value, unicodeToFm("ලංකා"));

      // 13c. Context-aware prefix reranking in both Singlish and Wij 9 (strict #1 protected)
      const ctxPrefix = "ශ්‍රී ";
      const singlishCtxStrict = buildSinglishCandidates("la", {
        committedText: ctxPrefix,
        anchor: ctxPrefix.length,
        target: "unicode",
        fuzzyEnabled: false,
      }).candidates;
      assert.equal(singlishCtxStrict[0]?.display, "ල");
      assert.equal(singlishCtxStrict[1]?.display, "ලංකා");

      const singlishCtxFuzzy = buildSinglishCandidates("la", {
        committedText: ctxPrefix,
        anchor: ctxPrefix.length,
        target: "unicode",
        fuzzyEnabled: true,
      }).candidates;
      assert.equal(
        singlishCtxFuzzy.slice(0, 3).some((c) => c.display === "ලංකා"),
        true,
        "Fuzzy Singlish must promote context-matching ලංකා after ශ්‍රී ",
      );

      const wijCtxState = createWijesekaraState();
      const wijLaAction = resolveWijesekaraKey(
        { code: "Comma", shiftKey: false },
        wijCtxState,
        "unicode",
      );
      applyWijesekaraAction(
        ctxPrefix,
        { start: ctxPrefix.length, end: ctxPrefix.length },
        wijLaAction,
        wijCtxState,
        { target: "unicode", rawChar: ",", fuzzyEnabled: false },
      );
      const wijCtxCandidates = getWijesekaraCandidates(
        wijCtxState,
        ctxPrefix,
        "unicode",
        {},
        { fuzzyEnabled: false },
      );
      assert.equal(wijCtxCandidates[0]?.display, "ල");
      assert.equal(wijCtxCandidates[1]?.display, "ලංකා");
    }
  }
}

console.log(`检查通过：僧伽罗语编码转换与双边 Wij 9 / Singlish（含三阶段模糊匹配与统一候选）输入法，覆盖 ${FM_ABHAYA_MAPPINGS.length} 项基础映射与 ${FM_ABHAYA_DERIVED_MAPPINGS.length} 项补充映射。`);
